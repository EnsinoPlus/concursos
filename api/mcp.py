"""Conector MCP do Ensino Plus Concursos: o aluno estuda conversando com o Claude (ou outra IA compatível).

Como funciona:
- Endereço do conector: <site>/mcp (JSON-RPC 2.0 por HTTP POST, sem estado).
- Login por OAuth 2.1 com PKCE: a IA registra o aplicativo (/oauth/registrar), abre /oauth/autorizar, onde o
  aluno entra com a conta do site e clica em "Permitir", e troca o código por um token em /oauth/token.
- As ferramentas leem e gravam o mesmo progresso da página (tabela progresso), então o que o aluno faz pela IA
  aparece no site e vice-versa. Conteúdo de estudo só para quem tem acesso liberado (plano, teste ou admin).
"""
import base64
import hashlib
import html
import json
import os
import secrets
import time
import urllib.parse
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from psycopg.types.json import Jsonb

from main import consulta, pool, regra_de_acesso, situacao_acesso, token_hash, usuario_do_token

rota = APIRouter()

NOME = "Ensino Plus Concursos"
VERSAO = "1.0.0"
PROTOCOLO = "2025-06-18"
ACESSO_DIAS = 30        # validade do token de acesso
RENOVACAO_DIAS = 180    # validade do token de renovação
CODIGO_MINUTOS = 10
FUSO = timezone(timedelta(hours=-3))   # horário de Brasília (sem horário de verão)


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists mcp_clientes(
            id text primary key, nome text, redirecionamentos jsonb not null, criado_em timestamptz not null default now())""")
        c.execute("""create table if not exists mcp_codigos(
            codigo text primary key, conta_id uuid not null references contas(id) on delete cascade,
            cliente_id text not null, redirecionamento text not null, desafio text not null,
            expira_em timestamptz not null)""")
        c.execute("""create table if not exists mcp_tokens(
            token text primary key, renovacao text unique, conta_id uuid not null references contas(id) on delete cascade,
            cliente_id text not null, criado_em timestamptz not null default now(), expira_em timestamptz not null,
            renovacao_expira_em timestamptz not null, ultimo_uso timestamptz)""")
        c.execute("create index if not exists mcp_tokens_conta on mcp_tokens(conta_id)")
        c.execute("delete from mcp_codigos where expira_em < now()")
        c.execute("delete from mcp_tokens where renovacao_expira_em < now()")


def _base(request: Request) -> str:
    """Endereço público do site (https atrás do proxy do Easypanel)."""
    if os.environ.get("SITE_URL"):
        return os.environ["SITE_URL"].rstrip("/")
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    host = request.headers.get("x-forwarded-host", request.headers.get("host", request.url.netloc)).split(",")[0].strip()
    return f"{proto}://{host}"


# ---------- OAuth: descoberta ----------
@rota.get("/.well-known/oauth-protected-resource")
@rota.get("/.well-known/oauth-protected-resource/mcp")
def recurso_protegido(request: Request):
    b = _base(request)
    return {"resource": b + "/mcp", "authorization_servers": [b], "bearer_methods_supported": ["header"],
            "resource_name": NOME}


@rota.get("/.well-known/oauth-authorization-server")
def servidor_autorizacao(request: Request):
    b = _base(request)
    return {"issuer": b, "authorization_endpoint": b + "/oauth/autorizar", "token_endpoint": b + "/oauth/token",
            "registration_endpoint": b + "/oauth/registrar", "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "code_challenge_methods_supported": ["S256"], "token_endpoint_auth_methods_supported": ["none"],
            "scopes_supported": ["estudos"]}


# ---------- OAuth: registro do aplicativo (RFC 7591) ----------
def _redirecionamento_ok(u: str) -> bool:
    p = urllib.parse.urlsplit(u)
    if p.fragment:
        return False
    if p.scheme == "https" and p.netloc:
        return True
    return p.scheme == "http" and p.hostname in ("localhost", "127.0.0.1")   # ferramentas que rodam no próprio PC


@rota.post("/oauth/registrar")
async def registrar(request: Request):
    try:
        d = await request.json()
    except Exception:
        raise HTTPException(400, "JSON inválido")
    uris = d.get("redirect_uris")
    if not isinstance(uris, list) or not uris or len(uris) > 10 or not all(isinstance(u, str) and len(u) < 500 and _redirecionamento_ok(u) for u in uris):
        return JSONResponse({"error": "invalid_redirect_uri"}, status_code=400)
    cid = "ep_" + secrets.token_urlsafe(18)
    nome = str(d.get("client_name") or "Aplicativo")[:80]
    consulta("insert into mcp_clientes(id, nome, redirecionamentos) values(%s,%s,%s) returning id", (cid, nome, Jsonb(uris)))
    return JSONResponse({"client_id": cid, "client_name": nome, "redirect_uris": uris, "token_endpoint_auth_method": "none",
                         "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                         "client_id_issued_at": int(time.time())}, status_code=201)


def _cliente(cid: str, redirecionamento: str) -> dict:
    linha = consulta("select id, nome, redirecionamentos from mcp_clientes where id = %s", (cid or "",))
    if not linha or redirecionamento not in linha[0]["redirecionamentos"]:
        raise HTTPException(400, "Aplicativo ou endereço de retorno não reconhecido. Remova e adicione o conector de novo.")
    return linha[0]


# ---------- OAuth: tela "Permitir acesso" ----------
@rota.get("/oauth/autorizar", response_class=HTMLResponse)
def autorizar(request: Request, client_id: str = "", redirect_uri: str = "", state: str = "", code_challenge: str = "",
              code_challenge_method: str = "", response_type: str = "code"):
    try:
        cli = _cliente(client_id, redirect_uri)
        if response_type != "code" or code_challenge_method != "S256" or not (43 <= len(code_challenge) <= 128):
            raise HTTPException(400, "Pedido de acesso inválido (PKCE S256 obrigatório).")
    except HTTPException as e:
        return HTMLResponse(_pagina("Não foi possível conectar", f"<p class='t'>{html.escape(e.detail)}</p>"), status_code=400)
    dados = json.dumps({"client_id": client_id, "redirect_uri": redirect_uri, "state": state, "code_challenge": code_challenge})
    app = html.escape(cli["nome"])
    corpo = f"""
