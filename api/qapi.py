"""Importação de questões da QAPI (https://qapi.otunac.com) para o banco `concursos`.

Os termos da QAPI permitem importar para banco próprio, com a atribuição
"Questões fornecidas por QAPI" visível ao aluno (a página mostra isso em cada questão importada).
Cada requisição à QAPI custa 1 cota (R$ 0,01) e devolve no máximo 10 questões.

Configuração: variável de ambiente QAPI_KEY (chave da conta QAPI). Nunca coloque a chave no código.
"""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from admin import _slug, exigir_admin, registrar
from main import consulta, pool

rota = APIRouter(prefix="/api/admin/qapi")
BASE = "https://qapi.otunac.com/api"
FONTE = "QAPI"

# Matérias trabalhistas sugeridas na tela de importação (nome exato na QAPI).
SUGESTOES = ["Direito do Trabalho", "Direito Processual do Trabalho", "Direito Previdenciário",
             "Segurança e Saúde no Trabalho", "Legislação Trabalhista"]

_tabelas_prontas = False


def preparar_tabelas():
    """Cria o que a importação precisa. Pode rodar várias vezes sem efeito colateral."""
    global _tabelas_prontas
    if _tabelas_prontas:
        return
    with pool.connection() as c:
        c.execute("alter table questoes add column if not exists texto text")
        c.execute("alter table questoes add column if not exists origem jsonb")
        c.execute("""create table if not exists textos_base(
            codigo text primary key, titulo text, texto text not null, fonte text,
            criado_em timestamptz not null default now())""")
        c.execute("""create table if not exists qapi_importacoes(
            chave text primary key, proxima_pagina integer not null default 1, paginas integer,
            total integer, atualizado_em timestamptz not null default now())""")
    _tabelas_prontas = True


def _chave() -> str:
    k = os.environ.get("QAPI_KEY", "").strip()
    if not k:
        raise HTTPException(503, "A chave da QAPI não está configurada no servidor (variável QAPI_KEY).")
    return k


