"""Contas de login próprias do Ensino Plus Concursos (separadas dos outros sistemas Ensino Plus).

- Senha guardada só como hash scrypt (biblioteca padrão do Python), nunca em texto.
- Sessão: código aleatório entregue à página; no banco fica só o hash dele. Vale 30 dias.
- Links de confirmação de e-mail (48 h) e de nova senha (1 h) servem uma vez só; no banco fica só o hash.
- E-mails saem pelo Brevo (BREVO_API_KEY). Sem a chave (no PC), o link aparece no terminal do servidor.

Variáveis de ambiente:
  BREVO_API_KEY      chave da API do Brevo (envio de e-mail)
  EMAIL_REMETENTE    remetente verificado no Brevo (padrão noreply@ensinoplus.com.br)
  SITE_URL           endereço público da página, usado nos links dos e-mails (ex.: https://concursos.ensinoplus.com.br)
"""
import base64
import html as _html
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from main import SESSAO_DIAS, consulta, pool, sessao_do_pedido, token_hash

rota = APIRouter(prefix="/api/conta")
REMETENTE = os.environ.get("EMAIL_REMETENTE", "noreply@ensinoplus.com.br")
NOME_REMETENTE = "Ensino Plus Concursos"
CONFIRMAR_HORAS, NOVA_SENHA_HORAS = 48, 1
EMAIL_OK = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists contas(
            id uuid primary key, email text not null, nome text, senha text not null,
            confirmado_em timestamptz, criado_em timestamptz not null default now(), senha_trocada_em timestamptz)""")
        c.execute("create unique index if not exists contas_email on contas(lower(email))")
        c.execute("""create table if not exists sessoes(
            token text primary key, conta_id uuid not null references contas(id) on delete cascade,
            criada_em timestamptz not null default now(), expira_em timestamptz not null)""")
        c.execute("create index if not exists sessoes_conta on sessoes(conta_id)")
        c.execute("""create table if not exists links_email(
            token text primary key, conta_id uuid not null references contas(id) on delete cascade,
            tipo text not null, expira_em timestamptz not null, usado_em timestamptz)""")
        c.execute("delete from sessoes where expira_em < now()")
        c.execute("delete from links_email where expira_em < now() - interval '7 days'")


# ---------- senha ----------
def gerar_hash(senha: str) -> str:
    sal = secrets.token_bytes(16)
    h = hashlib.scrypt(senha.encode(), salt=sal, n=2 ** 14, r=8, p=1, dklen=32)
    return "scrypt$16384$8$1$" + base64.b64encode(sal).decode() + "$" + base64.b64encode(h).decode()


def confere_senha(senha: str, guardada: str) -> bool:
    try:
        _, n, r, p, sal, h = guardada.split("$")
        calc = hashlib.scrypt(senha.encode(), salt=base64.b64decode(sal), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(calc, base64.b64decode(h))
    except Exception:
        return False


_HASH_FALSO = gerar_hash(secrets.token_hex(8))  # para "e-mail não existe" levar o mesmo tempo


# ---------- limite de tentativas (por e-mail e por IP) ----------
_tentativas: dict[str, deque] = defaultdict(deque)


def _limitar(chave: str, maximo: int, janela: int, msg: str):
    agora = time.time()
    fila = _tentativas[chave]
    while fila and agora - fila[0] > janela:
        fila.popleft()
    if len(fila) >= maximo:
        raise HTTPException(429, msg)
    fila.append(agora)


def _ip(request: Request) -> str:
    return request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()


# ---------- e-mail ----------
def _site(request: Request) -> str:
    return (os.environ.get("SITE_URL") or str(request.base_url)).rstrip("/")


def _origem(link: str) -> str:
    """Endereço base do site (esquema + domínio) tirado do link do e-mail, para achar a imagem da logo."""
    p = urllib.parse.urlsplit(link)
    return f"{p.scheme}://{p.netloc}"


def _enviar_email(para: str, nome: str | None, assunto: str, titulo: str, texto: str, botao: str, link: str,
                  aviso: str = "Se você não pediu isto, ignore este e-mail.", extra_html: str = ""):
    """Monta o e-mail no visual da página (tabelas e estilos em linha, que funcionam no Gmail e no Outlook)
    e envia pelo Brevo. `texto` e `extra_html` já vêm em HTML seguro (escrito pelo próprio sistema)."""
    ola = "Olá" + ((", " + _html.escape(nome.split()[0])) if nome and nome.split() else "") + "!"
    html = f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#eef1f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6;padding:28px 12px">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #dfe3ec;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
    <tr><td style="background:#3730a3;background-image:linear-gradient(135deg,#4338ca,#1e1b4b);padding:22px 28px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:44px;vertical-align:middle"><img src="{_origem(link)}/logo-email.png" width="44" height="44" alt="" style="display:block;border:0"></td>
        <td style="padding-left:12px;color:#ffffff"><div style="font-size:16px;font-weight:bold;line-height:1.2">Ensino Plus Concursos</div>
          <div style="font-size:12px;color:#c7d2fe;line-height:1.4">Sala de estudos para concursos</div></td>
      </tr></table></td></tr>
    <tr><td style="padding:30px 28px 8px">
      <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a">{titulo}</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6">{ola}</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155">{texto}</p>
      {extra_html}
    </td></tr>
    <tr><td align="center" style="padding:14px 28px 26px">
      <a href="{link}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:14px 28px;border-radius:12px;text-decoration:none;font-weight:bold;font-size:15px">{botao}</a>
    </td></tr>
    <tr><td style="padding:0 28px 26px">
      <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b">Se o botão não abrir, copie este endereço no navegador:<br>
        <a href="{link}" style="color:#4f46e5;word-break:break-all">{link}</a></p>
    </td></tr>
    <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px">
      <p style="margin:0 0 4px;font-size:12px;line-height:1.5;color:#475569">{aviso}</p>
      <p style="margin:0;font-size:11px;color:#94a3b8">E-mail automático do Ensino Plus Concursos. Não é preciso responder.</p>
    </td></tr>
  </table>
</td></tr></table></body></html>"""
    chave = os.environ.get("BREVO_API_KEY", "").strip()
    if not chave:
        print(f"[conta] (sem BREVO_API_KEY) e-mail para {para}: {assunto} -> {link}", flush=True)
        return
    corpo = {"sender": {"name": NOME_REMETENTE, "email": REMETENTE}, "to": [{"email": para, "name": nome or para}],
             "subject": assunto, "htmlContent": html}
    req = urllib.request.Request("https://api.brevo.com/v3/smtp/email", data=json.dumps(corpo).encode(), method="POST",
                                 headers={"api-key": chave, "Content-Type": "application/json", "accept": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=15).read()
    except (urllib.error.URLError, TimeoutError) as e:
        print("[conta] falha ao enviar e-mail:", e, flush=True)
        raise HTTPException(502, "Não foi possível enviar o e-mail agora. Tente de novo em instantes.")


def _criar_link(conta_id, tipo: str, horas: int) -> str:
    bruto = secrets.token_urlsafe(32)
    consulta("update links_email set usado_em = now() where conta_id = %s and tipo = %s and usado_em is null returning token",
             (conta_id, tipo))  # só o link mais novo vale
    consulta("insert into links_email(token, conta_id, tipo, expira_em) values(%s,%s,%s, now() + %s * interval '1 hour') returning token",
             (token_hash(bruto), conta_id, tipo, horas))
    return bruto


def _usar_link(bruto: str, tipo: str) -> dict:
    linha = consulta("""update links_email set usado_em = now()
                        where token = %s and tipo = %s and usado_em is null and expira_em > now()
                        returning conta_id""", (token_hash(bruto or ""), tipo))
    if not linha:
        raise HTTPException(400, "Este link venceu ou já foi usado. Peça um novo.")
    return consulta("select * from contas where id = %s", (linha[0]["conta_id"],))[0]


def _email_confirmacao(request: Request, conta: dict):
    link = _site(request) + "/?confirmar=" + _criar_link(conta["id"], "confirmar", CONFIRMAR_HORAS)
    _enviar_email(conta["email"], conta.get("nome"), "Confirme seu e-mail — Ensino Plus Concursos", "Confirme seu e-mail",
                  "Falta só um passo para começar a estudar: confirme seu e-mail no botão abaixo. O link vale por 48 horas.",
                  "Confirmar e-mail", link)


# ---------- sessão ----------
def _abrir_sessao(conta: dict) -> dict:
    bruto = secrets.token_urlsafe(32)
    consulta("insert into sessoes(token, conta_id, expira_em) values(%s,%s, now() + %s * interval '1 day') returning token",
             (token_hash(bruto), conta["id"], SESSAO_DIAS))
    return {"token": bruto, "usuario": {"id": str(conta["id"]), "email": conta["email"], "nome": conta.get("nome")}}


def _normalizar(email: str) -> str:
    e = (email or "").strip().lower()
    if not EMAIL_OK.match(e) or len(e) > 200:
        raise HTTPException(400, "Informe um e-mail válido.")
    return e


def _senha_ok(senha: str):
    if len(senha or "") < 6:
        raise HTTPException(400, "A senha precisa ter pelo menos 6 caracteres.")
    if len(senha) > 200:
        raise HTTPException(400, "Senha longa demais.")


# ---------- rotas ----------
class Criar(BaseModel):
    nome: str = Field(min_length=2, max_length=120)
    email: str
    senha: str


@rota.post("/criar")
def criar(c: Criar, request: Request):
    _limitar("criar:" + _ip(request), 5, 3600, "Muitos cadastros deste aparelho. Tente mais tarde.")
    email = _normalizar(c.email)
    _senha_ok(c.senha)
    nome = c.nome.strip()
    existe = consulta("select * from contas where lower(email) = %s", (email,))
    if existe and existe[0]["confirmado_em"]:
        raise HTTPException(409, 'Este e-mail já tem conta. Use "Entrar" ou "Esqueci a senha".')
    if existe:  # cadastro não confirmado: atualiza a senha e reenvia o link
        conta = consulta("update contas set nome = %s, senha = %s where id = %s returning *", (nome, gerar_hash(c.senha), existe[0]["id"]))[0]
    else:
        # Quem já era aluno (login antigo) mantém o mesmo id: progresso, plano e acesso de administrador continuam.
        antigo = consulta("select id from alunos where lower(email) = %s", (email,))
        cid = antigo[0]["id"] if antigo else uuid.uuid4()
        conta = consulta("insert into contas(id, email, nome, senha) values(%s,%s,%s,%s) returning *", (cid, email, nome, gerar_hash(c.senha)))[0]
    _email_confirmacao(request, conta)
    return {"ok": True, "mensagem": "Conta criada. Enviamos um link de confirmação para o seu e-mail."}


class Token(BaseModel):
    token: str = Field(min_length=10, max_length=200)


@rota.post("/confirmar")
def confirmar(t: Token):
    conta = _usar_link(t.token, "confirmar")
    conta = consulta("update contas set confirmado_em = coalesce(confirmado_em, now()) where id = %s returning *", (conta["id"],))[0]
    return _abrir_sessao(conta)


class Entrar(BaseModel):
    email: str
    senha: str


@rota.post("/entrar")
def entrar(e: Entrar, request: Request):
    email = (e.email or "").strip().lower()
    _limitar("entrar-ip:" + _ip(request), 20, 900, "Muitas tentativas. Aguarde alguns minutos.")
    _limitar("entrar:" + email, 8, 900, "Muitas tentativas para este e-mail. Aguarde 15 minutos.")
    linha = consulta("select * from contas where lower(email) = %s", (email,))
    if not linha:
        confere_senha(e.senha, _HASH_FALSO)
        raise HTTPException(401, "E-mail ou senha incorretos.")
    conta = linha[0]
    if not confere_senha(e.senha, conta["senha"]):
        raise HTTPException(401, "E-mail ou senha incorretos.")
    if not conta["confirmado_em"]:
        raise HTTPException(403, "Confirme seu e-mail antes de entrar. Use \"Reenviar confirmação\" se não recebeu.")
    _tentativas.pop("entrar:" + email, None)
    return _abrir_sessao(conta)


class SoEmail(BaseModel):
    email: str


@rota.post("/reenviar-confirmacao")
def reenviar(s: SoEmail, request: Request):
    email = _normalizar(s.email)
    _limitar("reenviar:" + email, 3, 3600, "Já enviamos alguns links. Confira sua caixa de entrada e o spam.")
    linha = consulta("select * from contas where lower(email) = %s and confirmado_em is null", (email,))
    if linha:
        _email_confirmacao(request, linha[0])
    return {"ok": True}  # mesma resposta exista ou não a conta


@rota.post("/recuperar")
def recuperar(s: SoEmail, request: Request):
    email = _normalizar(s.email)
    _limitar("recuperar-ip:" + _ip(request), 10, 3600, "Muitos pedidos. Tente mais tarde.")
    _limitar("recuperar:" + email, 3, 3600, "Já enviamos alguns links. Confira sua caixa de entrada e o spam.")
    linha = consulta("select * from contas where lower(email) = %s", (email,))
    if linha:
        conta = linha[0]
        link = _site(request) + "/?nova_senha=" + _criar_link(conta["id"], "senha", NOVA_SENHA_HORAS)
        _enviar_email(conta["email"], conta.get("nome"), "Criar nova senha — Ensino Plus Concursos", "Criar nova senha",
                      "Recebemos um pedido para criar uma nova senha. O link vale por 1 hora.", "Criar nova senha", link)
    return {"ok": True}  # mesma resposta exista ou não a conta


class NovaSenha(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    senha: str


@rota.post("/nova-senha")
def nova_senha(n: NovaSenha):
    _senha_ok(n.senha)
    conta = _usar_link(n.token, "senha")
    conta = consulta("""update contas set senha = %s, senha_trocada_em = now(), confirmado_em = coalesce(confirmado_em, now())
                        where id = %s returning *""", (gerar_hash(n.senha), conta["id"]))[0]
    consulta("delete from sessoes where conta_id = %s returning token", (conta["id"],))  # derruba sessões antigas
    return _abrir_sessao(conta)


class TrocarSenha(BaseModel):
    atual: str
    nova: str


@rota.post("/trocar-senha")
def trocar_senha(t: TrocarSenha, request: Request):
    s = sessao_do_pedido(request)
    _senha_ok(t.nova)
    _limitar("trocar:" + str(s["conta_id"]), 8, 900, "Muitas tentativas. Aguarde alguns minutos.")
    conta = consulta("select * from contas where id = %s", (s["conta_id"],))[0]
    if not confere_senha(t.atual, conta["senha"]):
        raise HTTPException(400, "A senha atual está incorreta.")
    if confere_senha(t.nova, conta["senha"]):
        raise HTTPException(400, "A nova senha precisa ser diferente da atual.")
    consulta("update contas set senha = %s, senha_trocada_em = now() where id = %s returning id", (gerar_hash(t.nova), conta["id"]))
    consulta("delete from sessoes where conta_id = %s and token <> %s returning token", (conta["id"], s["token"]))
    return {"ok": True}


@rota.get("/eu")
def eu(request: Request):
    s = sessao_do_pedido(request)
    c = consulta("select id, email, nome from contas where id = %s", (s["conta_id"],))[0]
    return {"id": str(c["id"]), "email": c["email"], "nome": c["nome"]}


@rota.post("/sair")
def sair(request: Request):
    cab = request.headers.get("authorization", "")
    if cab.lower().startswith("bearer "):
        consulta("delete from sessoes where token = %s returning token", (token_hash(cab[7:].strip()),))
    return {"ok": True}
