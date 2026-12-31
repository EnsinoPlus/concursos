"""Assinaturas do Ensino Plus Concursos, cobradas pelo Asaas.

Formas de pagamento:
  mensal + cartao  cobrança recorrente: renova sozinha até o aluno cancelar
  mensal + pix_auto  Pix Automático: o aluno autoriza uma vez no banco e renova sozinho até cancelar
  mensal + pix     paga 1 mês, sem renovação automática
  anual  + pix     paga 1 ano à vista
  anual  + cartao  paga 1 ano, em até N parcelas
  mensal + cartao_teste  grátis por N dias com o cartão cadastrado no Asaas Checkout; a 1ª cobrança vem depois e renova
                         até cancelar. Só para quem nunca assinou. Ligado por `teste_cartao_dias` (padrão 30; 0 desliga).

O site não recebe nem guarda cartão (o aluno digita na página do Asaas) nem CPF (vai direto para o Asaas).
Todo pagamento leva o código "concursos:{id}". A conta do Asaas é usada por outros sistemas, e o aviso (webhook) chega
com as cobranças de todos: o que não tiver esse código é ignorado. Nenhum aviso é aceito no escuro: o pagamento é
sempre relido no Asaas antes de liberar o plano.

O Pix Automático foge à regra: o Asaas não deixa pôr o código nas cobranças dele. O 1º pagamento é comprovado pela
autorização ATIVA (o pagamento em si pode até ser registrado em outro cadastro, se quem paga é outra pessoa), e os
seguintes são reconhecidos pela assinatura que o Asaas cria junto com a autorização.

Variáveis de ambiente:
  ASAAS_API_KEY        chave da API. O ambiente (teste ou real) é descoberto pelo começo da chave.
  ASAAS_WEBHOOK_TOKEN  senha que o Asaas manda em cada aviso (cabeçalho asaas-access-token)
"""
import datetime
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

import psycopg
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from main import consulta, pool, regra_de_acesso, situacao_acesso, usuario_do_token
from perfil import _aluno