def _get(caminho: str, **params) -> dict:
    q = urllib.parse.urlencode({k: v for k, v in params.items() if v not in (None, "")})
    req = urllib.request.Request(f"{BASE}/{caminho}?{q}", headers={"Q-Api-Key": _chave(), "User-Agent": "ensinoplus-concursos"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        msg = {401: "Chave da QAPI inválida.", 402: "Sem cotas na QAPI. Faça uma recarga no painel da QAPI.",
               403: "Chave da QAPI suspensa.", 404: "Não encontrado na QAPI."}.get(e.code, f"Erro da QAPI ({e.code}).")
        raise HTTPException(502 if e.code >= 500 else 400, msg)
    except (urllib.error.URLError, TimeoutError):
        raise HTTPException(502, "Não foi possível falar com a QAPI agora. Tente de novo em instantes.")


_DEPENDE_DE_IMAGEM = re.compile(
    r"\b(observe|analise|considere|veja|leia|a partir d[aeo]s?)\b[^.?]{0,50}\b(figura|imagem|ilustra\w+|gr[áa]fico|charge|tirinha|cartum|infogr\w+)\b"
    r"|\b(figura|imagem|gr[áa]fico|charge|tirinha|cartum|ilustra\w+|infogr\w+)s?\s+(abaixo|acima|a seguir|seguinte|anterior)\b"
    r"|\b(na|da|pela|pelo|nesta|nessa) (figura|imagem|charge|tirinha|ilustra\w+|gr[áa]fico)\b", re.I)


_OBJ = r"(figura|imagem|imagens|ilustra\w+|gr[áa]fico|charge|tirinha|cartum|quadrinho|infogr\w+|mapa|diagrama|circuito|esquema|fluxograma|organograma|planilha|desenho|[íi]cone|bot[ãa]o)s?"
_CITA_FIGURA = re.compile(
    # "observe a figura", "analise o diagrama abaixo", "considere o circuito"
    r"\b(observe|analise|considere|veja|examine)\b( atentamente)? (o |a |os |as )?(seguintes? )?" + _OBJ + r"\b(?![^.:?]{0,25}\b(de|da|do) [A-Z]?\w+ (é|são)\b)[^.?:]{0,40}\b(abaixo|acima|a seguir|seguintes?|precedentes?|apresentad\w+|mostrad\w+)\b"
    r"|\b" + _OBJ + r" (abaixo|acima|a seguir|precedentes?|apresentad[oa]s?|mostrad[oa]s?|ao lado)\b"
    r"|\b(seguinte|referid[oa]) (figura|imagem|diagrama|circuito|esquema|planilha|mapa|gr[áa]fico)\b"
    r"|\b(na|da|pela|pelo|nesta|nessa|desta|dessa) (figura|imagem|charge|tirinha|ilustra\w+)\b"
    r"|\b(a|as) figuras? (\d+ )?(ilustra|apresenta|mostra|representa|indica|exibe)m?\b"
    r"|\b(com base n[oa]|analisando [oa]) (circuito|diagrama)\b"
    r"|\bno circuito (abaixo|a seguir)|\bcircuito (apresentado|a seguir|abaixo)"
    r"|\bver figura\b|\bfigura (\d+|[IVX]+)\b"
    r"|\bcircuito( \w+){0,2} (apresentado|precedente|mostrado)|\bsequ[êe]ncia de figuras|\bfigura em forma de"
    r"|\b(primeiro|segundo|[úu]ltimo) quadrinho|\bobserve o mapa|\ba tirinha\b", re.I)
# "tabela a seguir": com os dados escritos o enunciado é longo; curto, a tabela não veio.
_TABELA_CITADA = re.compile(r"\btabelas? (a seguir|abaixo|acima|precedentes?)|\b(seguinte|referida) tabela", re.I)
_ALTERNATIVA_EM_FIGURA = re.compile(r"^\W*(figura|imagem|gr[áa]fico|diagrama|curva)\b[^.]{0,20}$|\[(figura|imagem|curva|diagrama)|\((ver )?(figura|imagem)|figura da alternativa|ver imagem", re.I)
_TABELA_NO_TEXTO = re.compile(r"(\|[^|\n]*){4,}")

_APOIO_TRANSCRITO = re.compile(r"\[(tirinha|tira |transcri)|quadr(inho|o) ?1\b", re.I)
# "[Planilha: A1=99, B1=98 ...]": a figura veio descrita por escrito.
_TRANSCRICAO = re.compile(r"\[[^\]]{70,}\]")

def depende_de_imagem(enunciado, alternativas, apoio=""):
    if any(_ALTERNATIVA_EM_FIGURA.search(str(a)) for a in alternativas):
        return True
    if _APOIO_TRANSCRITO.search(apoio):   # a tirinha/figura veio descrita no texto de apoio
        return False
    if _TABELA_NO_TEXTO.search(enunciado) or _TRANSCRICAO.search(enunciado):   # veio escrita junto
        return False
    if _TABELA_CITADA.search(enunciado) and len(enunciado) < 220:
        return True
    return bool(_CITA_FIGURA.search(enunciado))


def converter(q: dict) -> dict | None:
    """Transforma uma questão da QAPI no formato do banco. Devolve None se estiver incompleta."""
    enun = (q.get("enunciado") or "").strip()
    gab = (q.get("gabarito") or "").strip().upper()
    if not enun or not q.get("qCode"):
        return None
    if q.get("tipo") == "certo_errado" or gab in ("CERTO", "ERRADO"):
        alts, correta = {"C": "Certo", "E": "Errado"}, gab[:1]
    else:
        alts = {l: str(q.get("opcao" + l)).strip() for l in "ABCDE" if str(q.get("opcao" + l) or "").strip()}
        correta = gab[:1]
    if len(alts) < 2 or correta not in alts:
        return None
    if _DEPENDE_DE_IMAGEM.search(enun):
        return None   # a QAPI não envia a imagem: a questão ficaria sem sentido
    if depende_de_imagem(enun, alts.values(), q.get("texto") or ""):
        return None
    origem = {
        "qcode": q["qCode"],
        "banca": q.get("siglaBanca") or q.get("banca"),
        "orgao": q.get("siglaOrgao") or q.get("orgao"),
        "cargo": q.get("cargo"),
        "ano": str(q.get("ano") or "") or None,
        "assunto": q.get("assunto"),
        "prova": str(q.get("prova") or "") or None,
    }
    return {"id": "qapi-" + q["qCode"], "enunciado": enun, "alternativas": alts, "correta": correta,
            "comentario": (q.get("comentario") or "").strip(), "texto": (q.get("texto") or "").strip() or None,
            "origem": {k: v for k, v in origem.items() if v}}


class Pedido(BaseModel):
    materia_qapi: str = Field("", max_length=120)   # vazio + órgão: importa a prova inteira, cada questão na sua matéria
    orgao: str = ""            # nome completo do órgão na QAPI (ex.: "Tribunal Regional do Trabalho da 24ª Região")
    cargo: str = ""
    materia: str = ""          # id da matéria no nosso banco; vazio = cria uma com o nome da QAPI
    banca: str = ""
    ano: str = ""
    paginas: int = Field(5, ge=1, le=60)  # cada página = 1 cota = até 10 questões


@rota.get("/sugestoes")
def sugestoes(request: Request):
    exigir_admin(request)
    return {"materias": SUGESTOES, "configurada": bool(os.environ.get("QAPI_KEY", "").strip())}


@rota.post("/importar")
def importar(p: Pedido, request: Request):
    adm = exigir_admin(request)
    preparar_tabelas()
    nome = p.materia_qapi.strip()
    if len(nome) < 2 and not (p.orgao.strip() or p.banca.strip()):
        raise HTTPException(400, "Informe a matéria, o órgão ou a banca.")
    filtros = {"materia": nome, "banca": p.banca.strip(), "ano": p.ano.strip(), "orgao": p.orgao.strip(), "cargo": p.cargo.strip()}
    filtros = {k: v for k, v in filtros.items() if v}
    chave = json.dumps(filtros, ensure_ascii=False, sort_keys=True)

    # Matéria de destino (cria se não existir).
    def _destino(nome_materia: str) -> str:
        achada = consulta("select id from materias where lower(nome) = lower(%s)", (nome_materia,))
        if achada:
            return achada[0]["id"]
        novo = _slug(nome_materia, "materias")
        consulta("insert into materias(id, nome, comum, topicos) values(%s,%s,false,%s) returning id", (novo, nome_materia, Jsonb([])))
        registrar(adm, "criar_materia", novo, {"origem": "importação QAPI"})
        return novo

    mid = p.materia.strip()
    por_questao = False
    if mid:
        if not consulta("select 1 from materias where id = %s", (mid,)):
            raise HTTPException(400, "Matéria de destino não encontrada")
    elif nome:
        mid = _destino(nome)
    else:
        por_questao = True      # prova/órgão inteiro: cada questão vai para a matéria que a QAPI informa
    cache_materias: dict[str, str] = {}

    cursor = consulta("select proxima_pagina from qapi_importacoes where chave = %s", (chave,))
    pagina = cursor[0]["proxima_pagina"] if cursor else 1
    existentes = {r["id"] for r in consulta("select id from questoes where id like %s", ("qapi-%",))}
    if consulta("select to_regclass('questoes_ocultas') is not null as tem")[0]["tem"]:   # tiradas do ar não voltam
        existentes |= {r["id"] for r in consulta("select id from questoes_ocultas")}
    textos_salvos = {r["codigo"] for r in consulta("select codigo from textos_base")}
    gravadas = repetidas = ignoradas = cotas = 0
    total = paginas_total = None

    for _ in range(p.paginas):
        d = _get("questoes", page=pagina, size=10, **filtros)
        cotas += 1
        total, paginas_total = d.get("total", 0), d.get("pages", 0)
        lista = d.get("questoes") or []
        if not lista:
            break
        novas = []
        for bruto in lista:
            q = converter(bruto)
            if not q:
                ignoradas += 1
                continue
            if q["id"] in existentes:
                repetidas += 1
                continue
            if q["texto"] and q["texto"] not in textos_salvos:
                try:
                    t = _get("textos/" + urllib.parse.quote(q["texto"]))
                    cotas += 1
                    consulta("""insert into textos_base(codigo, titulo, texto, fonte) values(%s,%s,%s,%s)
                                on conflict (codigo) do nothing returning codigo""",
                             (q["texto"], t.get("titulo"), t.get("texto") or "", t.get("fonte")))
                    textos_salvos.add(q["texto"])
                except HTTPException:
                    ignoradas += 1  # sem o texto base a questão não faz sentido
                    continue
            destino = mid
            if por_questao:
                nm = (bruto.get("materia") or "").strip() or "Outras matérias"
                if nm not in cache_materias:
                    cache_materias[nm] = _destino(nm)
                destino = cache_materias[nm]
            novas.append((q["id"], destino, q["enunciado"], Jsonb(q["alternativas"]), q["correta"], q["comentario"],
                          FONTE, False, q["texto"], Jsonb(q["origem"])))
            existentes.add(q["id"])
        if novas:
            with pool.connection() as c:
                c.cursor().executemany(
                    """insert into questoes(id, materia, enunciado, alternativas, correta, comentario, fonte, revisada, texto, origem)
                       values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (id) do nothing""", novas)
            gravadas += len(novas)
        pagina += 1
        if paginas_total and pagina > paginas_total:
            break

    consulta("""insert into qapi_importacoes(chave, proxima_pagina, paginas, total, atualizado_em)
                values(%s,%s,%s,%s,now())
                on conflict (chave) do update set proxima_pagina = excluded.proxima_pagina, paginas = excluded.paginas,
                    total = excluded.total, atualizado_em = now() returning chave""",
             (chave, pagina, paginas_total, total))
    registrar(adm, "importar_qapi", nome or p.orgao or p.banca, {"filtros": filtros, "materia": mid or "varias", "gravadas": gravadas,
                                           "repetidas": repetidas, "ignoradas": ignoradas, "cotas": cotas})
    restantes = max(0, (paginas_total or 0) - pagina + 1)
    return {"materia": mid or "varias", "gravadas": gravadas, "repetidas": repetidas, "ignoradas": ignoradas, "cotas": cotas,
            "total_na_qapi": total, "paginas_restantes": restantes}


@rota.get("/importacoes")
def importacoes(request: Request):
    exigir_admin(request)
    preparar_tabelas()
    return consulta("select chave, proxima_pagina, paginas, total, atualizado_em from qapi_importacoes order by atualizado_em desc")


# ---------- Concursos (editais) da QAPI ----------
# GET /api/concursos devolve até 10 concursos por requisição (1 cota = R$ 0,01): órgão, banca, status, vagas, cargos,
# remuneração, taxa, datas e site oficial. Gravamos como "a conferir" (origem 'robo'), sem usar a IA.
# Os dados vêm de terceiros: só publicam sozinhos os que passam na checagem (órgão, banca, datas coerentes e link).
import datetime
import re
import unicodedata

_MESES = {"janeiro": 1, "fevereiro": 2, "março": 3, "marco": 3, "abril": 4, "maio": 5, "junho": 6, "julho": 7,
          "agosto": 8, "setembro": 9, "outubro": 10, "novembro": 11, "dezembro": 12}
_STATUS_PREVISTO = {"solicitado", "autorizado", "banca em definição", "banca contratada", "comissão formada", "previsto", "anunciado"}
_STATUS_ABERTO = {"edital publicado", "editais publicados", "inscrições abertas"}   # os demais (encerradas, provas, resultado...) não entram
_TRABALHISTA = re.compile(r"\b(TRT|TST|MPT|CSJT)\b|trabalho|AFT\b|auditor.fiscal", re.I)
_AREAS = [
    ("policial", re.compile(r"pol[ií]cia|\bPM\b|\bPC\b|\bPF\b|\bPRF\b|guarda|bombeiro|seguran[çc]a p[úu]blica|penitenci", re.I)),
    ("bancaria", re.compile(r"banco|caixa econ|\bBB\b|banrisul|banese|bnb|banpar[áa]|sicredi|sicoob", re.I)),
    ("juridica", re.compile(r"tribunal de justi|\bTJ|\bTRF|minist[ée]rio p[úu]blico|defensoria|procuradoria|\bMP[A-Z]{1,2}\b|\bTRE\b|\bTSE\b|\bSTJ\b|\bSTF\b", re.I)),
    ("fiscal", re.compile(r"receita|fazenda|sefaz|tribunal de contas|\bTCE\b|\bTCU\b|\bTCM\b|\bISS\b|tribut", re.I)),
    ("saude", re.compile(r"sa[úu]de|hospital|ebserh|\bSUS\b|\bUFS\b.*hosp", re.I)),
    ("educacao", re.compile(r"educa[çc][ãa]o|universidade|instituto federal|\bIF[A-Z]{1,4}\b|\bUF[A-Z]{1,4}\b|escola|professor", re.I)),
    ("ti", re.compile(r"dataprev|serpro|prodesp|\bTI\b|tecnologia da informa", re.I)),
]


def _sem_acento(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t or "") if unicodedata.category(c) != "Mn").lower()


def _data_qapi(v) -> str | None:
    """'6 de julho de 2026 às 16h' -> '2026-07-06' (ou None)."""
    m = re.search(r"(\d{1,2})\s*[º°o]?\s+de\s+([a-z]+)\s+de\s+(\d{4})", _sem_acento(str(v or "")))
    if not m:
        iso = re.search(r"(\d{4})-(\d{2})-(\d{2})", str(v or ""))
        return iso.group(0) if iso else None
    mes = _MESES.get(m.group(2))
    if not mes:
        return None
    try:
        return datetime.date(int(m.group(3)), mes, int(m.group(1))).isoformat()
    except ValueError:
        return None


def _nome(x) -> str:
    return (x.get("nome") if isinstance(x, dict) else x) or ""


def _link(v) -> str:
    u = str(v or "").strip()
    if not u or " " in u:
        return ""
    if re.match(r"^https?://", u, re.I):
        return u[:600]
    return ("https://" + u)[:600] if re.match(r"^[\w.-]+\.[a-z]{2,}(/|$)", u, re.I) else ""


def _converter_concurso(c: dict) -> dict:
    """Formato da QAPI -> campos da nossa tabela `concursos` (mais o que sobra para o resumo)."""
    orgao = _nome(c.get("orgao")).strip()
    banca = _nome(c.get("banca")).strip()
    status = (c.get("status") or "").strip().lower()
    uf = (c.get("siglaEstado") or "").strip().upper() or ("Nacional" if (c.get("regiao") or "") == "nacional" else "")
    cargos = [{"nome": str(x)[:200], "escolaridade": "", "vagas": "", "salario": ""} for x in (c.get("cargos") or []) if x][:80]
    partes = []
    if c.get("vagas"):
        partes.append(f"{c['vagas']} vagas")
    if c.get("requisitos"):
        partes.append(str(c["requisitos"]))
    if c.get("remuneracao"):
        partes.append(f"Remuneração: {c['remuneracao']}")
    if c.get("validade"):
        partes.append(f"Validade: {c['validade']}")
    taxa = str(c.get("taxaInscricao") or "").strip()
    texto = _sem_acento(orgao + " " + banca)
    areas = []
    if _TRABALHISTA.search(orgao):
        areas.append("trabalhista")
    for area, rx in _AREAS:
        if rx.search(orgao) and area not in areas:
            areas.append(area)
    if not areas and re.search(r"prefeitura|c[âa]mara municipal|munic[ií]pio|fundo municipal|consórcio|consorcio|autarquia municipal|servi[çc]o aut[ôo]nomo", orgao, re.I):
        areas.append("administrativa")   # prefeituras e câmaras: não aparecem para quem estuda outras áreas
    return {
        "qapi_id": str(c.get("_id") or ""), "orgao": orgao[:200], "banca": banca, "uf": uf,
        "areas": areas, "previsto": status in _STATUS_PREVISTO, "status": status,
        "inscricoes_inicio": _data_qapi(c.get("inicioInscricao")), "inscricoes_fim": _data_qapi(c.get("fimInscricao")),
        "prova_data": _data_qapi(c.get("dataProva")),
        "taxa": ("R$ " + taxa) if taxa and not taxa.lower().startswith("r$") else taxa,
        "cargos": cargos, "edital_url": _link(c.get("website")),
        "resumo": " · ".join(partes)[:1500], "ano": c.get("ano"),
        "_texto": texto,
    }


def _problemas_concurso(d: dict) -> list[str]:
    """Só publica sozinho o que está completo e coerente; o resto fica para conferir no painel."""
    p = []
    if not d["orgao"]:
        p.append("sem órgão")
    if not d["banca"]:
        p.append("sem banca")
    ini, fim, prova = d["inscricoes_inicio"], d["inscricoes_fim"], d["prova_data"]
    if d["status"] in _STATUS_ABERTO:
        if not (fim or prova):
            p.append("sem datas")
        if ini and fim and ini > fim:
            p.append("inscrição termina antes de começar")
        if fim and prova and fim > prova:
            p.append("prova antes do fim das inscrições")
        if (prova or fim or "9999") < (datetime.date.today() - datetime.timedelta(days=30)).isoformat():
            p.append("concurso antigo")
    elif d["status"] not in _STATUS_PREVISTO:
        p.append("situação fora do escopo")
    return p


_DATAS_QAPI = ("inscricoes_inicio", "inscricoes_fim", "prova_data")


def _datas_novas(atual: dict, c: dict) -> dict:
    """O que mudar num concurso já importado. Data vazia na QAPI não apaga a nossa; conjunto incoerente não entra."""
    antes = {k: atual[k].isoformat() if atual[k] else None for k in _DATAS_QAPI}
    mudar = {k: c[k] for k in _DATAS_QAPI if c[k] and c[k] != antes[k]}
    ini, fim, prova = (mudar.get(k) or antes[k] for k in _DATAS_QAPI)
    if (ini and fim and ini > fim) or (fim and prova and fim > prova):
        return {}
    if atual["previsto"] and c["status"] in _STATUS_ABERTO:
        mudar["previsto"] = False
    return mudar


def _chave_nome(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", _sem_acento(t))


class PedidoConcursos(BaseModel):
    ano: int | None = None
    status: str = ""
    banca: str = ""
    estado: str = ""
    desde_pagina: int = Field(1, ge=1)
    paginas: int = Field(5, ge=1, le=80)    # cada página = 1 cota = 10 concursos
    simular: bool = True                    # padrão: só mostra o que entraria, sem gravar (as requisições custam do mesmo jeito)
    publicar: bool = False                  # publica sozinho os que passam na checagem


_concursos_prontos = False


def preparar_tabela_concursos():
    global _concursos_prontos
    if _concursos_prontos:
        return
    with pool.connection() as c:
        c.execute("""create table if not exists qapi_concursos(
            qapi_id text primary key, concurso_id int, banca text, orgao text, status text, visto_em timestamptz not null default now())""")
        try:
            with c.transaction():
                c.execute("alter table qapi_concursos owner to concursos_app")
        except Exception:
            pass
    _concursos_prontos = True


_CATALOGOS = {"orgaos", "bancas", "cargos", "materias", "assuntos", "questoes", "disciplinas", "conteudos", "conteudos/arvore"}


@rota.get("/consulta")
def consulta_catalogo(request: Request, caminho: str, search: str = "", orgao: str = "", banca: str = "", ano: str = "",
                      cargo: str = "", materia: str = "", concurso: str = "", disciplina: str = "", page: int = 1):
    """Leitura de catálogos da QAPI (1 cota por chamada, no máximo 10 itens): serve para descobrir os nomes dos filtros."""
    exigir_admin(request)
    if caminho not in _CATALOGOS:
        raise HTTPException(400, "Caminho não permitido.")
    return _get(caminho, page=max(1, page), size=10, search=search, orgao=orgao, banca=banca, ano=ano, cargo=cargo, materia=materia,
                concurso=concurso, disciplina=disciplina)


@rota.get("/concursos/status")
def status_concursos(request: Request):
    exigir_admin(request)
    return _get("concursos/status")   # 1 cota


@rota.post("/concursos")
def importar_concursos(p: PedidoConcursos, request: Request):
    adm = exigir_admin(request)
    preparar_tabela_concursos()
    from concursos import _CAMPOS, _banca, _valores, ConcursoDados  # noqa: E402  (import tardio: evita ciclo com main)
    existentes = consulta("select id, orgao, banca, edital_url, prova_data, inscricoes_fim from concursos")
    por_url = {e["edital_url"]: e["id"] for e in existentes if e["edital_url"]}
    por_nome = [(_chave_nome(e["orgao"]), (e["banca"] or "").lower(), e["id"]) for e in existentes]
    vistos = {r["qapi_id"] for r in consulta("select qapi_id from qapi_concursos")}

    # Só atualiza o que veio da QAPI e não foi conferido; retificação oficial já aplicada vale mais que a QAPI.
    sem_retificacao = ""
    if consulta("select to_regclass('retificacoes') is not null as tem")[0]["tem"]:
        sem_retificacao = " and not exists (select 1 from retificacoes r where r.concurso_id = c.id and r.estado = 'lida')"
    atualizaveis = {r["qapi_id"]: r for r in consulta(
        "select q.qapi_id, c.id, c.previsto, c.inscricoes_inicio, c.inscricoes_fim, c.prova_data "
        "from qapi_concursos q join concursos c on c.id = q.concurso_id where c.origem = 'qapi'" + sem_retificacao)}

    filtros = {"ano": p.ano, "status": p.status.strip(), "banca": p.banca.strip(), "estado": p.estado.strip()}
    resumo = {"requisicoes": 0, "lidos": 0, "novos": 0, "repetidos": 0, "publicados": 0, "a_conferir": 0, "atualizados": 0, "total_na_qapi": None,
              "proxima_pagina": None, "simular": p.simular, "exemplos": [], "motivos": {}, "ignorados": {}}
    pagina = p.desde_pagina
    for _ in range(p.paginas):
        d = _get("concursos", page=pagina, size=10, **filtros)
        resumo["requisicoes"] += 1
        resumo["total_na_qapi"] = d.get("total")
        itens = d.get("concursos") or []
        for bruto in itens:
            resumo["lidos"] += 1
            c = _converter_concurso(bruto)
            if not c["orgao"]:
                continue
            atual = atualizaveis.pop(c["qapi_id"], None)   # vale também para quem já passou da fase de inscrição
            if atual:
                mudar = _datas_novas(atual, c)
                if mudar:
                    resumo["atualizados"] += 1
                    if not p.simular:
                        sets = ", ".join(f"{k} = %s" for k in mudar)   # chaves fixas, de _datas_novas
                        consulta(f"update concursos set {sets}, atualizado_em = now() where id = %s returning id",
                                 (*mudar.values(), atual["id"]))
            if c["status"] not in _STATUS_ABERTO and c["status"] not in _STATUS_PREVISTO:
                resumo["ignorados"]["fora do escopo (encerrado, provas, resultado...)"] = resumo["ignorados"].get("fora do escopo (encerrado, provas, resultado...)", 0) + 1
                continue
            if not c["banca"]:
                resumo["ignorados"]["sem banca informada"] = resumo["ignorados"].get("sem banca informada", 0) + 1
                continue
            nb = _banca(c["banca"]).lower()
            chave = _chave_nome(c["orgao"])
            repetido = (c["qapi_id"] in vistos or (c["edital_url"] and c["edital_url"] in por_url)
                        or any(b == nb and (n == chave or (len(n) >= 8 and len(chave) >= 8 and (n in chave or chave in n))) for n, b, _ in por_nome))
            if repetido:
                resumo["repetidos"] += 1
                continue
            problemas = _problemas_concurso(c)
            publicar = p.publicar and not problemas
            resumo["novos"] += 1
            resumo["publicados" if publicar else "a_conferir"] += 1
            for m in problemas:
                resumo["motivos"][m] = resumo["motivos"].get(m, 0) + 1
            if len(resumo["exemplos"]) < 8:
                resumo["exemplos"].append({k: c[k] for k in ("orgao", "banca", "uf", "status", "inscricoes_fim", "prova_data", "areas")} | {"problemas": problemas})
            if not p.simular:
                try:
                    dados = ConcursoDados(orgao=c["orgao"], banca=c["banca"], uf=c["uf"], areas=c["areas"], previsto=c["previsto"],
                                          inscricoes_inicio=c["inscricoes_inicio"], inscricoes_fim=c["inscricoes_fim"], prova_data=c["prova_data"],
                                          taxa=c["taxa"], cargos=c["cargos"], edital_url=c["edital_url"], resumo=c["resumo"],
                                          publicado=publicar, origem="qapi")
                    novo = consulta(f"insert into concursos({_CAMPOS}) values({', '.join(['%s'] * 16)}) returning id", _valores(dados))[0]
                    consulta("insert into qapi_concursos(qapi_id, concurso_id, banca, orgao, status) values(%s,%s,%s,%s,%s) "
                             "on conflict (qapi_id) do nothing returning qapi_id", (c["qapi_id"], novo["id"], c["banca"], c["orgao"], c["status"]))
                    vistos.add(c["qapi_id"])
                    if c["edital_url"]:
                        por_url[c["edital_url"]] = novo["id"]
                    por_nome.append((chave, nb, novo["id"]))
                except Exception as e:
                    resumo["novos"] -= 1
                    resumo["publicados" if publicar else "a_conferir"] -= 1
                    resumo["erros"] = resumo.get("erros", 0) + 1
                    resumo.setdefault("erros_msg", []).append(f"{c['orgao'][:60]}: {getattr(e, 'detail', None) or str(e)[:120]}")
        pagina += 1
        if not itens or pagina > (d.get("pages") or 0):
            pagina = None
            break
    resumo["proxima_pagina"] = pagina
    registrar(adm, "importar_qapi_concursos", "concursos", {"filtros": filtros, "resumo": {k: v for k, v in resumo.items() if k != "exemplos"}})
    return resumo


# ---------- Disciplinas e conteúdo programático dos concursos ----------
# GET /api/disciplinas?concurso=<id da QAPI> traz as disciplinas da prova (nº de questões, peso, nota mínima) e
# GET /api/conteudos?disciplina=<id> os tópicos de cada uma. Guardamos só nome, código e ordem dos tópicos (as apostilas em PDF
# que a QAPI linka são conteúdo de terceiros e ficam de fora). Cada requisição = 1 cota (R$ 0,01).
_conteudo_pronto = False


def preparar_tabela_conteudo():
    global _conteudo_pronto
    if _conteudo_pronto:
        return
    with pool.connection() as c:
        c.execute("""create table if not exists concurso_conteudo(
            concurso_id int primary key, dados jsonb not null default '[]', atualizado_em timestamptz not null default now())""")
        try:
            with c.transaction():
                c.execute("alter table concurso_conteudo owner to concursos_app")
        except Exception:
            pass
    _conteudo_pronto = True


class PedidoConteudo(BaseModel):
    max_concursos: int = Field(20, ge=1, le=100)
    max_requisicoes: int = Field(150, ge=1, le=600)   # teto de gasto da rodada (1 requisição = 1 cota)


@rota.post("/conteudo-concursos")
def importar_conteudo(p: PedidoConteudo, request: Request):
    adm = exigir_admin(request)
    preparar_tabela_conteudo()
    preparar_tabela_concursos()
    fila = consulta("""select q.qapi_id, q.concurso_id from qapi_concursos q
                       left join concurso_conteudo k on k.concurso_id = q.concurso_id
                       where k.concurso_id is null and q.concurso_id is not null order by q.concurso_id limit %s""", (p.max_concursos,))
    resumo = {"requisicoes": 0, "concursos": 0, "com_dados": 0, "disciplinas": 0, "topicos": 0, "restam": 0, "parou_por_teto": False}
    for item in fila:
        if resumo["requisicoes"] >= p.max_requisicoes:
            resumo["parou_por_teto"] = True
            break
        dados = []
        for pagina in (1, 2, 3):
            d = _get("disciplinas", page=pagina, size=10, concurso=item["qapi_id"])
            resumo["requisicoes"] += 1
            lista = d if isinstance(d, list) else (d.get("disciplinas") or [])
            for disc in lista:
                nome = (disc.get("materia") or "").strip()
                if not nome:
                    continue
                topicos = []
                for pg in (1, 2, 3):
                    if resumo["requisicoes"] >= p.max_requisicoes:
                        break
                    cont = _get("conteudos", page=pg, size=10, disciplina=disc.get("_id"))
                    resumo["requisicoes"] += 1
                    itens = cont if isinstance(cont, list) else (cont.get("conteudos") or [])
                    topicos += [{"codigo": (x.get("codigo") or "")[:20], "nome": (x.get("nome") or "").strip()[:300],
                                 "ordem": x.get("ordem"), "pai": bool(x.get("parent"))} for x in itens if (x.get("nome") or "").strip()]
                    if len(itens) < 10:
                        break
                dados.append({"materia": nome[:120], "questoes": disc.get("numeroQuestoes"), "peso": disc.get("peso"),
                              "nota_minima": disc.get("notaMinima"), "topicos": sorted(topicos, key=lambda t: (t["ordem"] is None, t["ordem"] or 0))})
                resumo["disciplinas"] += 1
                resumo["topicos"] += len(topicos)
            if len(lista) < 10:
                break
        consulta("""insert into concurso_conteudo(concurso_id, dados) values(%s,%s)
                    on conflict (concurso_id) do update set dados = excluded.dados, atualizado_em = now() returning concurso_id""",
                 (item["concurso_id"], Jsonb(dados)))
        resumo["concursos"] += 1
        resumo["com_dados"] += 1 if dados else 0
    resumo["restam"] = consulta("""select count(*) n from qapi_concursos q left join concurso_conteudo k on k.concurso_id = q.concurso_id
                                   where k.concurso_id is null and q.concurso_id is not null""")[0]["n"]
    registrar(adm, "importar_qapi_conteudo", "concursos", resumo)
    return resumo
