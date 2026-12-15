"""Lembrete por e-mail: no fim do dia, avisa quem ainda não estudou hoje.

Regras:
- Começa DESLIGADO. Um administrador liga no painel (Resumo > Lembrete por e-mail) e escolhe a hora.
- Recebe: conta confirmada, que não pediu para parar, não é administrador, já escolheu a área, tem acesso
  liberado (teste ou plano), ainda não estudou hoje e estudou nos últimos 14 dias (ou criou a conta há até 7 dias).
  Quem sumiu há mais tempo não recebe, para o lembrete não virar insistência.
- No máximo um por aluno por dia (tabela lembretes_enviados, que também impede envio duplo com 2 processos).
- Todo e-mail tem o link "parar de receber", que vale sem login.
- Só envia onde há BREVO_API_KEY (no servidor publicado). No PC, a rotina nem liga.
"""
import hashlib
import hmac
import html
import os
import threading
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel

from main import consulta, pool, situacao_acesso

rota = APIRouter()
FUSO = timezone(timedelta(hours=-3))
PADRAO = {"ativo": False, "hora": 19, "limite_dia": 250}


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("alter table contas add column if not exists sem_lembrete boolean not null default false")
        c.execute("""create table if not exists lembretes_enviados(
            conta_id uuid not null references contas(id) on delete cascade, dia date not null,
            enviado_em timestamptz not null default now(), primary key (conta_id, dia))""")
        c.execute("insert into conteudo(chave, valor) values('lembretes', %s) on conflict (chave) do nothing", (Jsonb(PADRAO),))


def config() -> dict:
    linha = consulta("select valor from conteudo where chave = 'lembretes'")
    return {**PADRAO, **(linha[0]["valor"] if linha else {})}


def _hoje():
    return datetime.now(FUSO).date()


def _site() -> str:
    return (os.environ.get("SITE_URL") or "").rstrip("/")


# ---------- link "parar de receber" (assinado, sem login) ----------
def _chave_assinatura() -> bytes:
    base = os.environ.get("LEMBRETE_SEGREDO") or os.environ.get("DATABASE_URL", "")
    return hashlib.sha256(("lembrete|" + base).encode()).digest()


def _assinar(conta_id: str) -> str:
    return hmac.new(_chave_assinatura(), str(conta_id).encode(), hashlib.sha256).hexdigest()[:32]


def link_parar(conta_id) -> str:
    return f"{_site()}/api/lembretes/parar?c={conta_id}&t={_assinar(conta_id)}"


def _pagina(titulo: str, texto: str) -> str:
    return f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{titulo}</title><link rel="icon" href="/favicon.svg"></head>
