"""Gabaritos, resultados e convocações dos concursos publicados.

O robô (robo_concursos.py) já lê a página de cada concurso na banca; aqui os documentos dessa página são separados
pelo título (sem IA, sem custo) e mostrados na página do concurso, com o link oficial. Tabela: documentos_concurso.
"""
import re

from main import consulta, pool

# Pedidos de isenção, inscrições e atendimento especial não interessam a quem acompanha o andamento da prova.
_FORA = re.compile(r"isen[çc]|atendimento|banca examinadora|comiss[ãa]o|inscri|"
                   r"solicita[çc]", re.I)
_TIPOS = [
    ("convocacao", re.compile(r"convoca|nomea[çc]|loca(l|is) de (prova|aplica)|cart[ãa]o de (informa|convoca|confirma)", re.I)),
    ("resultado", re.compile(r"resultado|classifica[çc][ãa]o (final|preliminar|definitiva)|homologa[çc][ãa]o (do|final)|\bnotas?\b", re.I)),
    ("gabarito", re.compile(r"gabarito", re.I)),
]


def classificar(titulo: str, url: str) -> str | None:
    """'gabarito', 'resultado', 'convocacao' ou None, pelo título (ou pelo nome do arquivo, se o título não disser nada)."""
    nome = re.sub(r"[_\-%]+", " ", url.split("?")[0].rsplit("/", 1)[-1])
    alvo = titulo if len((titulo or "").strip()) > 8 else f"{titulo} {nome}"
    if _FORA.search(alvo):
        return None
    return next((tipo for tipo, rx in _TIPOS if rx.search(alvo)), None)


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists documentos_concurso(
            id serial primary key,
            concurso_id integer not null references concursos(id) on delete cascade,
            chave text not null,
            tipo text not null,
            titulo text,
            url text not null,
            data date,
            criado_em timestamptz not null default now(),
            unique (concurso_id, chave))""")
        try:
            with c.transaction():
                c.execute("alter table documentos_concurso owner to concursos_app")
        except Exception:
            pass


def acompanhados() -> list[dict]:
    """Concursos publicados até um ano depois da prova (resultado e convocação saem depois dela)."""
    return consulta("""select distinct c.id, c.edital_url, v.fonte, v.chave, v.pagina from concursos c
        join concursos_vistos v on v.concurso_id = c.id
          or (c.edital_url <> '' and split_part(v.edital_url, '?', 1) = split_part(c.edital_url, '?', 1))
        where c.publicado and coalesce(c.prova_data, c.inscricoes_fim, current_date) > current_date - 365""")


def registrar(documentos: dict) -> int:
    """documentos: {(fonte, chave): [(url, título)]}. Guarda os novos e devolve quantos eram."""
    from retificacoes import _data_do_titulo  # import tardio: retificacoes importa módulos que dependem de main
    novos = 0
    for c in acompanhados():
        for url, titulo in documentos.get((c["fonte"], c["chave"])) or []:
            tipo = classificar(titulo, url) if url.startswith("http") else None
            if not tipo:
                continue
            r = consulta("""insert into documentos_concurso(concurso_id, chave, tipo, titulo, url, data) values(%s,%s,%s,%s,%s,%s)
                on conflict (concurso_id, chave) do update set url = excluded.url returning (xmax = 0) as novo""",
                         (c["id"], url.split("?")[0][:600], tipo, (titulo or "").strip()[:300], url[:900], _data_do_titulo(titulo)))
            novos += 1 if r and r[0]["novo"] else 0
    return novos


def por_concurso(ids: list[int]) -> dict:
    """{concurso_id: [{tipo, titulo, url, data}]}, mais recentes primeiro."""
    saida = {i: [] for i in ids}
    if not ids:
        return saida
    try:
        linhas = consulta("""select concurso_id, tipo, titulo, url, data from documentos_concurso
            where concurso_id = any(%s) order by data desc nulls last, id desc""", (ids,))
    except Exception:
        return saida
    for r in linhas:
        saida[r["concurso_id"]].append({"tipo": r["tipo"], "titulo": r["titulo"], "url": r["url"],
                                        "data": r["data"].isoformat() if r["data"] else None})
    return saida
