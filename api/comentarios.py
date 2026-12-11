"""Comentários dos alunos nas questões.

Quem tem conta comenta; o comentário aparece na hora, com o primeiro nome e a inicial do sobrenome.
Os alunos podem denunciar, e a administração pode ocultar ou voltar a mostrar.
"""
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from main import consulta, exigir_acesso, pool, usuario_do_token

rota = APIRouter(prefix="/api")

TAMANHO_MAXIMO = 1000
_tabelas_prontas = False


def preparar_tabelas():
    """Cria as tabelas. Pode rodar várias vezes sem efeito colateral."""
    global _tabelas_prontas
    if _tabelas_prontas:
        return
    with pool.connection() as c:
        c.execute("""create table if not exists comentarios(
            id serial primary key,
            questao text not null references questoes(id) on delete cascade,
            aluno_id uuid not null references alunos(id) on delete cascade,
            texto text not null,
            status text not null default 'visivel',
            criado_em timestamptz not null default now())""")
        c.execute("create index if not exists comentarios_questao on comentarios(questao, criado_em desc)")
        c.execute("create index if not exists comentarios_data on comentarios(criado_em desc)")
        c.execute("""create table if not exists comentarios_denuncias(
            comentario integer not null references comentarios(id) on delete cascade,
            aluno_id uuid not null references alunos(id) on delete cascade,
            criado_em timestamptz not null default now(),
            primary key (comentario, aluno_id))""")
    _tabelas_prontas = True


# No máximo 20 comentários por hora para cada aluno.
_envios: dict[str, deque] = defaultdict(deque)


def _limitar(quem: str):
    agora = time.time()
    fila = _envios[quem]
    while fila and agora - fila[0] > 3600:
        fila.popleft()
    if len(fila) >= 20:
        raise HTTPException(429, "Você já comentou bastante nesta hora. Tente mais tarde.")
    fila.append(agora)


def nome_publico(nome: str | None) -> str:
    """'Maria Souza Lima' vira 'Maria L.'. O e-mail nunca aparece."""
    partes = (nome or "").split()
    if not partes or "@" in partes[0]:
        return "Aluno"
    return partes[0] if len(partes) == 1 else f"{partes[0]} {partes[-1][0].upper()}."


def _aluno_opcional(request: Request) -> str | None:
    if not request.headers.get("authorization"):
        return None
    try:
        return usuario_do_token(request)["id"]
    except HTTPException:
        return None


def _listar(qid: str, aluno: str | None) -> dict:
    linhas = consulta("""select c.id, c.texto, c.criado_em, c.aluno_id, a.nome
                         from comentarios c join alunos a on a.id = c.aluno_id
                         where c.questao = %s and c.status = 'visivel' order by c.criado_em desc limit 100""", (qid,))
    return {"comentarios": [{"id": l["id"], "texto": l["texto"], "criado_em": l["criado_em"],
                             "nome": nome_publico(l["nome"]), "meu": str(l["aluno_id"]) == aluno} for l in linhas]}


@rota.get("/questoes/{qid}/comentarios")
def listar(qid: str, request: Request):
    exigir_acesso(request)
    return _listar(qid, _aluno_opcional(request))


class NovoComentario(BaseModel):
    texto: str


@rota.post("/questoes/{qid}/comentarios")
def comentar(qid: str, corpo: NovoComentario, request: Request):
    u = usuario_do_token(request)
    exigir_acesso(request)
    texto = corpo.texto.replace("\x00", "").strip()
    if len(texto) < 3:
        raise HTTPException(400, "Escreva seu comentário")
    if len(texto) > TAMANHO_MAXIMO:
        raise HTTPException(400, f"O comentário pode ter até {TAMANHO_MAXIMO} letras")
    if not consulta("select 1 from questoes where id = %s", (qid,)):
        raise HTTPException(404, "Questão não encontrada")
    if not consulta("select 1 from alunos where id = %s", (u["id"],)):
        raise HTTPException(409, "Atualize a página e tente de novo")
    # Clique duplo ou reenvio: não grava o mesmo texto duas vezes.
    if not consulta("select 1 from comentarios where questao = %s and aluno_id = %s and texto = %s",
                    (qid, u["id"], texto)):
        _limitar(u["id"])
        consulta("insert into comentarios(questao, aluno_id, texto) values(%s,%s,%s) returning id", (qid, u["id"], texto))
    return _listar(qid, u["id"])


@rota.delete("/comentarios/{cid}")
def apagar(cid: int, request: Request):
    u = usuario_do_token(request)
    if not consulta("delete from comentarios where id = %s and aluno_id = %s returning id", (cid, u["id"])):
        raise HTTPException(404, "Comentário não encontrado")
    return {"ok": True}


@rota.post("/comentarios/{cid}/denunciar")
def denunciar(cid: int, request: Request):
    u = usuario_do_token(request)
    if not consulta("select 1 from comentarios where id = %s and status = 'visivel'", (cid,)):
        raise HTTPException(404, "Comentário não encontrado")
    if not consulta("select 1 from alunos where id = %s", (u["id"],)):
        raise HTTPException(409, "Atualize a página e tente de novo")
    consulta("""insert into comentarios_denuncias(comentario, aluno_id) values(%s,%s)
                on conflict do nothing returning comentario""", (cid, u["id"]))
    return {"ok": True}


# ---------- administração ----------
FILTROS = {
    "denunciados": "where c.status = 'visivel' and exists (select 1 from comentarios_denuncias d where d.comentario = c.id)",
    "visiveis": "where c.status = 'visivel'",
    "ocultos": "where c.status = 'oculto'",
}


@rota.get("/admin/comentarios")
def listar_admin(request: Request, status: str = "todos", limite: int = Query(50, ge=1, le=200),
                 pagina: int = Query(0, ge=0)):
    from admin import exigir_admin

    exigir_admin(request)
    filtro = FILTROS.get(status, "")
    linhas = consulta(
        f"""select c.id, c.questao, c.texto, c.status, c.criado_em, a.nome, a.email, q.materia, q.enunciado, q.correta,
                   (select count(*) from comentarios_denuncias d where d.comentario = c.id)::int as denuncias
            from comentarios c join alunos a on a.id = c.aluno_id join questoes q on q.id = c.questao {filtro}
            order by c.criado_em desc limit %s offset %s""", (limite, pagina * limite))
    total = consulta(f"select count(*) n from comentarios c {filtro}")[0]["n"]
    denunciados = consulta(f"select count(*) n from comentarios c {FILTROS['denunciados']}")[0]["n"]
    return {"total": total, "denunciados": denunciados, "comentarios": linhas}


class NovoStatus(BaseModel):
    status: str


@rota.patch("/admin/comentarios/{cid}")
def mudar_status(cid: int, corpo: NovoStatus, request: Request):
    from admin import exigir_admin, registrar

    adm = exigir_admin(request)
    if corpo.status not in ("visivel", "oculto"):
        raise HTTPException(400, "Situação inválida")
    r = consulta("update comentarios set status = %s where id = %s returning questao", (corpo.status, cid))
    if not r:
        raise HTTPException(404, "Comentário não encontrado")
    if corpo.status == "visivel":   # a administração avaliou e manteve: zera as denúncias
        consulta("delete from comentarios_denuncias where comentario = %s returning comentario", (cid,))
    registrar(adm, "comentario_" + corpo.status, r[0]["questao"], {"comentario": cid})
    return {"ok": True}