<body style="margin:0;font-family:system-ui,Arial,sans-serif;background:#cfd8ea;color:#111a36">
<div style="background:#1d3fd6;border-bottom:4px solid #facc15;color:#fff;font-weight:700;padding:14px 20px">Ensino Plus Concursos</div>
<div style="max-width:440px;margin:40px auto;background:#eef1f7;border-radius:18px;padding:26px">
<h1 style="font-size:20px;margin:0 0 8px">{titulo}</h1><p style="font-size:15px;line-height:1.6;margin:0 0 16px">{texto}</p>
<a href="/" style="display:inline-block;background:#facc15;color:#0f1a45;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none">Ir para a sala de estudos</a></div></body></html>"""


@rota.get("/api/lembretes/parar", response_class=HTMLResponse)
def parar(c: str = "", t: str = "", voltar: int = 0):
    if not c or not hmac.compare_digest(_assinar(c), t or ""):
        return HTMLResponse(_pagina("Link inválido", "Este link não funcionou. Entre na sua conta e desligue o lembrete em Meu perfil."), status_code=400)
    try:
        linha = consulta("update contas set sem_lembrete = %s where id = %s::uuid returning id", (not voltar, c))
    except Exception:
        linha = []
    if not linha:
        return HTMLResponse(_pagina("Conta não encontrada", "Não achamos esta conta."), status_code=404)
    if voltar:
        return HTMLResponse(_pagina("Lembrete ligado de novo", "Combinado: você volta a receber o lembrete nos dias em que ainda não tiver estudado."))
    link = html.escape(f"/api/lembretes/parar?c={c}&t={t}&voltar=1")
    return HTMLResponse(_pagina("Pronto, lembrete desligado",
                                f"Você não vai mais receber o lembrete de estudo por e-mail. Mudou de ideia? <a href=\"{link}\" style=\"color:#1d3fd6\">Ligar de novo</a>."))


# ---------- quem recebe e o que vai no e-mail ----------
def candidatos() -> list:
    hoje = _hoje()
    linhas = consulta("""select c.id, c.email, c.nome, c.criado_em, p.dados from contas c
                          join progresso p on p.aluno_id = c.id
                          where c.confirmado_em is not null and not c.sem_lembrete
                            and not exists (select 1 from admins a where a.id = c.id)
                            and not exists (select 1 from lembretes_enviados l where l.conta_id = c.id and l.dia = %s)
                            and p.dados->>'areaId' is not null""", (hoje,))
    saida = []
    for x in linhas:
        dias = [d for d in (x["dados"].get("dias") or []) if isinstance(d, str)]
        if hoje.isoformat() in dias:
            continue   # já estudou hoje
        recente = any(d >= (hoje - timedelta(days=14)).isoformat() for d in dias)
        nova = x["criado_em"] and x["criado_em"].astimezone(FUSO).date() >= hoje - timedelta(days=7)
        if not (recente or nova):
            continue
        u = {"id": str(x["id"]), "email": x["email"], "nome": x["nome"]}
        if not situacao_acesso(u)["liberado"]:
            continue
        saida.append(u)
    return saida


def _conteudo_email(u: dict):
    import mcp   # reaproveita o cálculo do estudo de hoje e da sequência do conector
    d = mcp._ler(u)
    seq = mcp._sequencia(d)
    try:
        tarefas = [t["tarefa"] for t in mcp.f_estudo_de_hoje(u, {}).get("tarefas", [])]
    except Exception:
        tarefas = []
    if seq >= 2:
        assunto = f"Não perca sua sequência de {seq} dias"
        titulo = f"Você está há {seq} dias seguidos estudando"
        texto = "Falta só o estudo de hoje para manter a sequência. Vinte minutos já contam."
    else:
        assunto = "Seu estudo de hoje está esperando"
        titulo = "Que tal estudar um pouco hoje?"
        texto = "Constância vale mais que maratona. Vinte minutos hoje já fazem diferença na prova."
    lista = ""
    if tarefas:
        itens = "".join(f'<li style="margin:0 0 6px">{html.escape(t)}</li>' for t in tarefas[:3])
        lista = f'<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:#0f172a">Seu estudo de hoje:</p><ul style="margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.5;color:#334155">{itens}</ul>'
    return assunto, titulo, texto, lista


def enviar_para(u: dict, forcar: bool = False) -> bool:
    """Envia o lembrete a um aluno. Sem `forcar`, só se ainda não recebeu hoje (marca antes de enviar)."""
    from contas import _enviar_email
    if not forcar and not consulta("""insert into lembretes_enviados(conta_id, dia) values(%s, %s)
                                      on conflict do nothing returning conta_id""", (u["id"], _hoje())):
        return False
    assunto, titulo, texto, lista = _conteudo_email(u)
    aviso = (f'Você recebe este lembrete porque ainda não estudou hoje. '
             f'<a href="{link_parar(u["id"])}" style="color:#1d3fd6">Parar de receber</a>.')
    try:
        nome = ((u.get("nome") or "").split() or [""])[0].capitalize() or None   # "ALMIR" vira "Almir"
        _enviar_email(u["email"], nome, assunto, titulo, texto, "Estudar agora", _site() + "/", aviso=aviso, extra_html=lista)
        return True
    except Exception as e:
        print("[lembrete] falha para", u["id"], e, flush=True)
        if not forcar:   # libera para tentar de novo na próxima rodada
            consulta("delete from lembretes_enviados where conta_id = %s and dia = %s returning conta_id", (u["id"], _hoje()))
        return False


def rodada() -> int:
    """Uma passada: se está ligado e já passou da hora, envia para quem falta. Só um processo por vez."""
    cfg = config()
    agora = datetime.now(FUSO)
    if not cfg.get("ativo") or agora.hour < int(cfg.get("hora", 19)) or agora.hour >= 23:
        return 0
    with pool.connection() as c:
        if not c.execute("select pg_try_advisory_lock(812604)").fetchone()["pg_try_advisory_lock"]:
            return 0
        try:
            ja = consulta("select count(*)::int as n from lembretes_enviados where dia = %s", (_hoje(),))[0]["n"]
            vagas = max(0, int(cfg.get("limite_dia", 250)) - ja)
            enviados = 0
            for u in candidatos()[:vagas]:
                if enviar_para(u):
                    enviados += 1
                    time.sleep(0.3)
            if enviados:
                print(f"[lembrete] {enviados} e-mails enviados", flush=True)
            return enviados
        finally:
            c.execute("select pg_advisory_unlock(812604)")


def _laco():
    time.sleep(60)
    while True:
        try:
            rodada()
        except Exception as e:
            print("[lembrete] erro na rodada:", e, flush=True)
        time.sleep(600)


def iniciar():
    if os.environ.get("BREVO_API_KEY", "").strip() and _site():
        threading.Thread(target=_laco, daemon=True, name="lembretes").start()


# ---------- painel ----------
class Config(BaseModel):
    ativo: bool
    hora: int


@rota.get("/api/admin/lembretes")
def ver_config(request: Request):
    from admin import exigir_admin
    exigir_admin(request)
    cfg = config()
    hoje = _hoje()
    enviados = consulta("select count(*)::int as n from lembretes_enviados where dia = %s", (hoje,))[0]["n"]
    ultimos = consulta("""select dia, count(*)::int as n from lembretes_enviados group by dia order by dia desc limit 7""")
    saiu = consulta("select count(*)::int as n from contas where sem_lembrete")[0]["n"]
    return {**cfg, "enviados_hoje": enviados, "faltam_hoje": len(candidatos()), "ultimos_dias": ultimos,
            "pararam": saiu, "pode_enviar": bool(os.environ.get("BREVO_API_KEY", "").strip() and _site())}


@rota.put("/api/admin/lembretes")
def salvar_config(corpo: Config, request: Request):
    from admin import exigir_admin, registrar
    adm = exigir_admin(request)
    if not 6 <= corpo.hora <= 22:
        raise HTTPException(400, "Escolha uma hora entre 6h e 22h.")
    novo = {**config(), "ativo": corpo.ativo, "hora": corpo.hora}
    consulta("update conteudo set valor = %s, atualizado = now() where chave = 'lembretes' returning chave", (Jsonb(novo),))
    registrar(adm, "lembretes", "config", novo)
    return novo


@rota.post("/api/admin/lembretes/teste")
def enviar_teste(request: Request):
    """Manda um lembrete de exemplo para o próprio administrador (não conta no dia dele)."""
    from admin import exigir_admin
    adm = exigir_admin(request)
    linha = consulta("select id, email, nome from contas where id = %s::uuid", (adm["id"],))
    if not linha:
        raise HTTPException(400, "Sua conta de login não foi encontrada.")
    u = {"id": str(linha[0]["id"]), "email": linha[0]["email"], "nome": linha[0]["nome"]}
    if not enviar_para(u, forcar=True):
        raise HTTPException(502, "Não foi possível enviar agora.")
    return {"ok": True, "para": u["email"]}


# ---------- o próprio aluno liga ou desliga (Meu perfil) ----------
class Meu(BaseModel):
    receber: bool


@rota.get("/api/lembretes/meu")
def meu(request: Request):
    from main import usuario_do_token
    u = usuario_do_token(request)
    linha = consulta("select sem_lembrete from contas where id = %s", (u["id"],))
    return {"receber": not (linha and linha[0]["sem_lembrete"]), "hora": config()["hora"]}


@rota.put("/api/lembretes/meu")
def mudar_meu(corpo: Meu, request: Request):
    from main import usuario_do_token
    u = usuario_do_token(request)
    consulta("update contas set sem_lembrete = %s where id = %s returning id", (not corpo.receber, u["id"]))
    return {"receber": corpo.receber}
