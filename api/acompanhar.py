"""Acompanhar concurso: o aluno toca no botão e recebe por e-mail os prazos e as mudanças do edital.

Avisos: inscrições abriram; acabam em 3 dias; último dia; prova em 30, 7 e 1 dia; edital mudou; suspenso, cancelado ou retomado.

Proteções:
- Começa DESLIGADO. Um administrador liga no painel (Concursos > Avisos por e-mail).
- Cada aviso tem uma chave (tipo + data) gravada ANTES do envio em avisos_concurso: o banco recusa o segundo igual.
  Se a data mudar, a chave muda e o aviso da data nova sai normalmente.
- Queda no meio do envio, ou demora sem resposta do Brevo: não dá para saber se saiu, então não repete (fica "sem confirmação").
  Recusa clara do Brevo: tenta de novo de hora em hora, até 8 vezes.
- Tudo é conferido de novo no banco na hora de enviar: quem parou de acompanhar não recebe, e vale a data que está no site.
- No máximo um e-mail por aluno por dia, com todos os concursos juntos, e um teto de e-mails por dia no site inteiro.
- Só envia onde há BREVO_API_KEY e SITE_URL (no servidor publicado).
"""
import hashlib
import hmac
import html
import os
import threading
import time
import urllib.error
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel

from lembretes import _chave_assinatura, _pagina, _site
from main import consulta, exigir_acesso, pool, usuario_do_token