<div id="passo-login" hidden>
  <h1>Entre na sua conta</h1>
  <p class="t">Use o e-mail e a senha do {NOME}.</p>
  <form id="f-login">
    <label>E-mail<input id="email" type="email" required autocomplete="email"></label>
    <label>Senha<input id="senha" type="password" required autocomplete="current-password"></label>
    <p id="erro-login" class="erro" hidden></p>
    <button class="b1">Entrar</button>
  </form>
  <p class="t pq">Ainda não tem conta? <a href="/" target="_blank" rel="noopener">Crie no site</a> e volte aqui.</p>
</div>
<div id="passo-permitir" hidden>
  <h1>Permitir acesso?</h1>
  <p class="t"><strong>{app}</strong> quer acessar seus estudos no {NOME} como <strong id="quem"></strong>.</p>
  <ul>
    <li>Ver suas áreas, matérias, questões e flashcards</li>
    <li>Registrar respostas, revisões e tópicos estudados no seu progresso</li>
    <li>Ver e montar seu cronograma</li>
  </ul>
  <p class="t pq">Ele não vê sua senha nem seus dados de pagamento. Você pode desligar o acesso quando quiser.</p>
  <p id="erro-permitir" class="erro" hidden></p>
  <button id="b-permitir" class="b1">Permitir</button>
  <button id="b-negar" class="b2">Cancelar</button>
  <p class="t pq"><a href="#" id="trocar">Entrar com outra conta</a></p>
</div>
<script>
const P = {dados};
const CHAVE = 'concursos-sessao';
let token = null; try {{ token = localStorage.getItem(CHAVE); }} catch (e) {{}}
const $ = id => document.getElementById(id);
function voltar(params) {{
  const u = new URL(P.redirect_uri); Object.entries(params).forEach(([k, v]) => v && u.searchParams.set(k, v));
  if (P.state) u.searchParams.set('state', P.state); location.href = u.toString();
}}
async function mostrar() {{
  if (token) {{
    const r = await fetch('/api/conta/eu', {{ headers: {{ Authorization: 'Bearer ' + token }} }});
    if (r.ok) {{ const d = await r.json(); $('quem').textContent = (d.usuario || d).email || ''; $('passo-login').hidden = true; $('passo-permitir').hidden = false; return; }}
  }}
  $('passo-permitir').hidden = true; $('passo-login').hidden = false;
}}
$('f-login').onsubmit = async ev => {{
  ev.preventDefault(); $('erro-login').hidden = true;
  const r = await fetch('/api/conta/entrar', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, body: JSON.stringify({{ email: $('email').value, senha: $('senha').value }}) }});
  const d = await r.json().catch(() => ({{}}));
  if (!r.ok) {{ $('erro-login').textContent = typeof d.detail === 'string' ? d.detail : 'Não foi possível entrar.'; $('erro-login').hidden = false; return; }}
  token = d.token; try {{ localStorage.setItem(CHAVE, token); }} catch (e) {{}}
  mostrar();
}};
$('b-permitir').onclick = async () => {{
  $('b-permitir').disabled = true;
  const r = await fetch('/oauth/aprovar', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }}, body: JSON.stringify(P) }});
  const d = await r.json().catch(() => ({{}}));
  if (!r.ok) {{ $('erro-permitir').textContent = typeof d.detail === 'string' ? d.detail : 'Não foi possível permitir.'; $('erro-permitir').hidden = false; $('b-permitir').disabled = false; return; }}
  voltar({{ code: d.code }});
}};
$('b-negar').onclick = () => voltar({{ error: 'access_denied' }});
$('trocar').onclick = ev => {{ ev.preventDefault(); token = null; try {{ localStorage.removeItem(CHAVE); }} catch (e) {{}} mostrar(); }};
mostrar();
</script>"""
    return HTMLResponse(_pagina("Conectar ao " + NOME, corpo), headers={"Cache-Control": "no-store"})


def _pagina(titulo: str, corpo: str) -> str:
    return f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(titulo)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
*{{box-sizing:border-box}}body{{margin:0;font-family:system-ui,Arial,sans-serif;background:#f5f7ff;color:#0f172a;min-height:100vh;display:flex;flex-direction:column}}
header{{background:#1d3fd6;border-bottom:4px solid #facc15;padding:14px 20px;display:flex;align-items:center;gap:10px;color:#fff;font-weight:700}}
header img{{width:32px;height:32px}}main{{flex:1;display:flex;align-items:flex-start;justify-content:center;padding:32px 16px}}
.c{{background:#fff;border:1px solid #dbe2ff;border-radius:18px;padding:26px;max-width:420px;width:100%;box-shadow:0 20px 40px -24px rgba(29,63,214,.35)}}
h1{{font-size:22px;margin:0 0 6px}}.t{{font-size:14px;color:#475569;line-height:1.55;margin:0 0 14px}}.pq{{font-size:12px}}
ul{{font-size:14px;line-height:1.6;color:#334155;padding-left:20px;margin:0 0 14px}}
label{{display:block;font-size:12px;font-weight:700;margin:0 0 12px}}input{{display:block;width:100%;margin-top:4px;padding:11px 12px;border:1px solid #cbd5e1;border-radius:12px;font-size:16px}}
button{{width:100%;padding:12px;border-radius:12px;border:0;font-weight:700;font-size:15px;cursor:pointer;margin-top:6px}}
.b1{{background:#facc15;color:#0f1a45}}.b1:hover{{background:#fde047}}.b2{{background:#f1f5f9;color:#334155}}
.erro{{background:#fef2f2;color:#991b1b;padding:10px 12px;border-radius:10px;font-size:13px}}a{{color:#1d3fd6}}
</style></head><body><header><img src="/favicon.svg" alt="">{NOME}</header><main><div class="c">{corpo}</div></main></body></html>"""