rota = APIRouter(prefix="/api")
PREFIXO = "concursos:"
FUSO = datetime.timezone(datetime.timedelta(hours=-3))  # Fortaleza/Brasília, sem horário de verão
PAGO = {"RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"}
DEVOLVIDO = {"REFUNDED", "CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE", "AWAITING_CHARGEBACK_REVERSAL"}
AUTORIZACAO_FIM = {"CANCELLED", "CANCELED", "REFUSED", "REJECTED", "EXPIRED"}
NOMES = {"mensal": "Plano Mensal", "anual": "Plano Anual"}


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists asaas_clientes(
            aluno_id uuid primary key, cliente text not null, criado_em timestamptz not null default now())""")
        # status: pendente (aguardando pagar) | ativa | cancelada (não renova, vale até o fim do período) |
        #         expirada (não pagou) | reembolsada
        c.execute("""create table if not exists assinaturas(
            id bigint generated always as identity primary key, aluno_id uuid not null, plano text not null,
            forma text not null, parcelas integer not null default 1, valor numeric(10,2) not null,
            renova boolean not null default false, status text not null default 'pendente',
            asaas_pagamento text, asaas_parcelamento text, asaas_assinatura text, link text,
            criada_em timestamptz not null default now(), ativada_em timestamptz, cancelada_em timestamptz,
            reembolso_pedido_em timestamptz)""")
        c.execute("alter table assinaturas add column if not exists asaas_autorizacao text")   # Pix Automático
        c.execute("alter table assinaturas add column if not exists asaas_checkout text")      # teste com cartão
        c.execute("alter table assinaturas add column if not exists aceite_em timestamptz")    # aceitou a cobrança futura
        c.execute("create index if not exists assinaturas_aluno on assinaturas(aluno_id)")
        # Só um pagamento em aberto por aluno (protege contra clique duplo).
        c.execute("create unique index if not exists assinaturas_uma_pendente on assinaturas(aluno_id) where status = 'pendente'")
        c.execute("""create table if not exists pagamentos(
            asaas_pagamento text primary key, assinatura bigint not null, valor numeric(10,2), status text not null,
            liberou_de date, liberou_ate date, criado_em timestamptz not null default now())""")
        c.execute("create index if not exists pagamentos_assinatura on pagamentos(assinatura)")


# ---------- conversa com o Asaas ----------
def configurado() -> bool:
    return bool(os.environ.get("ASAAS_API_KEY", "").strip() and os.environ.get("ASAAS_WEBHOOK_TOKEN", "").strip())


def _base(chave: str) -> str:
    if chave.startswith("$aact_prod_"):
        return "https://api.asaas.com/v3"
    if chave.startswith("$aact_hmlg_"):
        return "https://api-sandbox.asaas.com/v3"
    raise HTTPException(503, "A chave do Asaas não foi reconhecida.")


class ErroAsaas(HTTPException):
    """Erro devolvido pelo Asaas. `codigo` é o status HTTP original (0 = sem resposta)."""

    def __init__(self, codigo: int, texto: str):
        super().__init__(400 if codigo in (400, 404) else 502, texto)
        self.codigo = codigo


def asaas(metodo: str, caminho: str, corpo: dict | None = None) -> dict:
    chave = os.environ.get("ASAAS_API_KEY", "").strip()
    if not chave:
        raise HTTPException(503, "O pagamento online ainda não está ligado.")
    req = urllib.request.Request(
        _base(chave) + caminho, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None,
        headers={"access_token": chave, "Content-Type": "application/json", "User-Agent": "concursos"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            texto = "; ".join(x.get("description", "") for x in json.load(e).get("errors", []))
        except Exception:
            texto = ""
        print(f"Asaas {metodo} {caminho.split('?')[0]}: {e.code} {texto}")
        if e.code in (400, 404) and texto:
            raise ErroAsaas(e.code, texto)
        raise ErroAsaas(e.code, "O sistema de pagamento não respondeu bem agora. Tente de novo em instantes.")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        raise ErroAsaas(0, "Não foi possível falar com o sistema de pagamento agora. Tente de novo em instantes.")


def _apagar_no_asaas(a: dict) -> bool:
    """Cancela a cobrança (ou a recorrência) no Asaas. Verdadeiro se ela não existe mais por lá."""
    if a["asaas_autorizacao"]:
        return _apagar_autorizacao(a)
    if a.get("asaas_checkout") and not a["asaas_assinatura"]:
        return _apagar_checkout(a)
    if a["asaas_assinatura"]:
        alvo = "/subscriptions/" + a["asaas_assinatura"]
    elif a["asaas_parcelamento"]:
        alvo = "/installments/" + a["asaas_parcelamento"]
    elif a["asaas_pagamento"]:
        alvo = "/payments/" + a["asaas_pagamento"]
    else:
        return True
    try:
        asaas("DELETE", alvo)
        return True
    except ErroAsaas as e:
        return e.codigo == 404


def _apagar_autorizacao(a: dict) -> bool:
    """Encerra o Pix Automático. Cancelar a autorização NÃO apaga a assinatura ligada a ela: são dois pedidos."""
    caminho = "/pix/automatic/authorizations/" + a["asaas_autorizacao"]
    try:
        aut = asaas("GET", caminho)
        sub = aut.get("subscriptionId") or a["asaas_assinatura"]
        if aut.get("status") not in AUTORIZACAO_FIM:
            asaas("DELETE", caminho)
    except ErroAsaas as e:
        if e.codigo != 404:
            return False
        sub = a["asaas_assinatura"]
    if sub:
        try:
            asaas("DELETE", "/subscriptions/" + sub)
        except ErroAsaas as e:
            return e.codigo == 404
    return True


# ---------- teste grátis com cartão (Asaas Checkout) ----------
# Imagem exigida pelo Checkout em cada item: um ponto de 1x1.
_PONTO = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


def dias_teste_cartao(u: dict) -> int:
    """Dias grátis com cartão que ESTE aluno ainda pode pegar (0 = não pode)."""
    dias = regra_de_acesso().get("teste_cartao_dias", 0)
    if not dias:
        return 0
    # Vale uma vez: quem já teve qualquer assinatura ativada, ou tem plano agora, não entra.
    if consulta("select 1 from assinaturas where aluno_id = %s and ativada_em is not null limit 1", (u["id"],)):
        return 0
    if consulta("select 1 from alunos where id = %s and plano <> 'gratuito'", (u["id"],)):
        return 0
    return dias


def _assinatura_do_checkout(a: dict) -> dict | None:
    """A assinatura que o Asaas criou quando o aluno cadastrou o cartão, se já criou."""
    dono = consulta("select cliente from asaas_clientes where aluno_id = %s", (a["aluno_id"],))
    if not dono:
        return None
    lista = asaas("GET", f"/subscriptions?customer={dono[0]['cliente']}&limit=50").get("data") or []
    return next((s for s in lista if s.get("checkoutSession") == a["asaas_checkout"] and not s.get("deleted")), None)


def _apagar_checkout(a: dict) -> bool:
    """Fecha o link de cadastro do cartão e apaga a assinatura que ele tenha criado. Um link vivo poderia cobrar depois."""
    try:
        try:
            asaas("POST", f"/checkouts/{a['asaas_checkout']}/cancel")
        except ErroAsaas as e:
            if e.codigo not in (400, 404):   # 400/404: já venceu, já foi usado ou não existe
                return False
        s = _assinatura_do_checkout(a)
        if s:
            asaas("DELETE", "/subscriptions/" + s["id"])
        return True
    except ErroAsaas as e:
        return e.codigo == 404


def sincronizar_checkout(a: dict):
    """Cartão cadastrado? Então libera o período grátis. Pode ser chamada quantas vezes for preciso."""
    s = _assinatura_do_checkout(a)
    if not s:
        return
    try:   # com o nosso código nela, as próximas cobranças chegam identificadas no webhook
        asaas("PUT", "/subscriptions/" + s["id"], {"externalReference": f"{PREFIXO}{a['id']}", "updatePendingPayments": True})
    except ErroAsaas:
        pass   # sem o código, o aviso é reconhecido pelo número da assinatura
    pagos = asaas("GET", f"/subscriptions/{s['id']}/payments").get("data") or []
    with pool.connection() as c:
        linha = c.execute("select * from assinaturas where id = %s for update", (a["id"],)).fetchone()
        if not linha or linha["ativada_em"] or linha["status"] != "pendente":
            return
        dias = (linha["criada_em"].astimezone(FUSO).date() + datetime.timedelta(days=regra_de_acesso().get("teste_cartao_dias") or 30))
        try:
            ate = datetime.date.fromisoformat(str(s.get("nextDueDate"))[:10])
        except ValueError:
            ate = dias
        ate = min(ate, dias)   # nunca libera mais que o período grátis
        c.execute("""update alunos set plano = 'mensal', plano_validade = %s, origem = 'asaas'
                     where id = %s and plano <> 'bloqueado'""", (ate, linha["aluno_id"]))
        c.execute("update assinaturas set status = 'ativa', ativada_em = now(), asaas_assinatura = %s where id = %s",
                  (s["id"], a["id"]))
    _confirmar_por_email(linha, ate)
    for p in pagos:   # se o Asaas tiver cobrado já na hora, o pagamento conta como qualquer outro
        if p.get("status") in PAGO:
            aplicar_pagamento(a["id"], p)


def _confirmar_por_email(a: dict, ate: datetime.date):
    """Manda a data e o valor da primeira cobrança. Falha no envio não desfaz o cadastro."""
    try:
        from contas import _enviar_email
        al = consulta("select email, nome from alunos where id = %s", (a["aluno_id"],))[0]
        quando, valor = ate.strftime("%d/%m/%Y"), f"R$ {float(a['valor']):.2f}".replace(".", ",")
        site = os.environ.get("SITE_URL", "https://concursos.ensinoplus.com.br").rstrip("/") + "/"
        _enviar_email(al["email"], al["nome"], "Cartão cadastrado: seu período grátis começou", "Seu período grátis começou",
                      f"Seu cartão foi cadastrado. Você usa o Ensino Plus Concursos de graça até <strong>{quando}</strong>. "
                      f"Nesse dia será feita a primeira cobrança de <strong>{valor}</strong>, que se repete todo mês. "
                      "Para não pagar, entre no site antes dessa data, abra <strong>Planos</strong> e toque em "
                      "<strong>Cancelar antes da cobrança</strong>.",
                      "Ver meu plano", site, aviso="Se não foi você, entre no site e cancele, ou fale com a equipe Ensino Plus.")
    except Exception as e:  # noqa: BLE001
        print("Aviso: e-mail de confirmação do cartão não saiu, assinatura", a["id"], e)


# ---------- CPF/CNPJ e datas ----------
def documento(v: str) -> str:
    """Confere CPF ou CNPJ e devolve só os números."""
    d = re.sub(r"\D", "", v or "")

    def digito(base, pesos):
        r = sum(int(x) * p for x, p in zip(base, pesos)) % 11
        return "0" if r < 2 else str(11 - r)

    if len(d) == 11 and len(set(d)) > 1:
        d1 = digito(d[:9], range(10, 1, -1))
        if d[9:] == d1 + digito(d[:9] + d1, range(11, 1, -1)):
            return d
    if len(d) == 14 and len(set(d)) > 1:
        p = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        d1 = digito(d[:12], p)
        if d[12:] == d1 + digito(d[:12] + d1, [6] + p):
            return d
    raise HTTPException(400, "CPF inválido. Confira os números.")


def hoje() -> datetime.date:
    return datetime.datetime.now(FUSO).date()


def _faz(quando: datetime.datetime) -> datetime.timedelta:
    return datetime.datetime.now(datetime.timezone.utc) - quando


def somar_meses(d: datetime.date, meses: int) -> datetime.date:
    """31/01 + 1 mês = 28/02 (nunca pula de mês)."""
    total = d.month - 1 + meses
    ano, mes = d.year + total // 12, total % 12 + 1
    proximo = datetime.date(ano + (mes == 12), mes % 12 + 1, 1)
    return datetime.date(ano, mes, min(d.day, (proximo - datetime.timedelta(days=1)).day))


# ---------- liberar ou retirar o plano ----------
def aplicar_pagamento(aid: int, p: dict):
    """`p` é o pagamento RELIDO no Asaas. Pode ser chamado várias vezes para o mesmo pagamento: só conta uma."""
    status = p.get("status") or ""
    encerrar, outras = None, []
    with pool.connection() as c:
        a = c.execute("select * from assinaturas where id = %s for update", (aid,)).fetchone()
        if not a:
            return
        ja = c.execute("select * from pagamentos where asaas_pagamento = %s", (p["id"],)).fetchone()
        if status in PAGO:
            if ja and ja["liberou_ate"]:
                c.execute("update pagamentos set status = %s where asaas_pagamento = %s", (status, p["id"]))
                return
            if a["status"] == "reembolsada":
                return
            de = ate = None
            # Recorrente: cada pagamento vale um mês. À vista ou parcelado: só o primeiro libera, e libera tudo.
            if a["asaas_assinatura"] or a["asaas_autorizacao"] or not a["ativada_em"]:
                al = c.execute("select plano, plano_validade from alunos where id = %s for update", (a["aluno_id"],)).fetchone()
                if not al:
                    print("Aviso: pagamento de aluno que não existe mais, assinatura", aid)
                    return
                de = hoje()
                if al["plano"] in ("mensal", "anual") and al["plano_validade"] and al["plano_validade"] > de:
                    de = al["plano_validade"]   # ainda tem dias pagos: soma em vez de perder
                ate = somar_meses(de, 1 if a["plano"] == "mensal" else 12)
                if al["plano"] != "bloqueado":
                    c.execute("update alunos set plano = %s, plano_validade = %s, origem = 'asaas' where id = %s",
                              (a["plano"], ate, a["aluno_id"]))
            c.execute("update assinaturas set status = %s, ativada_em = coalesce(ativada_em, now()) where id = %s",
                      ("cancelada" if a["status"] == "cancelada" else "ativa", aid))
            c.execute("""insert into pagamentos(asaas_pagamento, assinatura, valor, status, liberou_de, liberou_ate)
                         values(%s,%s,%s,%s,%s,%s) on conflict(asaas_pagamento) do update set status = excluded.status,
                           liberou_de = excluded.liberou_de, liberou_ate = excluded.liberou_ate""",
                      (p["id"], aid, p.get("value"), status, de, ate))
            if not a["ativada_em"]:   # comprou outro plano: a renovação do antigo não pode continuar cobrando
                outras = c.execute("""select * from assinaturas where aluno_id = %s and id <> %s and renova
                                      and status in ('ativa', 'pendente')""", (a["aluno_id"], aid)).fetchall()
        elif status in DEVOLVIDO:
            if a["status"] == "reembolsada" or not a["ativada_em"]:
                return
            c.execute("""update assinaturas set status = 'reembolsada', renova = false,
                         cancelada_em = coalesce(cancelada_em, now()) where id = %s""", (aid,))
            c.execute("update pagamentos set status = %s where asaas_pagamento = %s", (status, p["id"]))
            # Volta a validade para onde estava antes do último período que esta assinatura liberou.
            ult = c.execute("""select liberou_de from pagamentos where assinatura = %s and liberou_de is not null
                               order by liberou_de desc limit 1""", (aid,)).fetchone()
            if ult:
                resta = ult["liberou_de"] > hoje()
                c.execute("""update alunos set plano = case when %s then plano else 'gratuito' end, plano_validade = %s
                             where id = %s and plano in ('mensal', 'anual')""",
                          (resta, ult["liberou_de"] if resta else None, a["aluno_id"]))
            encerrar = a if a["asaas_assinatura"] or a["asaas_autorizacao"] else None
        elif status == "OVERDUE" and a["status"] == "pendente":
            c.execute("update assinaturas set status = 'expirada', renova = false where id = %s", (aid,))
            encerrar = a   # nunca pagou: apaga no Asaas para não gerar cobrança todo mês
    # Fora da transação: o Asaas pode demorar, e o banco não fica preso esperando.
    if encerrar:
        _apagar_no_asaas(encerrar)
    for o in outras:
        encerrar_renovacao(o)


def sincronizar_autorizacao(a: dict):
    """Pix Automático: lê a autorização no Asaas e acerta a assinatura daqui. Pode ser chamada quantas vezes for preciso."""
    aut = asaas("GET", "/pix/automatic/authorizations/" + a["asaas_autorizacao"])
    sub, fim = aut.get("subscriptionId"), aut.get("status") in AUTORIZACAO_FIM
    if sub and sub != a["asaas_assinatura"]:
        consulta("update assinaturas set asaas_assinatura = %s where id = %s returning id", (sub, a["id"]))
    # O Asaas só cria a assinatura depois do 1º pagamento: se ela existe, foi pago, mesmo que já tenham cancelado.
    if (aut.get("status") == "ACTIVE" or sub) and not a["ativada_em"]:
        aplicar_pagamento(a["id"], {"id": a["asaas_autorizacao"], "status": "RECEIVED", "value": a["valor"]})
    if fim:   # recusada, vencida ou cancelada no aplicativo do banco
        if sub and not _apagar_autorizacao(a):
            raise ErroAsaas(0, "Não foi possível encerrar a renovação no Asaas.")
        consulta("""update assinaturas set renova = false, cancelada_em = coalesce(cancelada_em, now()),
                      status = case status when 'pendente' then 'expirada' when 'ativa' then 'cancelada' else status end
                    where id = %s and (renova or status = 'pendente') returning id""", (a["id"],))
    elif aut.get("status") == "ACTIVE" and not a["asaas_pagamento"]:
        _achar_primeiro_pix(a)


def _achar_primeiro_pix(a: dict):
    """Guarda o código do 1º Pix, só para a equipe achar o pagamento se precisar devolver. Não libera nada."""
    dono = consulta("select cliente from asaas_clientes where aluno_id = %s", (a["aluno_id"],))
    if not dono:
        return
    try:
        lista = asaas("GET", f"/payments?customer={dono[0]['cliente']}&billingType=PIX&limit=20").get("data") or []
    except ErroAsaas:
        return
    desde = a["criada_em"].astimezone(FUSO).date().isoformat()
    for p in lista:
        if (p.get("status") in PAGO and not p.get("subscription") and not p.get("externalReference")
                and float(p.get("value") or 0) == float(a["valor"]) and str(p.get("dateCreated") or "") >= desde):
            consulta("""update assinaturas set asaas_pagamento = %s where id = %s and asaas_pagamento is null
                        and not exists (select 1 from assinaturas where asaas_pagamento = %s) returning id""", (p["id"], a["id"], p["id"]))
            return


def _conferir_no_asaas(a: dict):
    if a["asaas_autorizacao"]:
        sincronizar_autorizacao(a)
    elif a.get("asaas_checkout"):
        sincronizar_checkout(a)
    elif a["asaas_pagamento"]:
        aplicar_pagamento(a["id"], asaas("GET", "/payments/" + a["asaas_pagamento"]))


def encerrar_renovacao(a: dict) -> bool:
    """Para de renovar. O aluno continua usando até o fim do período pago."""
    if not _apagar_no_asaas(a):
        return False
    consulta("""update assinaturas set renova = false, cancelada_em = now(),
                  status = case when status = 'ativa' then 'cancelada' else 'expirada' end where id = %s returning id""", (a["id"],))
    return True


def _expirar(aid: int):
    consulta("update assinaturas set status = 'expirada', renova = false where id = %s and status = 'pendente' returning id", (aid,))


# ---------- rotas do aluno ----------
def _resumo(a: dict) -> dict:
    r = {k: a[k] for k in ("id", "plano", "forma", "parcelas", "renova", "status", "link", "ativada_em", "reembolso_pedido_em")}
    r["valor"] = float(a["valor"])
    desde, r["em_teste"] = a["ativada_em"], False
    if a["forma"] == "cartao_teste":   # os 7 dias de arrependimento contam da primeira cobrança, não do cadastro
        pg = consulta("select min(criado_em) as quando from pagamentos where assinatura = %s", (a["id"],))[0]["quando"]
        desde, r["em_teste"] = pg, bool(a["ativada_em"] and not pg)
    r["pode_desistir"] = bool(desde and a["status"] in ("ativa", "cancelada") and not a["reembolso_pedido_em"]
                              and _faz(desde) < datetime.timedelta(days=7))
    return r


def _vigente(aluno_id: str) -> dict | None:
    linha = consulta("""select * from assinaturas where aluno_id = %s and status in ('ativa', 'cancelada')
                        order by ativada_em desc nulls last limit 1""", (aluno_id,))
    return linha[0] if linha else None


@rota.get("/assinatura")
def ver(request: Request):
    u = _aluno(request)
    for p in consulta("select * from assinaturas where aluno_id = %s and status = 'pendente' and asaas_checkout is not null", (u["id"],)):
        if time.time() - _conferidas.get(p["id"], 0) > 4:   # voltou da página do cartão
            _conferidas[p["id"]] = time.time()
            try:
                sincronizar_checkout(p)
            except ErroAsaas:
                pass
    acesso = situacao_acesso(u)
    al = consulta("select plano, plano_validade from alunos where id = %s", (u["id"],))[0]
    a = _vigente(u["id"]) if al["plano"] in NOMES else None
    if a and a["asaas_autorizacao"] and a["renova"] and not a["asaas_assinatura"] and time.time() - _conferidas.get(a["id"], 0) > 60:
        _conferidas[a["id"]] = time.time()   # sem o código da assinatura, as renovações não seriam reconhecidas
        try:
            sincronizar_autorizacao(a)
            a = _vigente(u["id"])
        except ErroAsaas:
            pass
    return {"acesso": acesso, "plano": al["plano"], "plano_validade": al["plano_validade"],
            "assinatura": _resumo(a) if a else None, "pagamento_ligado": configurado(),
            "teste_cartao_dias": dias_teste_cartao(u)}


class Pedido(BaseModel):
    plano: str
    forma: str
    parcelas: int = 1
    cpf: str = Field(max_length=30)
    aceite: bool = False   # teste com cartão: a pessoa marcou que sabe da cobrança depois do período grátis


def _cliente(u: dict, doc: str) -> str:
    """Cadastro do aluno no Asaas. É sempre um cadastro só do Concursos: os outros sistemas da conta reconhecem
    pagamentos pelo cliente, e reaproveitar um cadastro deles misturaria as compras. Eles procuram o cliente pelo
    e-mail, por isso o e-mail vai na observação e não no campo próprio."""
    nome = (consulta("select nome from alunos where id = %s", (u["id"],))[0]["nome"] or u["email"])[:100]
    dados = {"name": nome, "cpfCnpj": doc, "observations": "Ensino Plus Concursos: " + u["email"], "notificationDisabled": True,
             "externalReference": "concursos-aluno:" + u["id"]}
    ja = consulta("select cliente from asaas_clientes where aluno_id = %s", (u["id"],))
    if ja:
        try:
            asaas("PUT", "/customers/" + ja[0]["cliente"], dados)
            return ja[0]["cliente"]
        except ErroAsaas as e:
            if e.codigo != 404:
                raise
    novo = asaas("POST", "/customers", dados)["id"]
    consulta("""insert into asaas_clientes(aluno_id, cliente) values(%s,%s)
                on conflict(aluno_id) do update set cliente = excluded.cliente returning cliente""", (u["id"], novo))
    return novo


def _com_pix(a: dict, aut: dict | None = None) -> dict:
    r = _resumo(a)
    if a["forma"] == "pix_auto":
        aut = aut or asaas("GET", "/pix/automatic/authorizations/" + a["asaas_autorizacao"])
        r["pix"] = {"codigo": aut["payload"], "imagem": aut["encodedImage"]}
    elif a["forma"] == "pix":
        q = asaas("GET", f"/payments/{a['asaas_pagamento']}/pixQrCode")
        r["pix"] = {"codigo": q["payload"], "imagem": q["encodedImage"]}
    return r


@rota.post("/assinatura")
def assinar(p: Pedido, request: Request):
    u = _aluno(request)
    if not regra_de_acesso()["cobranca_ativa"] or not configurado():
        raise HTTPException(503, "O pagamento online ainda não está ligado.")
    # Anual no Pix Automático fica de fora: os bancos recusam a maioria dessas autorizações.
    if (p.plano not in NOMES or p.forma not in ("pix", "cartao", "pix_auto", "cartao_teste")
            or (p.forma in ("pix_auto", "cartao_teste") and p.plano != "mensal")):
        raise HTTPException(400, "Plano ou forma de pagamento inválida")
    doc = documento(p.cpf)
    acesso = situacao_acesso(u)
    if acesso["motivo"] == "bloqueado":
        raise HTTPException(403, "Sua conta está bloqueada. Fale com a equipe Ensino Plus.")
    planos = consulta("select valor from conteudo where chave = 'planos'")
    if not planos:
        raise HTTPException(503, "Os preços não estão cadastrados.")
    planos = planos[0]["valor"]
    valor = float(planos[p.plano]["preco"])
    parcelas = p.parcelas if p.plano == "anual" and p.forma == "cartao" else 1
    if not 1 <= parcelas <= int(planos["anual"].get("parcelas", 12)):
        raise HTTPException(400, "Número de parcelas inválido")
    renova = p.plano == "mensal" and p.forma in ("cartao", "pix_auto", "cartao_teste")
    dias = dias_teste_cartao(u) if p.forma == "cartao_teste" else 0
    if p.forma == "cartao_teste" and not dias:
        raise HTTPException(409, "O período grátis com cartão vale uma vez, para quem ainda não assinou.")
    if p.forma == "cartao_teste" and not p.aceite:
        raise HTTPException(400, "Marque que você está de acordo com a cobrança depois do período grátis.")
    if p.plano == "mensal" and acesso["liberado"] and consulta(
            "select 1 from assinaturas where aluno_id = %s and status = 'ativa' and renova", (u["id"],)):
        raise HTTPException(409, "Seu plano mensal já renova sozinho. Não precisa pagar de novo.")

    for velha in consulta("select * from assinaturas where aluno_id = %s and status = 'pendente'", (u["id"],)):
        if not velha["asaas_pagamento"] and not velha["asaas_autorizacao"] and not velha.get("asaas_checkout"):
            if _faz(velha["criada_em"]) < datetime.timedelta(seconds=60):
                raise HTTPException(429, "Já estamos gerando seu pagamento. Aguarde alguns segundos.")
        else:
            # Pode ter sido pago agora mesmo, com o aviso ainda a caminho.
            _conferir_no_asaas(velha)
            agora = consulta("select * from assinaturas where id = %s", (velha["id"],))[0]
            if agora["status"] in ("ativa", "cancelada"):
                raise HTTPException(409, "Seu pagamento anterior acabou de ser confirmado. Atualize a página.")
            if agora["status"] != "pendente":
                continue
            igual = (velha["plano"], velha["forma"], velha["parcelas"], float(velha["valor"])) == (p.plano, p.forma, parcelas, valor)
            vale = datetime.timedelta(minutes=50) if velha["forma"] == "cartao_teste" else datetime.timedelta(hours=12)
            if igual and _faz(velha["criada_em"]) < vale:
                return _com_pix(velha)
        # Outro pagamento em aberto: apaga, para ninguém pagar duas vezes.
        if not _apagar_no_asaas(velha):
            raise HTTPException(502, "Não foi possível cancelar o pagamento anterior. Tente de novo em instantes.")
        _expirar(velha["id"])

    cliente = _cliente(u, doc)
    try:
        a = consulta("""insert into assinaturas(aluno_id, plano, forma, parcelas, valor, renova) values(%s,%s,%s,%s,%s,%s)
                        returning *""", (u["id"], p.plano, p.forma, parcelas, valor, renova))[0]
    except psycopg.errors.UniqueViolation:
        raise HTTPException(429, "Já estamos gerando seu pagamento. Aguarde alguns segundos.")
    corpo = {"customer": cliente, "billingType": "PIX" if p.forma == "pix" else "CREDIT_CARD",
             "externalReference": f"{PREFIXO}{a['id']}", "description": f"Ensino Plus Concursos - {NOMES[p.plano]}"}
    try:
        if p.forma == "pix_auto":
            amanha = (hoje() + datetime.timedelta(days=1)).isoformat()
            aut = asaas("POST", "/pix/automatic/authorizations", {
                "customerId": cliente, "frequency": "MONTHLY", "contractId": f"concursos-{a['id']}-{int(time.time())}",
                "startDate": amanha, "value": valor, "description": "Ensino Plus Concursos", "paymentCreationMode": "SUBSCRIPTION",
                "retryPolicy": "ALLOW_THREE_IN_SEVEN_DAYS",
                "immediateQrCode": {"value": valor, "originalValue": valor, "dueDate": amanha, "description": "Concursos - Plano Mensal",
                                    "expirationSeconds": 86400}})
            a["asaas_autorizacao"] = aut["id"]
            if not aut.get("payload") or not aut.get("encodedImage"):
                raise ErroAsaas(0, "O código Pix não foi gerado. Tente de novo.")
            a = consulta("update assinaturas set asaas_autorizacao = %s where id = %s returning *", (aut["id"], a["id"]))[0]
            return _com_pix(a, aut)
        if p.forma == "cartao_teste":
            site = os.environ.get("SITE_URL", "https://concursos.ensinoplus.com.br").rstrip("/") + "/"
            ck = asaas("POST", "/checkouts", {
                "billingTypes": ["CREDIT_CARD"], "chargeTypes": ["RECURRENT"], "minutesToExpire": 60,
                "externalReference": f"{PREFIXO}{a['id']}", "customer": cliente,
                "callback": {"successUrl": site, "cancelUrl": site, "expiredUrl": site},
                "items": [{"name": NOMES[p.plano], "description": f"{dias} dias grátis", "quantity": 1, "value": valor,
                           "imageBase64": _PONTO}],
                "subscription": {"cycle": "MONTHLY", "nextDueDate": (hoje() + datetime.timedelta(days=dias)).isoformat()}})
            a["asaas_checkout"] = ck["id"]
            if not ck.get("link"):
                raise ErroAsaas(0, "O link para cadastrar o cartão não foi gerado. Tente de novo.")
            a = consulta("update assinaturas set asaas_checkout = %s, link = %s, aceite_em = now() where id = %s returning *",
                         (ck["id"], ck["link"], a["id"]))[0]
            return _resumo(a)
        if renova:
            s = asaas("POST", "/subscriptions", corpo | {"cycle": "MONTHLY", "value": valor, "nextDueDate": hoje().isoformat()})
            a["asaas_assinatura"] = s["id"]
            pagos = asaas("GET", f"/subscriptions/{s['id']}/payments").get("data") or []
            if not pagos:
                raise ErroAsaas(0, "O link de pagamento não foi gerado. Tente de novo.")
            pg = pagos[0]
        else:
            preco = {"installmentCount": parcelas, "totalValue": valor} if parcelas > 1 else {"value": valor}
            pg = asaas("POST", "/payments", corpo | preco | {"dueDate": (hoje() + datetime.timedelta(days=1)).isoformat()})
            a["asaas_parcelamento"] = pg.get("installment")
        a["asaas_pagamento"] = pg["id"]
        a = consulta("""update assinaturas set asaas_pagamento = %s, asaas_parcelamento = %s, asaas_assinatura = %s, link = %s
                        where id = %s returning *""",
                     (pg["id"], a["asaas_parcelamento"], a["asaas_assinatura"], pg.get("invoiceUrl"), a["id"]))[0]
        return _com_pix(a)
    except HTTPException:
        if _apagar_no_asaas(a):
            _expirar(a["id"])
        raise


_conferidas: dict[int, float] = {}


@rota.get("/assinatura/{aid}")
def conferir(aid: int, request: Request):
    """A página pergunta de tempos em tempos se o pagamento caiu (funciona mesmo se o aviso do Asaas atrasar)."""
    u = usuario_do_token(request)
    linha = consulta("select * from assinaturas where id = %s and aluno_id = %s", (aid, u["id"]))
    if not linha:
        raise HTTPException(404, "Assinatura não encontrada")
    a = linha[0]
    if a["status"] == "pendente" and (a["asaas_pagamento"] or a["asaas_autorizacao"] or a.get("asaas_checkout")) and time.time() - _conferidas.get(aid, 0) > 4:
        _conferidas[aid] = time.time()
        _conferir_no_asaas(a)
        a = consulta("select * from assinaturas where id = %s", (aid,))[0]
    return _resumo(a)


@rota.post("/assinatura/cancelar")
def cancelar(request: Request):
    """Para a renovação automática. O acesso continua até o fim do período já pago."""
    u = usuario_do_token(request)
    linhas = consulta("select * from assinaturas where aluno_id = %s and status = 'ativa' and renova", (u["id"],))
    if not linhas:
        raise HTTPException(404, "Não há renovação automática para cancelar")
    for a in linhas:
        if not encerrar_renovacao(a):
            raise HTTPException(502, "Não foi possível cancelar agora. Tente de novo em instantes.")
    return ver(request)


@rota.post("/assinatura/desistir")
def desistir(request: Request):
    """Arrependimento em até 7 dias: registra o pedido e para a renovação. A devolução é feita pela equipe no Asaas."""
    u = usuario_do_token(request)
    a = _vigente(u["id"])
    if not a or not _resumo(a)["pode_desistir"]:
        raise HTTPException(400, "O prazo de 7 dias já passou ou o pedido já foi feito")
    if a["renova"] and not encerrar_renovacao(a):
        raise HTTPException(502, "Não foi possível registrar agora. Tente de novo em instantes.")
    consulta("update assinaturas set reembolso_pedido_em = now() where id = %s returning id", (a["id"],))
    return ver(request)


# ---------- aviso do Asaas (webhook) ----------
@rota.post("/asaas/aviso")
def aviso(corpo: dict, request: Request):
    esperado = os.environ.get("ASAAS_WEBHOOK_TOKEN", "").strip()
    recebido = request.headers.get("asaas-access-token", "")
    if not esperado or not hmac.compare_digest(recebido.encode(), esperado.encode()):
        raise HTTPException(401, "Não autorizado")
    if str(corpo.get("event") or "") in ("SUBSCRIPTION_DELETED", "SUBSCRIPTION_INACTIVATED"):
        consulta("""update assinaturas set renova = false, cancelada_em = coalesce(cancelada_em, now()),
                      status = case when status = 'ativa' then 'cancelada' else status end
                    where asaas_assinatura = %s and renova returning id""", (str((corpo.get("subscription") or {}).get("id") or ""),))
        return {"ok": True}
    if str(corpo.get("event") or "").startswith("PIX_AUTOMATIC_RECURRING_AUTHORIZATION_"):
        a = consulta("select * from assinaturas where asaas_autorizacao = %s", (str((corpo.get("authorization") or {}).get("id") or ""),))
        if not a:
            return {"ok": True, "ignorado": True}
        _ou_tente_depois(lambda: sincronizar_autorizacao(a[0]))
        return {"ok": True}
    if str(corpo.get("event") or "") == "CHECKOUT_PAID":
        a = consulta("select * from assinaturas where asaas_checkout = %s", (str((corpo.get("checkout") or {}).get("id") or ""),))
        if not a:
            return {"ok": True, "ignorado": True}
        _ou_tente_depois(lambda: sincronizar_checkout(a[0]))
        return {"ok": True}
    pg = corpo.get("payment") or {}
    if not pg.get("id"):
        return {"ok": True, "ignorado": True}
    if not pg.get("externalReference"):
        return _aviso_pix_automatico(pg)
    if not str(pg["externalReference"]).startswith(PREFIXO):
        return {"ok": True, "ignorado": True}   # cobrança de outro sistema da mesma conta
    try:
        real = asaas("GET", "/payments/" + urllib.parse.quote(str(pg["id"]), safe=""))
    except ErroAsaas as e:
        if e.codigo == 404:
            return {"ok": True, "ignorado": True}
        raise HTTPException(503, "Tente de novo")   # o Asaas reenvia o aviso mais tarde
    ref = str(real.get("externalReference") or "")
    if real.get("deleted") or not re.fullmatch(re.escape(PREFIXO) + r"\d{1,15}", ref):
        return {"ok": True, "ignorado": True}
    aplicar_pagamento(int(ref[len(PREFIXO):]), real)
    return {"ok": True}


def _ou_tente_depois(f):
    """Se o Asaas não responder, devolve erro: ele reenvia o aviso mais tarde."""
    try:
        return f()
    except ErroAsaas as e:
        if e.codigo == 404:
            return None
        raise HTTPException(503, "Tente de novo")


def _aviso_pix_automatico(pg: dict) -> dict:
    """Pagamento sem código: só interessa se for de um Pix Automático daqui."""
    pid, sub = str(pg["id"]), str(pg.get("subscription") or "")

    def dona():
        return consulta("""select * from assinaturas where (asaas_autorizacao is not null or asaas_checkout is not null)
                           and (asaas_pagamento = %s or asaas_assinatura = %s)""", (pid, sub or None))

    achou = dona()
    if not achou:
        # Do cliente certo, mas ainda sem o vínculo gravado: 1º pagamento, ou assinatura recém-criada.
        soltas = consulta("""select s.* from assinaturas s join asaas_clientes c on c.aluno_id = s.aluno_id
                             where c.cliente = %s and s.asaas_autorizacao is not null
                             and (s.asaas_assinatura is null or s.asaas_pagamento is null)
                             and s.status in ('pendente', 'ativa')""", (str(pg.get("customer") or ""),))
        for a in soltas:
            _ou_tente_depois(lambda: sincronizar_autorizacao(a))
        cartoes = consulta("""select s.* from assinaturas s join asaas_clientes c on c.aluno_id = s.aluno_id
                              where c.cliente = %s and s.asaas_checkout is not null and s.status = 'pendente'""",
                           (str(pg.get("customer") or ""),))
        for a in cartoes:
            _ou_tente_depois(lambda: sincronizar_checkout(a))
        achou = dona() if soltas or cartoes else []
        if not achou:
            return {"ok": True, "ignorado": True}
    real = _ou_tente_depois(lambda: asaas("GET", "/payments/" + urllib.parse.quote(pid, safe="")))
    if not real or real.get("deleted"):
        return {"ok": True, "ignorado": True}
    a = achou[0]
    if real.get("subscription") and real["subscription"] == a["asaas_assinatura"]:
        aplicar_pagamento(a["id"], real)                     # renovação (ou devolução dela)
    elif real.get("status") in DEVOLVIDO and pid == a["asaas_pagamento"]:
        aplicar_pagamento(a["id"], real)                     # devolução do 1º pagamento
    return {"ok": True}                                      # 1º pagamento: já contou pela autorização


# ---------- administração ----------
@rota.get("/admin/assinaturas")
def listar_admin(request: Request):
    from admin import exigir_admin

    exigir_admin(request)
    linhas = consulta("""select s.id, s.plano, s.forma, s.parcelas, s.valor::float as valor, s.renova, s.status, s.criada_em,
                                s.ativada_em, s.cancelada_em, s.reembolso_pedido_em, coalesce(s.asaas_pagamento, s.asaas_autorizacao) as asaas_pagamento, a.nome, a.email, a.plano_validade,
                                (select count(*) from pagamentos p where p.assinatura = s.id)::int as pagamentos
                         from assinaturas s left join alunos a on a.id = s.aluno_id where s.status <> 'expirada'
                         order by (s.reembolso_pedido_em is not null and s.status <> 'reembolsada') desc, s.criada_em desc limit 300""")
    return {"assinaturas": linhas, "configurado": configurado(), "cobranca_ativa": regra_de_acesso()["cobranca_ativa"],
            "teste": os.environ.get("ASAAS_API_KEY", "").strip().startswith("$aact_hmlg_")}


@rota.post("/admin/assinaturas/{aid}/cancelar")
def cancelar_admin(aid: int, request: Request):
    from admin import exigir_admin, registrar

    adm = exigir_admin(request)
    linha = consulta("select * from assinaturas where id = %s and renova and status in ('ativa', 'pendente')", (aid,))
    if not linha:
        raise HTTPException(404, "Esta assinatura não tem renovação para cancelar")
    if not encerrar_renovacao(linha[0]):
        raise HTTPException(502, "O Asaas não respondeu. Tente de novo em instantes.")
    registrar(adm, "cancelar_assinatura", str(aid), {"plano": linha[0]["plano"]})
    return {"ok": True}