rota = APIRouter()
FUSO = timezone(timedelta(hours=-3))
PADRAO = {"ativo": False, "hora": 8, "teto": 100}
MAX_POR_ALUNO = 30
TRAVA = 812607   # um envio por vez, mesmo com dois servidores
TENTATIVAS = 8   # uma por hora
PARADAS = {"suspensao": "Concurso suspenso", "cancelamento": "Concurso cancelado", "retomada": "Concurso retomado"}


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists acompanhados(
            conta_id uuid not null references contas(id) on delete cascade,
            concurso_id integer not null references concursos(id) on delete cascade,
            desde timestamptz not null default now(),
            primary key (conta_id, concurso_id))""")
        c.execute("""create table if not exists avisos_concurso(
            conta_id uuid not null references contas(id) on delete cascade,
            concurso_id integer not null references concursos(id) on delete cascade,
            chave text not null,
            dia date not null,
            estado text not null default 'enviando',
            tentativas integer not null default 1,
            erro text,
            tentado_em timestamptz not null default now(),
            primary key (conta_id, concurso_id, chave))""")
        c.execute("create index if not exists avisos_concurso_dia on avisos_concurso(dia, conta_id)")
        for t in ("acompanhados", "avisos_concurso"):
            try:
                with c.transaction():
                    c.execute(f"alter table {t} owner to concursos_app")
            except Exception:
                pass


def config() -> dict:
    linha = consulta("select valor from conteudo where chave = 'avisos_concurso'")
    return {**PADRAO, **(linha[0]["valor"] if linha else {})}


def _salvar_config(valor: dict):
    consulta("""insert into conteudo(chave, valor, atualizado) values('avisos_concurso', %s, now())
                on conflict (chave) do update set valor = excluded.valor, atualizado = now() returning chave""", (Jsonb(valor),))


def _agora() -> datetime:
    return datetime.now(FUSO)


def _pode_enviar() -> bool:
    return bool(os.environ.get("BREVO_API_KEY", "").strip() and _site())


# ---------- 1) O que avisar hoje ----------
def avisos_do_concurso(c: dict, mudancas: list[dict], desde: datetime, hoje: date) -> list[dict]:
    """Avisos devidos hoje para quem acompanha `c` desde `desde`. Não consulta nada: só datas, para poder simular."""
    desde_dia = desde.astimezone(FUSO).date()
    saida, parada = [], None
    for m in sorted(mudancas, key=lambda m: m["id"]):
        if m["tipo"] in PARADAS:
            parada = m["tipo"]
    for m in mudancas:
        if m["atualizado_em"] < desde or m["atualizado_em"].astimezone(FUSO).date() < hoje - timedelta(days=7):
            continue
        mexeu_em_data = any(x.get("de") is not None for x in m["mudancas"] or [])
        recente = (m["data"] or m["atualizado_em"].astimezone(FUSO).date()) >= hoje - timedelta(days=15)
        if m["tipo"] in PARADAS and m["tipo"] != parada:
            continue   # já foi substituída por outra (suspenso e depois retomado)
        if m["tipo"] in PARADAS or mexeu_em_data or recente:
            saida.append({"tipo": m["tipo"] if m["tipo"] in PARADAS else "mudou", "chave": f"retificacao:{m['id']}", "mudanca": m})
    if parada in ("suspensao", "cancelamento") or (c["prova_data"] and c["prova_data"] < hoje):
        return saida   # parado ou já realizado: prazos não valem
    ini, fim, prova = c["inscricoes_inicio"], c["inscricoes_fim"], c["prova_data"]
    # As faixas cobrem um ou dois dias perdidos (servidor fora do ar, teto atingido) sem avisar com muito atraso.
    if ini and (not fim or fim >= hoje) and desde_dia < ini and ini <= hoje <= ini + timedelta(days=2):
        saida.append({"tipo": "abriu", "chave": f"abriu:{ini}"})
    if desde_dia < hoje:   # quem acabou de tocar no botão já viu as datas na tela
        if fim and (not ini or ini <= hoje):
            falta = (fim - hoje).days
            if 1 <= falta <= 3:
                saida.append({"tipo": "acaba", "dias": falta, "chave": f"acaba:{fim}"})
            elif falta == 0:
                saida.append({"tipo": "ultimo", "chave": f"ultimo:{fim}"})
        if prova:
            falta = (prova - hoje).days
            for marco, minimo in ((30, 28), (7, 5), (1, 1)):
                if minimo <= falta <= marco:
                    saida.append({"tipo": "prova", "dias": falta, "chave": f"prova{marco}:{prova}"})
    # Inscrição que abre com prazo curtíssimo: um aviso só, o do prazo.
    if any(a["tipo"] in ("acaba", "ultimo") for a in saida):
        saida = [a for a in saida if a["tipo"] != "abriu"]
    return saida


def devidos(conta_id, hoje: date) -> list[dict]:
    """[{concurso, avisos}] ainda não enviados para o aluno, lidos do banco agora."""
    linhas = consulta("""select c.*, a.desde from acompanhados a join concursos c on c.id = a.concurso_id
        where a.conta_id = %s and c.publicado order by c.prova_data nulls last, c.id""", (conta_id,))
    if not linhas:
        return []
    ids = [c["id"] for c in linhas]
    mudancas = consulta("""select id, concurso_id, tipo, titulo, url, data, resumo, mudancas, atualizado_em from retificacoes
        where concurso_id = any(%s) and estado = 'lida' order by id""", (ids,))
    feitos = {(x["concurso_id"], x["chave"]) for x in consulta(
        "select concurso_id, chave from avisos_concurso where conta_id = %s and not (estado = 'erro' and tentativas < %s and tentado_em < now() - interval '55 minutes')", (conta_id, TENTATIVAS))}
    saida = []
    for c in linhas:
        av = [a for a in avisos_do_concurso(c, [m for m in mudancas if m["concurso_id"] == c["id"]], c["desde"], hoje)
              if (c["id"], a["chave"]) not in feitos]
        if av:
            saida.append({"concurso": c, "avisos": av})
    return saida


# ---------- 2) O e-mail ----------
def _br(d) -> str:
    d = d if isinstance(d, date) else date.fromisoformat(str(d)[:10])
    return d.strftime("%d/%m/%Y")


def _dias(n: int) -> str:
    return "amanhã" if n == 1 else f"em {n} dias"


def _frase(a: dict, c: dict) -> str:
    if a["tipo"] == "abriu":
        return "As inscrições abriram" + (f" e vão até {_br(c['inscricoes_fim'])}" if c["inscricoes_fim"] else "")
    if a["tipo"] == "acaba":
        return f"As inscrições acabam {_dias(a['dias'])}, em {_br(c['inscricoes_fim'])}"
    if a["tipo"] == "ultimo":
        return "Hoje é o último dia de inscrição"
    if a["tipo"] == "prova":
        return f"A prova é {_dias(a['dias'])}, em {_br(c['prova_data'])}"
    if a["tipo"] in PARADAS:
        return PARADAS[a["tipo"]]
    return "O edital mudou"


_ORDEM = ["cancelamento", "suspensao", "ultimo", "acaba", "retomada", "mudou", "prova", "abriu"]


def montar(itens: list[dict], conta_id) -> dict:
    """Assunto, título, texto e corpo do e-mail. Tudo que vem do banco passa por html.escape."""
    e = html.escape
    todos = sorted(((a, i["concurso"]) for i in itens for a in i["avisos"]), key=lambda x: _ORDEM.index(x[0]["tipo"]))
    primeiro, c0 = todos[0]
    assunto = f"{_frase(primeiro, c0)}: {c0['orgao']}" if len(itens) == 1 else f"Novidades em {len(itens)} concursos que você acompanha"
    titulo = e(_frase(primeiro, c0)) if len(itens) == 1 else e(f"Novidades em {len(itens)} concursos")
    texto = f"Aviso sobre o concurso <b>{e(c0['orgao'])}</b>, que você acompanha." if len(itens) == 1 else "Veja o que há de novo nos concursos que você acompanha."
    linha = lambda r, v: (f'<tr><td style="padding:7px 0;border-top:1px solid #e2e8f0;font-size:14px;color:#64748b">{e(r)}</td>'
                          f'<td align="right" style="padding:7px 0;border-top:1px solid #e2e8f0;font-size:14px;font-weight:bold;color:#0f172a">{v}</td></tr>')
    blocos = ""
    for i in itens:
        c = i["concurso"]
        avisos, linhas, doc = sorted(i["avisos"], key=lambda a: _ORDEM.index(a["tipo"])), "", ""
        frases = avisos if len(itens) > 1 else avisos[1:] if avisos[0]["tipo"] == primeiro["tipo"] else avisos
        for a in avisos:
            m = a.get("mudanca")
            if not m:
                continue
            if m["resumo"]:
                linhas += f'<tr><td colspan="2" style="padding:7px 0;border-top:1px solid #e2e8f0;font-size:14px;color:#334155">{e(m["resumo"])}</td></tr>'
            for x in (m["mudancas"] or []):
                if x.get("campo") in ("inscricoes_inicio", "inscricoes_fim", "isencao_fim", "prova_data"):
                    antes = f'<s style="color:#94a3b8;font-weight:normal">{_br(x["de"])}</s> para ' if x.get("de") else ""
                    linhas += linha(x.get("rotulo") or "Data", antes + (_br(x["para"]) if x.get("para") else "sem data definida"))
            if (m["url"] or "").startswith("http"):
                doc = f'<a href="{e(m["url"])}" style="color:#1d3fd6">Documento da mudança</a> · '
        mostrados = {x.get("campo") for a in avisos if a.get("mudanca") for x in a["mudanca"]["mudancas"] or []}
        parado = any(a["tipo"] in ("suspensao", "cancelamento") for a in avisos)
        if not parado:
            if c["inscricoes_fim"] and "inscricoes_fim" not in mostrados and not any(a["tipo"] == "prova" for a in avisos):
                linhas += linha("Inscrições até", _br(c["inscricoes_fim"]))
            if c["taxa"] and any(a["tipo"] in ("abriu", "acaba", "ultimo") for a in avisos):
                linhas += linha("Taxa", e(c["taxa"]))
            if c["prova_data"] and "prova_data" not in mostrados:
                linhas += linha("Prova objetiva", _br(c["prova_data"]))
            if c["cidades"] and any(a["tipo"] == "prova" for a in avisos):
                linhas += linha("Cidades de prova", e(c["cidades"][:160]))
        edital = f'<a href="{e(c["edital_url"])}" style="color:#1d3fd6">Edital oficial</a> · ' if (c["edital_url"] or "").startswith("http") else ""
        blocos += (f'<div style="border:1px solid #dbe2ff;border-radius:14px;padding:14px 16px;margin:0 0 14px">'
                   f'<p style="margin:0 0 6px;font-size:15px;font-weight:bold;color:#0f172a">{e(c["orgao"])}</p>'
                   + "".join(f'<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:#b45309">{e(_frase(a, c))}</p>' for a in frases)
                   + f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{linhas}</table>'
                   f'<p style="margin:10px 0 0;font-size:12px;color:#64748b">{edital}{doc}'
                   f'<a href="{e(link_parar(conta_id, c["id"]))}" style="color:#64748b">Deixar de acompanhar</a></p></div>')
    blocos += '<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#64748b">As datas podem mudar. Confira sempre o edital oficial antes de se inscrever ou viajar para a prova.</p>'
    destino = f"{_site()}/?concurso={c0['id']}" if len(itens) == 1 else f"{_site()}/"
    aviso = ('Você recebe este e-mail porque tocou em "Acompanhar concurso" no site. '
             f'<a href="{e(link_parar(conta_id, 0))}" style="color:#1d3fd6">Parar todos os avisos de concursos</a>.')
    return {"assunto": assunto[:150], "titulo": titulo, "texto": texto, "botao": "Ver concurso" if len(itens) == 1 else "Ver meus concursos",
            "link": destino, "aviso": aviso, "extra": blocos}


def _mandar(para: str, nome: str | None, m: dict, prefixo: str = ""):
    from contas import _enviar_email
    nome = ((nome or "").split() or [""])[0].capitalize() or None
    _enviar_email(para, nome, prefixo + m["assunto"], m["titulo"], m["texto"], m["botao"], m["link"], aviso=m["aviso"], extra_html=m["extra"])


# ---------- 3) Envio ----------
def _foi_recusado(erro: Exception) -> bool:
    """True só quando é certo que o e-mail NÃO saiu. Demora sem resposta é dúvida: melhor não repetir."""
    causa = erro.__cause__ or erro.__context__ or erro
    if isinstance(causa, urllib.error.HTTPError):
        return causa.code not in (502, 504)   # nesses dois o Brevo pode ter recebido
    motivo = getattr(causa, "reason", None)
    return isinstance(causa, urllib.error.URLError) and not isinstance(motivo, TimeoutError) and isinstance(motivo, (ConnectionRefusedError, OSError))


def enviar_para(conta_id, hoje: date) -> str:
    """Envia o e-mail do dia de um aluno. Devolve: nada | enviado | erro | incerto."""
    conta = consulta("""select c.id, c.email, c.nome from contas c left join alunos a on a.id = c.id
        where c.id = %s and c.confirmado_em is not null and coalesce(a.plano, '') <> 'bloqueado'
          and not exists (select 1 from avisos_concurso v where v.conta_id = c.id and v.dia = %s and v.estado <> 'erro')""", (conta_id, hoje))
    itens = devidos(conta_id, hoje) if conta else []
    if not itens:
        return "nada"
    mensagem = montar(itens, conta_id)   # monta antes de reservar: um erro aqui não gasta o aviso
    chaves = [(i["concurso"]["id"], a["chave"]) for i in itens for a in i["avisos"]]
    with pool.connection() as c, c.transaction():   # reserva tudo ou nada
        for cid, chave in chaves:
            r = c.execute("""insert into avisos_concurso(conta_id, concurso_id, chave, dia) values(%s,%s,%s,%s)
                on conflict (conta_id, concurso_id, chave) do update set estado = 'enviando', dia = excluded.dia, tentado_em = now(),
                    tentativas = avisos_concurso.tentativas + 1
                  where avisos_concurso.estado = 'erro' and avisos_concurso.tentativas < %s returning chave""",
                          (conta_id, cid, chave, hoje, TENTATIVAS)).fetchone()
            if not r:
                raise RuntimeError("aviso já reservado por outro processo")
    estado, erro = "enviado", None
    try:
        _mandar(conta[0]["email"], conta[0]["nome"], mensagem)
    except Exception as x:
        estado, erro = ("erro" if _foi_recusado(x) else "incerto"), str(x.__cause__ or x.__context__ or x)[:200]
        print("[avisos] falha para", conta_id, estado, erro, flush=True)
    consulta("""update avisos_concurso set estado = %s, erro = %s where conta_id = %s and dia = %s and estado = 'enviando' returning chave""",
             (estado, erro, conta_id, hoje))
    return estado


def candidatos(hoje: date) -> list:
    """Contas com algum aviso devido hoje. Quem tem prazo acabando vem primeiro."""
    contas = consulta("""select distinct a.conta_id from acompanhados a join contas c on c.id = a.conta_id join concursos k on k.id = a.concurso_id
        left join alunos al on al.id = c.id
        where k.publicado and c.confirmado_em is not null and coalesce(al.plano, '') <> 'bloqueado'
          and not exists (select 1 from avisos_concurso v where v.conta_id = c.id and v.dia = %s and v.estado <> 'erro')""", (hoje,))
    fila = []
    for x in contas:
        itens = devidos(x["conta_id"], hoje)
        if itens:
            fila.append((min(_ORDEM.index(a["tipo"]) for i in itens for a in i["avisos"]), str(x["conta_id"])))
    return [c for _, c in sorted(fila)]


def _usados(hoje: date) -> int:
    return consulta("select count(distinct conta_id)::int as n from avisos_concurso where dia = %s", (hoje,))[0]["n"]


def rodada(agora: datetime | None = None, pausa: float = 0.3) -> dict:
    """Uma passada. Só age ligado, da hora escolhida até as 21h, e um processo por vez."""
    agora, cfg = agora or _agora(), config()
    resumo = {"enviado": 0, "erro": 0, "incerto": 0, "fora_do_teto": 0}
    if not cfg["ativo"] or not int(cfg["hora"]) <= agora.hour < 21:
        return resumo
    hoje = agora.astimezone(FUSO).date()
    with pool.connection() as trava:
        if not trava.execute("select pg_try_advisory_lock(%s)", (TRAVA,)).fetchone()["pg_try_advisory_lock"]:
            return resumo
        try:
            # Reserva de uma rodada anterior que não terminou (servidor reiniciou no meio): pode ter saído, não repete.
            consulta("update avisos_concurso set estado = 'incerto', erro = 'o servidor reiniciou durante o envio' where estado = 'enviando' returning chave")
            fila, vagas = candidatos(hoje), max(0, int(cfg["teto"]) - _usados(hoje))
            for conta_id in fila[:vagas]:
                if not config()["ativo"]:
                    break   # desligaram no painel no meio da rodada
                try:
                    r = enviar_para(conta_id, hoje)
                except Exception as e:
                    print("[avisos] erro para", conta_id, repr(e)[:200], flush=True)
                    r = "erro"
                resumo[r] = resumo.get(r, 0) + 1
                time.sleep(pausa)
            resumo["fora_do_teto"] = max(0, len(fila) - vagas)
        finally:
            trava.execute("select pg_advisory_unlock(%s)", (TRAVA,))
    if resumo["fora_do_teto"]:
        _avisar_teto(hoje, int(cfg["teto"]), resumo["fora_do_teto"])
    if resumo["enviado"] or resumo["erro"] or resumo["incerto"]:
        print("[avisos]", resumo, flush=True)
    return resumo


def _avisar_teto(hoje: date, teto: int, faltaram: int):
    """Avisa o administrador, uma vez por dia, que o envio parou no teto."""
    cfg, para = config(), os.environ.get("ADMIN_PRINCIPAL", "").strip()
    if cfg.get("teto_avisado") == hoje.isoformat():
        return
    _salvar_config({**cfg, "teto_avisado": hoje.isoformat()})
    if para:
        try:
            from contas import _enviar_email
            _enviar_email(para, None, "Avisos de concursos: o envio parou no teto do dia", "O envio parou no teto do dia",
                          f"Hoje já saíram {teto} e-mails de aviso, que é o teto. Ficaram {faltaram} aluno(s) sem receber. "
                          "Se o número for normal, aumente o teto no painel, em Concursos. Se não for, desligue os avisos e confira.",
                          "Abrir o painel", _site() + "/admin.html", aviso="Aviso automático do site.")
        except Exception as e:
            print("[avisos] falha ao avisar o teto:", e, flush=True)


def _laco():
    time.sleep(90)
    while True:
        try:
            rodada()
        except Exception as e:
            print("[avisos] erro na rodada:", e, flush=True)
        time.sleep(600)


def iniciar():
    if _pode_enviar():
        threading.Thread(target=_laco, daemon=True, name="avisos-concurso").start()


# ---------- 4) Parar pelo link do e-mail (sem login) ----------
def _assinar(conta_id, concurso_id) -> str:
    return hmac.new(_chave_assinatura(), f"concurso|{conta_id}|{concurso_id}".encode(), hashlib.sha256).hexdigest()[:32]


def link_parar(conta_id, concurso_id) -> str:
    """concurso_id 0 = todos."""
    return f"{_site()}/api/acompanhar/parar?c={conta_id}&k={concurso_id}&t={_assinar(conta_id, concurso_id)}"


def _conferir_link(c: str, k: int, t: str) -> bool:
    return bool(c) and hmac.compare_digest(_assinar(c, k).encode(), (t or "").encode())


@rota.get("/api/acompanhar/parar", response_class=HTMLResponse)
def parar_pergunta(c: str = "", k: int = 0, t: str = ""):
    """Só pergunta. Antivírus de e-mail abre os links sozinho: se abrir já parasse, o aluno perderia os avisos sem saber."""
    if not _conferir_link(c, k, t):
        return HTMLResponse(_pagina("Link inválido", "Este link não funcionou. Entre na sua conta e pare de acompanhar na página do concurso."), status_code=400)
    nome = consulta("select orgao from concursos where id = %s", (k,)) if k else []
    o_que = f"os avisos de <b>{html.escape(nome[0]['orgao'])}</b>" if nome else "os avisos deste concurso" if k else "todos os avisos de concursos"
    return HTMLResponse(_pagina("Parar de receber?", f'Você vai deixar de receber {o_que} por e-mail.</p><form method="post" action="/api/acompanhar/parar?c={html.escape(c)}&amp;k={k}&amp;t={html.escape(t)}">'
                                '<button style="background:#1d3fd6;color:#fff;border:0;padding:12px 22px;border-radius:12px;font-weight:700;font-size:15px;cursor:pointer">Sim, parar</button></form><p>'))


@rota.post("/api/acompanhar/parar", response_class=HTMLResponse)
def parar_confirma(c: str = "", k: int = 0, t: str = ""):
    if not _conferir_link(c, k, t):
        return HTMLResponse(_pagina("Link inválido", "Este link não funcionou. Entre na sua conta e pare de acompanhar na página do concurso."), status_code=400)
    consulta("delete from acompanhados where conta_id = %s::uuid and (%s = 0 or concurso_id = %s) returning concurso_id", (c, k, k))
    return HTMLResponse(_pagina("Pronto, avisos desligados", "Você não vai mais receber esses avisos. Para voltar, abra o concurso no site e toque em Acompanhar concurso."))


# ---------- 5) Aluno ----------
@rota.get("/api/acompanhar")
def meus(request: Request):
    u = usuario_do_token(request)
    return {"ids": [x["concurso_id"] for x in consulta("select concurso_id from acompanhados where conta_id = %s order by desde", (u["id"],))],
            "emails": bool(config()["ativo"])}


class Seguir(BaseModel):
    seguir: bool


@rota.put("/api/acompanhar/{cid}")
def seguir(cid: int, corpo: Seguir, request: Request):
    u = usuario_do_token(request)
    if corpo.seguir:
        exigir_acesso(request)
        if not consulta("select 1 from concursos where id = %s and publicado", (cid,)):
            raise HTTPException(404, "Esse concurso não está mais no site.")
        if consulta("select count(*)::int as n from acompanhados where conta_id = %s and concurso_id <> %s", (u["id"], cid))[0]["n"] >= MAX_POR_ALUNO:
            raise HTTPException(400, f"Você já acompanha {MAX_POR_ALUNO} concursos. Deixe de acompanhar algum para incluir outro.")
        consulta("insert into acompanhados(conta_id, concurso_id) values(%s,%s) on conflict do nothing returning concurso_id", (u["id"], cid))
    else:
        consulta("delete from acompanhados where conta_id = %s and concurso_id = %s returning concurso_id", (u["id"], cid))
    return meus(request)


# ---------- 6) Painel ----------
class ConfigAvisos(BaseModel):
    ativo: bool
    hora: int = 8
    teto: int = 100


@rota.get("/api/admin/avisos-concurso")
def ver_config(request: Request):
    from admin import exigir_admin
    exigir_admin(request)
    cfg, hoje = config(), _agora().date()
    estados = {x["estado"]: x["n"] for x in consulta("select estado, count(distinct conta_id)::int as n from avisos_concurso where dia = %s group by 1", (hoje,))}
    return {"ativo": cfg["ativo"], "hora": cfg["hora"], "teto": cfg["teto"], "parou_no_teto": cfg.get("teto_avisado") == hoje.isoformat(),
            "alunos": consulta("select count(distinct conta_id)::int as n from acompanhados")[0]["n"],
            "enviados": estados.get("enviado", 0), "falhas": estados.get("erro", 0), "incertos": estados.get("incerto", 0),
            "faltam": len(candidatos(hoje)), "pode_enviar": _pode_enviar()}


@rota.put("/api/admin/avisos-concurso")
def salvar_config(corpo: ConfigAvisos, request: Request):
    from admin import exigir_admin, registrar
    adm = exigir_admin(request)
    if not 6 <= corpo.hora <= 20:
        raise HTTPException(400, "Escolha uma hora entre 6h e 20h.")
    if not 1 <= corpo.teto <= 1000:
        raise HTTPException(400, "O teto precisa ficar entre 1 e 1000 e-mails por dia.")
    novo = {**config(), "ativo": corpo.ativo, "hora": corpo.hora, "teto": corpo.teto}
    _salvar_config(novo)
    registrar(adm, "avisos_concurso", "config", novo)
    return novo


def exemplos(hoje: date) -> list[list[dict]]:
    """Um conjunto de avisos de cada tipo, com concurso inventado, para conferir o visual do e-mail."""
    def conc(orgao="Tribunal de Exemplo (dados fictícios)", fim=20, prova=90):
        return {"id": 0, "orgao": orgao, "inscricoes_inicio": hoje - timedelta(days=10), "inscricoes_fim": hoje + timedelta(days=fim),
                "prova_data": hoje + timedelta(days=prova), "taxa": "R$ 90,00", "cidades": "Fortaleza e Sobral", "edital_url": ""}
    def mud(tipo, resumo, mudancas=()):
        return {"tipo": tipo, "mudanca": {"resumo": resumo, "mudancas": list(mudancas), "url": ""}}
    d = lambda n: (hoje + timedelta(days=n)).isoformat()
    um = lambda a, **k: [{"concurso": conc(**k), "avisos": [a]}]
    mudou = mud("mudou", "A prova foi adiada e as inscrições ganharam mais 7 dias.", [
        {"campo": "inscricoes_fim", "rotulo": "Inscrições até", "de": d(13), "para": d(20)}, {"campo": "prova_data", "rotulo": "Prova objetiva", "de": d(76), "para": d(90)}])
    return [um({"tipo": "abriu"}), um({"tipo": "acaba", "dias": 3}, fim=3), um({"tipo": "ultimo"}, fim=0),
            um({"tipo": "prova", "dias": 30}, fim=-20, prova=30), um({"tipo": "prova", "dias": 7}, fim=-40, prova=7), um({"tipo": "prova", "dias": 1}, fim=-40, prova=1),
            um(mudou), um(mud("suspensao", "O concurso foi suspenso por decisão judicial.")),
            um({"tipo": "acaba", "dias": 3}, fim=3) + um(mudou, orgao="Prefeitura de Exemplo (dados fictícios)")]


def enviar_exemplos(conta_id, email: str, nome: str | None) -> int:
    lista = exemplos(_agora().date())
    for n, itens in enumerate(lista, 1):
        _mandar(email, nome, montar(itens, conta_id), prefixo=f"[Teste {n} de {len(lista)}] ")
        time.sleep(0.5)
    return len(lista)


@rota.post("/api/admin/avisos-concurso/teste")
def teste(request: Request):
    """Manda um exemplo de cada e-mail para o próprio administrador. Não usa dados de alunos nem conta no teto."""
    from admin import exigir_admin
    adm = exigir_admin(request)
    if not _pode_enviar():
        raise HTTPException(400, "Este servidor não envia e-mails.")
    linha = consulta("select id, email, nome from contas where id = %s::uuid", (adm["id"],))
    if not linha:
        raise HTTPException(400, "Sua conta de login não foi encontrada.")
    return {"ok": True, "para": linha[0]["email"], "quantos": enviar_exemplos(linha[0]["id"], linha[0]["email"], linha[0]["nome"])}