@rota.post("/oauth/aprovar")
async def aprovar(request: Request):
    u = usuario_do_token(request)    # sessão do site (o aluno acabou de entrar ou já estava conectado)
    d = await request.json()
    _cliente(d.get("client_id", ""), d.get("redirect_uri", ""))
    desafio = str(d.get("code_challenge") or "")
    if not (43 <= len(desafio) <= 128):
        raise HTTPException(400, "Pedido de acesso inválido.")
    codigo = secrets.token_urlsafe(32)
    consulta("""insert into mcp_codigos(codigo, conta_id, cliente_id, redirecionamento, desafio, expira_em)
                values(%s,%s,%s,%s,%s, now() + %s * interval '1 minute') returning codigo""",
             (token_hash(codigo), u["id"], d["client_id"], d["redirect_uri"], desafio, CODIGO_MINUTOS))
    return {"code": codigo}


# ---------- OAuth: troca do código e renovação ----------
def _erro_token(codigo: str, texto: str, status: int = 400):
    return JSONResponse({"error": codigo, "error_description": texto}, status_code=status, headers={"Cache-Control": "no-store"})


def _emitir(conta_id, cliente_id: str):
    acesso, renovacao = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    consulta("""insert into mcp_tokens(token, renovacao, conta_id, cliente_id, expira_em, renovacao_expira_em)
                values(%s,%s,%s,%s, now() + %s * interval '1 day', now() + %s * interval '1 day') returning token""",
             (token_hash(acesso), token_hash(renovacao), conta_id, cliente_id, ACESSO_DIAS, RENOVACAO_DIAS))
    return JSONResponse({"access_token": acesso, "token_type": "Bearer", "expires_in": ACESSO_DIAS * 86400,
                         "refresh_token": renovacao, "scope": "estudos"}, headers={"Cache-Control": "no-store"})


@rota.post("/oauth/token")
async def token(request: Request):
    tipo = request.headers.get("content-type", "")
    if "application/json" in tipo:
        f = await request.json()
    else:
        f = dict(urllib.parse.parse_qsl((await request.body()).decode()))
    grant = f.get("grant_type")
    if grant == "authorization_code":
        linha = consulta("delete from mcp_codigos where codigo = %s and expira_em > now() returning *", (token_hash(f.get("code", "")),))
        if not linha:
            return _erro_token("invalid_grant", "Código inválido ou vencido.")
        c = linha[0]
        if c["cliente_id"] != f.get("client_id") or c["redirecionamento"] != f.get("redirect_uri"):
            return _erro_token("invalid_grant", "Código de outro aplicativo.")
        verificador = f.get("code_verifier", "")
        calc = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).rstrip(b"=").decode()
        if not verificador or not secrets.compare_digest(calc, c["desafio"]):
            return _erro_token("invalid_grant", "PKCE não confere.")
        return _emitir(c["conta_id"], c["cliente_id"])
    if grant == "refresh_token":
        linha = consulta("""delete from mcp_tokens where renovacao = %s and renovacao_expira_em > now()
                            returning conta_id, cliente_id""", (token_hash(f.get("refresh_token", "")),))
        if not linha or (f.get("client_id") and f["client_id"] != linha[0]["cliente_id"]):
            return _erro_token("invalid_grant", "Renovação inválida. Conecte de novo.")
        return _emitir(linha[0]["conta_id"], linha[0]["cliente_id"])
    return _erro_token("unsupported_grant_type", "Tipo não suportado.")


# ---------- MCP ----------
def _nao_autorizado(request: Request, texto="Conecte sua conta do Ensino Plus Concursos."):
    meta = _base(request) + "/.well-known/oauth-protected-resource"
    return JSONResponse({"error": "invalid_token", "error_description": texto}, status_code=401,
                        headers={"WWW-Authenticate": f'Bearer resource_metadata="{meta}"'})


def _aluno_do_token(request: Request):
    cab = request.headers.get("authorization", "")
    if not cab.lower().startswith("bearer "):
        return None
    linha = consulta("""update mcp_tokens t set ultimo_uso = now() from contas c
                        where t.token = %s and t.expira_em > now() and c.id = t.conta_id
                        returning c.id, c.email, c.nome""", (token_hash(cab[7:].strip()),))
    if not linha:
        return None
    c = linha[0]
    return {"id": str(c["id"]), "email": c["email"], "nome": c["nome"]}


@rota.get("/mcp")
def mcp_get():
    return Response(status_code=405, headers={"Allow": "POST"})


_chamadas: dict = {}


