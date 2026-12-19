"""Busca nas questões (a caixa de busca do topo da página).

Matérias, tópicos do edital, flashcards e atalhos são buscados na própria página, porque já estão carregados lá.
Aqui fica só o texto das questões, que são muitas e chegam aos poucos à página. Ignora acentos e maiúsculas, e todas as
palavras digitadas precisam aparecer (no enunciado, nas alternativas ou no texto-base).
Devolve as questões no mesmo formato de /api/questoes: sem gabarito e sem comentário.
"""
import re
import threading
import time
import unicodedata

from fastapi import APIRouter, Query, Request

from main import consulta, exigir_acesso

rota = APIRouter()

# Índice em memória: id da questão -> (matéria, texto sem acento). Refeito a cada 10 minutos (questões novas
# aparecem nesse prazo). Assim cada busca não varre o banco: só traz as questões que já se sabe que batem.
_indice = {"quando": 0.0, "linhas": []}
_trava = threading.Lock()
VALIDADE = 600


def _sem_acento(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


def _palavras(q: str) -> list:
    return [p for p in re.findall(r"[a-z0-9]+", _sem_acento(q)) if len(p) >= 2][:6]


def _carregar_indice() -> list:
    with _trava:
        if time.time() - _indice["quando"] < VALIDADE and _indice["linhas"]:
            return _indice["linhas"]
        textos = {t["codigo"]: _sem_acento(f"{t['titulo'] or ''} {t['texto'] or ''}")
                  for t in consulta("select codigo, titulo, texto from textos_base")}
        linhas = []
        for q in consulta("select id, materia, enunciado, alternativas::text as alt, fonte, texto from questoes"):
            enunciado = _sem_acento(q["enunciado"])
            resto = _sem_acento(f"{q['alt']} {q['fonte'] or ''}") + " " + textos.get(q["texto"], "")
            linhas.append((q["id"], q["materia"], enunciado, resto))
        _indice.update(quando=time.time(), linhas=linhas)
        return linhas


def _materias_da_area(area: str) -> set:
    linha = consulta("""select coalesce((select materias from areas where id = %s), '{}'::text[]) ||
                               case when coalesce((select so_materias from areas where id = %s), false) then '{}'::text[]
                                    else coalesce((select array_agg(id) from materias where comum), '{}'::text[]) end as m""", (area, area))
    return set(linha[0]["m"] or [])


@rota.get("/api/busca")
def buscar(request: Request, q: str = Query("", max_length=120), area: str | None = None,
           limite: int = Query(20, ge=1, le=40)):
    exigir_acesso(request)
    palavras = _palavras(q)
    if not palavras:
        return {"total": 0, "questoes": []}
    mats = _materias_da_area(area) if area else None
    achadas = []
    for qid, materia, enunciado, resto in _carregar_indice():
        if mats is not None and materia not in mats:
            continue
        if all(p in enunciado or p in resto for p in palavras):
            # primeiro as que têm as palavras no próprio enunciado
            achadas.append((0 if all(p in enunciado for p in palavras) else 1, qid))
    achadas.sort()
    ids = [qid for _, qid in achadas[:limite]]
    if not ids:
        return {"total": 0, "questoes": []}
    linhas = consulta(
        """select q.id, q.materia, m.nome as materia_nome, q.enunciado, q.alternativas, q.fonte, q.origem, q.topico,
                  t.titulo as texto_titulo, t.texto as texto_base, t.fonte as texto_fonte,
                  exists(select 1 from reportes r where r.questao = q.id and r.status = 'aberto') as em_analise
           from questoes q join materias m on m.id = q.materia left join textos_base t on t.codigo = q.texto
           where q.id = any(%s)""", (ids,))
    ordem = {qid: i for i, qid in enumerate(ids)}
    linhas.sort(key=lambda x: ordem[x["id"]])
    return {"total": len(achadas), "questoes": linhas}