@rota.post("/mcp")
async def mcp(request: Request):
    u = _aluno_do_token(request)
    if not u:
        return _nao_autorizado(request)
    agora = time.time()
    fila = [t for t in _chamadas.get(u["id"], []) if agora - t < 60]
    if len(fila) >= 60:
        return JSONResponse(_rpc_erro(None, -32000, "Muitas chamadas. Aguarde um minuto."), status_code=429)
    fila.append(agora)
    _chamadas[u["id"]] = fila
    try:
        msg = await request.json()
    except Exception:
        return JSONResponse(_rpc_erro(None, -32700, "JSON inválido"), status_code=400)
    if isinstance(msg, list):
        respostas = [r for r in (_tratar(m, u) for m in msg) if r is not None]
        return JSONResponse(respostas) if respostas else Response(status_code=202)
    r = _tratar(msg, u)
    return JSONResponse(r) if r is not None else Response(status_code=202)


def _rpc_erro(mid, codigo, texto):
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": codigo, "message": texto}}


def _tratar(msg: dict, u: dict):
    if not isinstance(msg, dict):
        return _rpc_erro(None, -32600, "Pedido inválido")
    mid, metodo = msg.get("id"), msg.get("method")
    if mid is None:   # notificação (ex.: notifications/initialized): sem resposta
        return None
    if metodo == "initialize":
        return {"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": PROTOCOLO, "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "ensinoplus-concursos", "title": NOME, "version": VERSAO},
            "instructions": INSTRUCOES}}
    if metodo == "ping":
        return {"jsonrpc": "2.0", "id": mid, "result": {}}
    if metodo == "tools/list":
        return {"jsonrpc": "2.0", "id": mid, "result": {"tools": [{k: v for k, v in f.items() if k != "fn"} for f in FERRAMENTAS]}}
    if metodo == "tools/call":
        p = msg.get("params") or {}
        f = next((x for x in FERRAMENTAS if x["name"] == p.get("name")), None)
        if not f:
            return _rpc_erro(mid, -32602, "Ferramenta desconhecida")
        try:
            resultado = f["fn"](u, p.get("arguments") or {})
            texto = resultado if isinstance(resultado, str) else json.dumps(resultado, ensure_ascii=False, default=str, indent=1)
            return {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": texto}], "isError": False}}
        except Aviso as e:
            return {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": str(e)}], "isError": True}}
        except Exception as e:
            print("[mcp] erro em", p.get("name"), repr(e), flush=True)
            return {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": "Erro interno. Tente de novo."}], "isError": True}}
    return _rpc_erro(mid, -32601, "Método não suportado")


class Aviso(Exception):
    """Mensagem para o aluno (acesso encerrado, dado inválido...)."""


INSTRUCOES = (
    "Conector de estudos do Ensino Plus Concursos (foco em concursos trabalhistas: TRT, TST, MPT e Auditoria-Fiscal do Trabalho). "
    "Fluxo sugerido: comece com concursos_meu_painel. Para treinar, use concursos_proxima_questao, mostre o enunciado e as "
    "alternativas ao aluno SEM dar a resposta, espere ele escolher e só então chame concursos_responder_questao. "
    "Nunca revele o gabarito antes de o aluno responder. Para revisar, use concursos_flashcards_para_revisar e mostre só a "
    "frente; depois do aluno tentar lembrar, mostre o verso e registre com concursos_avaliar_flashcard. "
    "Tudo o que for registrado aparece também no site do aluno.")


# ---------- progresso (mesmo formato da página) ----------
def _hoje() -> str:
    return datetime.now(FUSO).date().isoformat()


def _ler(u) -> dict:
    linha = consulta("select dados from progresso where aluno_id = %s", (u["id"],))
    return dict(linha[0]["dados"]) if linha else {}


def _gravar(u, d: dict):
    consulta("insert into alunos(id, email, nome) values(%s,%s,%s) on conflict(id) do nothing returning id", (u["id"], u["email"], u.get("nome")))
    d["_t"] = int(time.time() * 1000)   # mais novo que a cópia do navegador: a página adota esta versão
    consulta("""insert into progresso(aluno_id, dados) values(%s, %s)
                on conflict(aluno_id) do update set dados = excluded.dados, atualizado = now() returning aluno_id""",
             (u["id"], Jsonb(d)))


def _exigir_estudo(u):
    regra = regra_de_acesso()
    if not regra["cobranca_ativa"]:
        return
    s = situacao_acesso(u)
    if s["motivo"] == "bloqueado":
        raise Aviso("Sua conta está bloqueada. Fale com a equipe Ensino Plus.")
    if not s["liberado"]:
        raise Aviso("Seu teste grátis terminou. Para continuar estudando, assine um plano no site do Ensino Plus Concursos.")


def _materias() -> dict:
    return {m["id"]: m for m in consulta("select id, nome, comum, topicos from materias order by comum desc, nome")}


def _area(d: dict):
    if not d.get("areaId"):
        return None
    linha = consulta("select id, nome, materias, so_materias from areas where id = %s", (d["areaId"],))
    return linha[0] if linha else None


def _materias_da_area(a, mats: dict) -> list:
    if a and a.get("so_materias"):   # área só com as próprias matérias (sem as básicas)
        return [m for m in (a["materias"] or []) if m in mats]
    comuns = [m for m, x in mats.items() if x["comum"]]
    return comuns + ([m for m in (a["materias"] or []) if m not in comuns and m in mats] if a else [])


def _precisa_area(d):
    a = _area(d)
    if not a:
        raise Aviso("O aluno ainda não escolheu a área. Use concursos_areas para listar e concursos_escolher_area para escolher.")
    return a


def _estatisticas(d, mats_area) -> dict:
    r = d.get("respostas") or {}
    sem = [qid for qid, x in r.items() if not x.get("materia")]
    mapa = {}
    if sem:
        mapa = {x["id"]: x["materia"] for x in consulta("select id, materia from questoes where id = any(%s)", (sem,))}
    s = {}
    for qid, x in r.items():
        m = x.get("materia") or mapa.get(qid)
        if m in mats_area:
            e = s.setdefault(m, {"acertos": 0, "total": 0})
            e["total"] += 1
            e["acertos"] += 1 if x.get("acertou") else 0
    return s


def _sequencia(d) -> int:
    dias = set(d.get("dias") or [])
    dia = datetime.now(FUSO).date()
    if dia.isoformat() not in dias:
        dia -= timedelta(days=1)
    n = 0
    while dia.isoformat() in dias:
        n += 1
        dia -= timedelta(days=1)
    return n


def _chave_card(c) -> str:
    return c["materia"] + "|" + c["frente"][:80]


def _baralho(d, mats_area):
    cards = consulta("select id, materia, frente, verso from flashcards where materia = any(%s) order by id", (mats_area,))
    criados = [c for c in (d.get("cardsCriados") or []) if c.get("materia") in mats_area]
    return cards + criados


def _pendentes(d, mats_area):
    srs, hoje = d.get("srs") or {}, _hoje()
    return [c for c in _baralho(d, mats_area) if not srs.get(_chave_card(c)) or srs[_chave_card(c)] <= hoje]


# ---------- cronograma (mesma regra de trilha.js) ----------
METAS = {1: (15, 15), 2: (25, 25), 3: (35, 35), 4: (45, 40)}   # horas: (questões, flashcards)
REVISAO_A_CADA = 6
DIAS_NOME = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"]


def _dia_js(iso: str) -> int:
    return (date.fromisoformat(iso).weekday() + 1) % 7   # 0 = domingo, como no navegador


def _rodizio(mats_area, mats):
    peso = {m: 1 if mats[m]["comum"] else 2 for m in mats_area}
    total = sum(peso.values())
    atual = {m: 0 for m in mats_area}
    ordem = []
    for _ in range(total):
        for m in mats_area:
            atual[m] += peso[m]
        escolhida = mats_area[0]
        for m in mats_area:
            if atual[m] > atual[escolhida]:
                escolhida = m
        atual[escolhida] -= total
        ordem.append(escolhida)
    return ordem


def _dias_estudo_antes(c, iso) -> int:
    n, dia, fim = 0, date.fromisoformat(c["inicio"]), date.fromisoformat(iso)
    while dia < fim:
        if (dia.weekday() + 1) % 7 in c["dias"]:
            n += 1
        dia += timedelta(days=1)
    return n


def _plano_do_dia(c, iso, ordem):
    if _dia_js(iso) not in c["dias"] or (c.get("prova") and iso >= c["prova"]):
        return None
    n = _dias_estudo_antes(c, iso)
    if (n + 1) % REVISAO_A_CADA == 0:
        return {"revisao": True}
    if not ordem:
        return None
    return {"materia": ordem[(n - (n + 1) // REVISAO_A_CADA) % len(ordem)]}


def _cronograma(d):
    c = d.get("cronograma")
    return c if c and c.get("areaId") == d.get("areaId") and c.get("dias") else None


# ---------- ferramentas ----------
def f_painel(u, a):
    d = _ler(u)
    s = situacao_acesso(u) if regra_de_acesso()["cobranca_ativa"] else {"liberado": True, "motivo": "livre"}
    area = _area(d)
    saida = {"aluno": u.get("nome") or u["email"], "acesso": {
        "liberado": s["liberado"], "situacao": {"livre": "acesso livre", "admin": "administrador", "plano": "plano ativo",
                                                "teste": "teste grátis", "encerrado": "teste encerrado", "bloqueado": "bloqueado"}.get(s["motivo"], s["motivo"]),
        "teste_ate": s.get("teste_ate")}}
    if not area:
        saida["area"] = None
        saida["proximo_passo"] = "Escolher a área com concursos_areas e concursos_escolher_area."
        return saida
    mats = _materias()
    ma = _materias_da_area(area, mats)
    st = _estatisticas(d, ma)
    total = sum(x["total"] for x in st.values())
    acertos = sum(x["acertos"] for x in st.values())
    saida.update({"area": area["nome"], "questoes_respondidas": total,
                  "acertos_pct": round(acertos / total * 100) if total else None,
                  "dias_seguidos": _sequencia(d), "respondidas_hoje": sum(1 for x in (d.get("respostas") or {}).values() if x.get("data") == _hoje()),
                  "flashcards_para_hoje": len(_pendentes(d, ma))})
    c = _cronograma(d)
    saida["cronograma"] = {"prova": c.get("prova"), "horas_por_dia": c["horas"], "dias": [DIAS_NOME[x] for x in sorted(c["dias"], key=lambda x: (x + 6) % 7)]} if c else None
    return saida


def f_areas(u, a):
    mats = _materias()
    areas = consulta("select id, nome, descricao, materias, so_materias from areas order by nome")
    return {"materias_basicas_de_todas_as_areas": [mats[m]["nome"] for m in mats if mats[m]["comum"]],
            "areas": [{"id": x["id"], "nome": x["nome"], "descricao": x["descricao"],
                       "so_estas_materias": bool(x.get("so_materias")),
                       "materias": [{"id": m, "nome": mats[m]["nome"]} for m in (x["materias"] or []) if m in mats and (x.get("so_materias") or not mats[m]["comum"])]} for x in areas]}


def f_escolher_area(u, a):
    aid = str(a.get("area_id") or "")
    linha = consulta("select id, nome from areas where id = %s", (aid,))
    if not linha:
        raise Aviso("Área não encontrada. Use concursos_areas para ver os códigos.")
    d = _ler(u)
    d["areaId"] = aid
    _gravar(u, d)
    return f"Área escolhida: {linha[0]['nome']}."


def f_proxima_questao(u, a):
    _exigir_estudo(u)
    d = _ler(u)
    area = _precisa_area(d)
    mats = _materias()
    ma = _materias_da_area(area, mats)
    m = a.get("materia")
    if m:
        if m not in mats:
            raise Aviso("Matéria não encontrada. Veja os códigos em concursos_areas ou concursos_desempenho.")
        alvo = [m]
    else:
        alvo = ma
    feitas = list((d.get("respostas") or {}).keys())
    linha = consulta("""select q.id, q.materia, m.nome as materia_nome, q.enunciado, q.alternativas, q.origem,
                               t.titulo as texto_titulo, t.texto as texto_base
                        from questoes q join materias m on m.id = q.materia left join textos_base t on t.codigo = q.texto
                        where q.materia = any(%s) and not (q.id = any(%s)) order by random() limit 1""", (alvo, feitas))
    if not linha:
        return "O aluno já respondeu todas as questões disponíveis " + ("dessa matéria." if m else "da área.")
    q = linha[0]
    restantes = consulta("select count(*)::int as n from questoes where materia = any(%s) and not (id = any(%s))", (alvo, feitas))[0]["n"]
    saida = {"questao_id": q["id"], "materia": q["materia_nome"], "materia_id": q["materia"], "origem": q["origem"],
             "enunciado": q["enunciado"], "alternativas": q["alternativas"], "ainda_nao_respondidas": restantes,
             "lembrete": "Mostre ao aluno e espere a resposta antes de chamar concursos_responder_questao. Não revele o gabarito."}
    if q.get("texto_base"):
        saida["texto_base"] = {"titulo": q["texto_titulo"], "texto": q["texto_base"]}
    return saida


def f_responder(u, a):
    _exigir_estudo(u)
    qid = str(a.get("questao_id") or "")
    letra = str(a.get("resposta") or "").strip().upper()[:1]
    linha = consulta("select id, materia, correta, comentario, alternativas, fonte from questoes where id = %s", (qid,))
    if not linha:
        raise Aviso("Questão não encontrada.")
    q = linha[0]
    if letra not in q["alternativas"]:
        raise Aviso("Alternativa inválida. Use uma das letras: " + ", ".join(sorted(q["alternativas"])) + ".")
    correta = q["correta"].strip()
    acertou = letra == correta
    d = _ler(u)
    d.setdefault("respostas", {})
    ja = qid in d["respostas"]
    if not ja:
        d["respostas"][qid] = {"escolha": letra, "acertou": acertou, "data": _hoje(), "materia": q["materia"]}
        dias = d.setdefault("dias", [])
        if _hoje() not in dias:
            dias.append(_hoje())
        _gravar(u, d)
    saida = {"acertou": acertou, "resposta_do_aluno": letra, "correta": correta,
             "texto_da_correta": q["alternativas"].get(correta)}
    if q["fonte"] != "QAPI" and q["comentario"]:
        saida["comentario"] = q["comentario"]
    else:
        saida["orientacao"] = "Explique ao aluno por que a alternativa correta está certa e onde ele errou, se errou."
    if ja:
        saida["observacao"] = "Esta questão já tinha sido respondida antes; o progresso guarda a primeira resposta."
    com = consulta("select texto from comentarios where questao = %s and status = 'visivel' order by criado_em limit 3", (qid,))
    if com:
        saida["comentarios_de_alunos"] = [c["texto"] for c in com]
    return saida


def f_desempenho(u, a):
    d = _ler(u)
    area = _precisa_area(d)
    mats = _materias()
    ma = _materias_da_area(area, mats)
    st = _estatisticas(d, ma)
    total_q = {x["materia"]: x["n"] for x in consulta("select materia, count(*)::int as n from questoes where materia = any(%s) group by materia", (ma,))}
    marcas = (d.get("edital") or {}).get(area["id"], {})
    linhas = []
    for m in ma:
        s = st.get(m, {"acertos": 0, "total": 0})
        tops = mats[m]["topicos"] or []
        linhas.append({"materia_id": m, "materia": mats[m]["nome"], "basica": mats[m]["comum"], "respondidas": s["total"],
                       "acertos_pct": round(s["acertos"] / s["total"] * 100) if s["total"] else None,
                       "questoes_no_banco": total_q.get(m, 0),
                       "edital": f"{sum(1 for i in range(len(tops)) if marcas.get(f'{m}:{i}'))} de {len(tops)} tópicos"})
    fracas = sorted([x for x in linhas if x["respondidas"] >= 5], key=lambda x: x["acertos_pct"])[:3]
    return {"area": area["nome"], "dias_seguidos": _sequencia(d), "por_materia": linhas,
            "pontos_fracos": [f"{x['materia']} ({x['acertos_pct']}%)" for x in fracas] or "Ainda sem dados: é preciso responder pelo menos 5 questões de uma matéria."}


def f_flashcards(u, a):
    _exigir_estudo(u)
    d = _ler(u)
    area = _precisa_area(d)
    ma = _materias_da_area(area, _materias())
    lim = max(1, min(int(a.get("limite") or 10), 30))
    p = _pendentes(d, ma)
    return {"pendentes_hoje": len(p), "cartoes": [{"chave": _chave_card(c), "materia": c["materia"], "frente": c["frente"], "verso": c["verso"]} for c in p[:lim]],
            "lembrete": "Mostre só a frente; depois de o aluno tentar lembrar, mostre o verso e registre com concursos_avaliar_flashcard."}


def f_avaliar_flashcard(u, a):
    _exigir_estudo(u)
    nivel = a.get("nivel")
    dias = {"errei": 1, "medio": 3, "facil": 7}.get(nivel)
    if not dias:
        raise Aviso("nivel deve ser errei, medio ou facil.")
    chave = str(a.get("chave") or "")
    if "|" not in chave:
        raise Aviso("Chave inválida: use a 'chave' devolvida por concursos_flashcards_para_revisar.")
    d = _ler(u)
    d.setdefault("srs", {})[chave] = (datetime.now(FUSO).date() + timedelta(days=dias)).isoformat()
    _diario(d, lambda x: x.__setitem__("cards", x.get("cards", 0) + 1))
    _gravar(u, d)
    return f"Registrado. Este cartão volta em {dias} {'dia' if dias == 1 else 'dias'}."


def _diario(d, mudar):
    di = d.setdefault("diario", {})
    mudar(di.setdefault(_hoje(), {}))
    for k in sorted(di)[:-60]:
        del di[k]


def f_edital(u, a):
    d = _ler(u)
    area = _precisa_area(d)
    mats = _materias()
    ma = _materias_da_area(area, mats)
    m = a.get("materia")
    alvo = [m] if m else ma
    marcas = (d.get("edital") or {}).get(area["id"], {})
    saida = []
    for x in alvo:
        if x not in mats:
            raise Aviso("Matéria não encontrada.")
        tops = mats[x]["topicos"] or []
        saida.append({"materia_id": x, "materia": mats[x]["nome"],
                      "topicos": [{"indice": i, "topico": t, "estudado": bool(marcas.get(f"{x}:{i}"))} for i, t in enumerate(tops)]})
    return saida


def f_marcar_topico(u, a):
    d = _ler(u)
    area = _precisa_area(d)
    mats = _materias()
    m, i = a.get("materia"), a.get("indice")
    if m not in mats or not isinstance(i, int) or not (0 <= i < len(mats[m]["topicos"] or [])):
        raise Aviso("Matéria ou índice de tópico inválido. Veja em concursos_edital.")
    estudado = a.get("estudado", True) is not False
    d.setdefault("edital", {}).setdefault(area["id"], {})[f"{m}:{i}"] = estudado
    if estudado:
        _diario(d, lambda x: x.__setitem__("topico", f"{m}:{i}"))
    _gravar(u, d)
    return f"Tópico \"{mats[m]['topicos'][i]}\" marcado como {'estudado' if estudado else 'não estudado'}."


def f_estudo_de_hoje(u, a):
    d = _ler(u)
    area = _precisa_area(d)
    mats = _materias()
    ma = _materias_da_area(area, mats)
    c = _cronograma(d)
    hoje = _hoje()
    ordem = _rodizio(ma, mats)
    plano = _plano_do_dia(c, hoje, ordem) if c else "sem"
    metas_q, metas_c = METAS.get(c["horas"] if c else 1, METAS[1])
    dia = (d.get("diario") or {}).get(hoje, {})
    tarefas = []
    pend = len(_pendentes(d, ma))
    meta_cards = min(metas_c, pend + dia.get("cards", 0))
    if meta_cards:
        tarefas.append({"tarefa": f"Revisar {meta_cards} flashcards", "feito": f"{min(dia.get('cards', 0), meta_cards)} de {meta_cards}",
                        "como": "concursos_flashcards_para_revisar + concursos_avaliar_flashcard"})
    if plano is None:
        return {"hoje": DIAS_NOME[_dia_js(hoje)], "situacao": "Dia de descanso no cronograma do aluno.", "tarefas": tarefas}
    st = _estatisticas(d, ma)
    if isinstance(plano, dict) and plano.get("materia"):
        m, motivo = plano["materia"], "matéria do dia no cronograma"
    else:
        comdados = sorted([x for x in ma if st.get(x, {}).get("total", 0) >= 5], key=lambda x: st[x]["acertos"] / st[x]["total"])
        m = comdados[0] if comdados else min(ma, key=lambda x: st.get(x, {}).get("total", 0))
        motivo = "dia de revisão: ponto mais fraco" if isinstance(plano, dict) else ("ponto mais fraco" if comdados else "matéria menos treinada")
    revisao = isinstance(plano, dict) and plano.get("revisao")
    meta = round(metas_q * 0.6) if revisao else metas_q
    feitas = sum(1 for x in (d.get("respostas") or {}).values() if x.get("data") == hoje and x.get("materia") == m)
    tarefas.append({"tarefa": f"{meta} questões de {mats[m]['nome']}", "motivo": motivo, "feito": f"{min(feitas, meta)} de {meta}",
                    "como": f"concursos_proxima_questao com materia='{m}'"})
    if not revisao:
        marcas = (d.get("edital") or {}).get(area["id"], {})
        tops = mats[m]["topicos"] or []
        prox = next((i for i in range(len(tops)) if not marcas.get(f"{m}:{i}")), None)
        if prox is not None:
            tarefas.append({"tarefa": f"Estudar o tópico: {tops[prox]}", "como": f"explique o tópico e marque com concursos_marcar_topico (materia='{m}', indice={prox})"})
    return {"hoje": DIAS_NOME[_dia_js(hoje)], "cronograma": bool(c), "tarefas": tarefas}


def f_montar_cronograma(u, a):
    d = _ler(u)
    _precisa_area(d)
    nomes = {"domingo": 0, "segunda": 1, "terca": 2, "terça": 2, "quarta": 3, "quinta": 4, "sexta": 5, "sabado": 6, "sábado": 6}
    dias = sorted({nomes[x.strip().lower()] for x in (a.get("dias") or []) if isinstance(x, str) and x.strip().lower() in nomes})
    if not dias:
        raise Aviso("Informe os dias da semana (ex.: ['segunda','terça','quarta','quinta','sexta']).")
    horas = int(a.get("horas_por_dia") or 2)
    horas = max(1, min(horas, 4))
    prova = a.get("data_prova") or None
    if prova:
        try:
            if date.fromisoformat(prova).isoformat() < _hoje():
                raise Aviso("A data da prova não pode estar no passado.")
        except ValueError:
            raise Aviso("Data da prova no formato AAAA-MM-DD.")
    antigo = d.get("cronograma") or {}
    mesma = antigo.get("areaId") == d["areaId"] and sorted(antigo.get("dias") or []) == dias
    d["cronograma"] = {"areaId": d["areaId"], "prova": prova, "horas": horas, "dias": dias, "inicio": antigo["inicio"] if mesma else _hoje()}
    _gravar(u, d)
    mats = _materias()
    ma = _materias_da_area(_area(d), mats)
    ordem = _rodizio(ma, mats)
    prox = []
    dia = datetime.now(FUSO).date()
    for _ in range(14):
        p = _plano_do_dia(d["cronograma"], dia.isoformat(), ordem)
        prox.append(f"{dia.strftime('%d/%m')} ({DIAS_NOME[(dia.weekday() + 1) % 7]}): " + ("descanso" if not p else "revisão geral" if p.get("revisao") else mats[p["materia"]]["nome"]))
        dia += timedelta(days=1)
    return {"ok": True, "proximos_14_dias": prox, "por_dia": f"{METAS[horas][0]} questões, até {METAS[horas][1]} flashcards e 1 tópico do edital"}


def _ferramenta(nome, titulo, desc, props=None, obrig=None, fn=None, so_leitura=False):
    return {"name": nome, "title": titulo, "description": desc,
            "inputSchema": {"type": "object", "properties": props or {}, "required": obrig or [], "additionalProperties": False},
            "annotations": {"title": titulo, "readOnlyHint": so_leitura, "destructiveHint": False, "openWorldHint": False}, "fn": fn}


FERRAMENTAS = [
    _ferramenta("concursos_meu_painel", "Meu painel", "Resumo do aluno: acesso, área, questões respondidas, % de acertos, dias seguidos, flashcards do dia e cronograma. Comece por aqui.", fn=f_painel, so_leitura=True),
    _ferramenta("concursos_areas", "Áreas e matérias", "Lista as áreas de concurso disponíveis e as matérias de cada uma.", fn=f_areas, so_leitura=True),
    _ferramenta("concursos_escolher_area", "Escolher área", "Define a área de estudo do aluno (ex.: trabalhista).",
                {"area_id": {"type": "string", "description": "Código da área (veja concursos_areas)."}}, ["area_id"], f_escolher_area),
    _ferramenta("concursos_estudo_de_hoje", "Estudo de hoje", "Tarefas do dia: flashcards, questões da matéria do dia (ou do ponto fraco) e próximo tópico do edital.", fn=f_estudo_de_hoje, so_leitura=True),
    _ferramenta("concursos_proxima_questao", "Próxima questão", "Sorteia uma questão ainda não respondida da área (ou de uma matéria). Não traz o gabarito.",
                {"materia": {"type": "string", "description": "Código da matéria (opcional)."}}, [], f_proxima_questao, True),
    _ferramenta("concursos_responder_questao", "Responder questão", "Registra a resposta do aluno e devolve se acertou e a alternativa correta.",
                {"questao_id": {"type": "string"}, "resposta": {"type": "string", "description": "Letra escolhida pelo aluno (A, B, C, D ou E)."}},
                ["questao_id", "resposta"], f_responder),
    _ferramenta("concursos_desempenho", "Desempenho", "Acertos por matéria, questões disponíveis, cobertura do edital e pontos fracos.", fn=f_desempenho, so_leitura=True),
    _ferramenta("concursos_flashcards_para_revisar", "Flashcards para revisar", "Cartões de revisão vencidos hoje (frente e verso).",
                {"limite": {"type": "integer", "minimum": 1, "maximum": 30}}, [], f_flashcards, True),
    _ferramenta("concursos_avaliar_flashcard", "Avaliar flashcard", "Registra como foi a revisão do cartão: errei (volta amanhã), medio (3 dias) ou facil (7 dias).",
                {"chave": {"type": "string"}, "nivel": {"type": "string", "enum": ["errei", "medio", "facil"]}}, ["chave", "nivel"], f_avaliar_flashcard),
    _ferramenta("concursos_edital", "Edital verticalizado", "Tópicos do edital da área (ou de uma matéria) e quais já foram estudados.",
                {"materia": {"type": "string"}}, [], f_edital, True),
    _ferramenta("concursos_marcar_topico", "Marcar tópico do edital", "Marca (ou desmarca) um tópico do edital como estudado.",
                {"materia": {"type": "string"}, "indice": {"type": "integer"}, "estudado": {"type": "boolean"}}, ["materia", "indice"], f_marcar_topico),
    _ferramenta("concursos_montar_cronograma", "Montar cronograma", "Cria ou altera o cronograma: data da prova (opcional), horas por dia (1 a 4) e dias da semana.",
                {"data_prova": {"type": "string", "description": "AAAA-MM-DD"}, "horas_por_dia": {"type": "integer", "minimum": 1, "maximum": 4},
                 "dias": {"type": "array", "items": {"type": "string"}, "description": "Ex.: ['segunda','quarta','sexta']"}}, ["dias"], f_montar_cronograma),
]
