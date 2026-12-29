"""Concursos: datas, cargos, vagas, salário e cidades de cada concurso, a partir do edital oficial.

O aluno vê só os publicados. A equipe cadastra no painel; o botão "Ler edital" manda o texto do edital
para a IA (9router, variáveis ROUTER9_URL / ROUTER9_API_KEY / ROUTER9_MODELO) e devolve os campos
preenchidos para a equipe conferir antes de publicar. Nada é publicado sem conferência.
"""
import base64
from collections import Counter
import datetime
import io
import json
import os
import re
import time
import urllib.request
from html.parser import HTMLParser

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel

from main import consulta, pool

rota = APIRouter()
_tabelas_prontas = False


def preparar_tabelas():
    """Cria a tabela. Pode rodar várias vezes sem efeito colateral."""
    global _tabelas_prontas
    if _tabelas_prontas:
        return
    with pool.connection() as c:
        c.execute("""create table if not exists concursos(
            id serial primary key,
            orgao text not null,
            banca text,
            uf text,
            areas text[] not null default '{}',
            previsto boolean not null default false,
            inscricoes_inicio date,
            inscricoes_fim date,
            isencao_fim date,
            prova_data date,
            taxa text,
            cidades text,
            cargos jsonb not null default '[]',
            edital_url text,
            resumo text,
            publicado boolean not null default false,
            origem text not null default 'manual',
            criado_em timestamptz not null default now(),
            atualizado_em timestamptz not null default now())""")
        c.execute("create index if not exists concursos_publicados on concursos(publicado, prova_data)")
        # Testes locais rodam com outro usuário: deixa a tabela com o dono do site no ar.
        try:
            with c.transaction():
                c.execute("alter table concursos owner to concursos_app")
        except Exception:
            pass
    _tabelas_prontas = True


# ---------- Situação calculada pelas datas ----------
def _situacao(c: dict) -> str:
    hoje = datetime.date.today()
    if c.get("prova_data") and c["prova_data"] < hoje:
        return "realizado"
    if c.get("inscricoes_inicio") and c.get("inscricoes_fim"):
        if c["inscricoes_inicio"] <= hoje <= c["inscricoes_fim"]:
            return "aberto"
        if hoje < c["inscricoes_inicio"]:
            return "em_breve"
        return "encerrado"
    if c.get("inscricoes_fim") and hoje <= c["inscricoes_fim"]:
        return "aberto"
    return "previsto" if c.get("previsto") or not c.get("inscricoes_fim") else "encerrado"


_RESIDENCIA = re.compile(r"resid[êe]ncia (m[ée]dica|multi|em [áa]rea|t[ée]cnic|profissional|jur[íi]dica)|programas? de resid[êe]ncia", re.I)
_TEMPORARIO = re.compile(r"simplificad[oa]s?\b|tempor[áa]ri[oa]s?\b|aprendiz|est[áa]gio(?! (?:probat|de forma))|estagi[áa]rio|prazo determinado", re.I)


def tipo_da_selecao(texto: str) -> str:
    """'concurso' (cargo efetivo ou emprego público), 'residencia' ou 'temporario', pelo começo do edital."""
    t = re.sub(r"\s+", " ", texto or "")
    if re.search(r"concurso p[úu]blico", t[:2500], re.I):
        return "concurso"
    if _RESIDENCIA.search(t[:1500]):
        return "residencia"
    return "temporario" if _TEMPORARIO.search(t[:6000]) else "concurso"


def _tipo_do_cadastro(c: dict) -> str:
    """Etiqueta do site, pelo que já está escrito no cadastro (não há coluna própria)."""
    t = f"{c.get('orgao') or ''}. {c.get('resumo') or ''}"
    if re.search(r"\befetiv[oa]s?\b|concurso p[úu]blico", t, re.I):
        return "concurso"
    return "residencia" if _RESIDENCIA.search(t) else "temporario" if _TEMPORARIO.search(t) else "concurso"


def _saida(c: dict) -> dict:
    d = {k: (v.isoformat() if isinstance(v, (datetime.date, datetime.datetime)) else v) for k, v in c.items()}
    d["situacao"] = _situacao(c)
    d["tipo"] = _tipo_do_cadastro(c)
    return d


# ---------- Rotas do aluno ----------
@rota.get("/api/concursos")
def listar_concursos():
    """Concursos publicados (informação pública, tirada dos editais oficiais)."""
    linhas = consulta("""select id, orgao, banca, uf, areas, previsto, inscricoes_inicio, inscricoes_fim, isencao_fim,
        prova_data, taxa, cidades, cargos, edital_url, resumo, origem, atualizado_em
        from concursos where publicado order by coalesce(prova_data, inscricoes_fim, '2999-01-01'), orgao""")
    from retificacoes import por_concurso  # import tardio: retificacoes.py importa este módulo
    mudancas, saida = por_concurso([c["id"] for c in linhas]), []
    from documentos import por_concurso as documentos_por_concurso
    docs = documentos_por_concurso([c["id"] for c in linhas])
    for c in linhas:
        d, m = _saida(c), mudancas[c["id"]]
        if m["parada"] and d["situacao"] != "realizado":
            d["situacao"] = m["parada"]
        saida.append({**d, "retificacoes": m["lista"], "documentos": docs[c["id"]]})
    return {"concursos": saida}


@rota.get("/api/concursos/{cid}/conteudo")
def conteudo_do_concurso(cid: int):
    """Disciplinas e conteúdo programático do concurso (importados da QAPI), quando existirem."""
    try:
        linha = consulta("select dados from concurso_conteudo where concurso_id = %s", (cid,))
    except Exception:
        return {"dados": []}
    return {"dados": linha[0]["dados"] if linha else []}


# ---------- Rotas da equipe ----------
def _admin(request: Request):
    from admin import exigir_admin  # import tardio: admin.py importa main.py
    return exigir_admin(request)


class Cargo(BaseModel):
    nome: str = ""
    escolaridade: str = ""
    vagas: str = ""
    salario: str = ""


class ConcursoDados(BaseModel):
    orgao: str
    banca: str = ""
    uf: str = ""
    areas: list[str] = []
    previsto: bool = False
    inscricoes_inicio: str | None = None
    inscricoes_fim: str | None = None
    isencao_fim: str | None = None
    prova_data: str | None = None
    taxa: str = ""
    cidades: str = ""
    cargos: list[Cargo] = []
    edital_url: str = ""
    resumo: str = ""
    publicado: bool = False
    origem: str = "manual"


def _data(v):
    if not v:
        return None
    try:
        return datetime.date.fromisoformat(str(v)[:10])
    except ValueError:
        raise HTTPException(400, f"Data inválida: {v}. Use o formato AAAA-MM-DD.")


def _banca(v: str) -> str:
    """Mesmos nomes do filtro de questões (SQL_BANCA em main.py), para os atalhos acharem as questões."""
    s = (v or "").strip()[:120]
    u = s.upper()
    if "CEBRASPE" in u or u.startswith("CESPE"):
        return "Cebraspe"
    if re.search(r"\bFGV\b", u) or "GETULIO VARGAS" in u or "GETÚLIO VARGAS" in u:
        return "FGV"
    if re.search(r"\bFCC\b", u) or "CARLOS CHAGAS" in u:
        return "FCC"
    for nome in ("Cesgranrio", "Consulplan", "Vunesp", "Quadrix", "Idecan", "Ibfc", "Fundatec", "Instituto AOCP"):
        if nome.upper() in u:
            return {"Ibfc": "IBFC", "Idecan": "IDECAN"}.get(nome, nome)
    return s


def _valores(d: ConcursoDados):
    orgao = d.orgao.strip()[:200]
    if not orgao:
        raise HTTPException(400, "Informe o órgão.")
    url = d.edital_url.strip()[:600]
    if url and not re.match(r"^https?://", url):
        raise HTTPException(400, "O link do edital precisa começar com http:// ou https://.")
    cargos = [{k: str(v).strip()[:200] for k, v in c.model_dump().items()} for c in d.cargos if c.nome.strip()][:80]
    return (orgao, _banca(d.banca), d.uf.strip().upper()[:20], [a for a in d.areas if a][:20], d.previsto,
            _data(d.inscricoes_inicio), _data(d.inscricoes_fim), _data(d.isencao_fim), _data(d.prova_data),
            d.taxa.strip()[:200], d.cidades.strip()[:1000], Jsonb(cargos), url, d.resumo.strip()[:2000],
            d.publicado, d.origem if d.origem in ("manual", "ia", "robo", "qapi", "conferido") else "manual")


_CAMPOS = "orgao, banca, uf, areas, previsto, inscricoes_inicio, inscricoes_fim, isencao_fim, prova_data, taxa, cidades, cargos, edital_url, resumo, publicado, origem"


@rota.get("/api/admin/concursos")
def admin_listar(request: Request):
    _admin(request)
    return {"concursos": [_saida(c) for c in consulta("select * from concursos order by publicado, atualizado_em desc")]}


@rota.post("/api/admin/concursos")
def admin_criar(d: ConcursoDados, request: Request):
    _admin(request)
    marcas = ", ".join(["%s"] * 16)
    linha = consulta(f"insert into concursos({_CAMPOS}) values({marcas}) returning *", _valores(d))[0]
    return _saida(linha)


@rota.put("/api/admin/concursos/{cid}")
def admin_editar(cid: int, d: ConcursoDados, request: Request):
    _admin(request)
    sets = ", ".join(f"{c.strip()} = %s" for c in _CAMPOS.split(","))
    linha = consulta(f"update concursos set {sets}, atualizado_em = now() where id = %s returning *", _valores(d) + (cid,))
    if not linha:
        raise HTTPException(404, "Concurso não encontrado.")
    return _saida(linha[0])


@rota.delete("/api/admin/concursos/{cid}")
def admin_apagar(cid: int, request: Request):
    _admin(request)
    if not consulta("delete from concursos where id = %s returning id", (cid,)):
        raise HTTPException(404, "Concurso não encontrado.")
    return {"ok": True}


# ---------- Ler edital com IA ----------
class Edital(BaseModel):
    url: str = ""
    pdf_base64: str = ""


class _SoTexto(HTMLParser):
    def __init__(self):
        super().__init__()
        self.partes, self._pular = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._pular += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._pular:
            self._pular -= 1

    def handle_data(self, data):
        if not self._pular and data.strip():
            self.partes.append(data.strip())


_LIMITE_ARQUIVO = 25 * 1024 * 1024


def _baixar(url: str) -> tuple[bytes, str]:
    if not re.match(r"^https?://", url):
        raise HTTPException(400, "O link precisa começar com http:// ou https://.")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (EnsinoPlusConcursos leitor de edital)"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            dados = r.read(_LIMITE_ARQUIVO + 1)
            tipo = r.headers.get("Content-Type", "")
    except Exception as e:
        raise HTTPException(400, f"Não foi possível baixar o edital: {e}")
    if len(dados) > _LIMITE_ARQUIVO:
        raise HTTPException(400, "Arquivo grande demais (mais de 25 MB).")
    return dados, tipo


def _texto_do_pdf(dados: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        raise HTTPException(500, "Leitor de PDF não instalado no servidor (pypdf).")
    try:
        leitor = PdfReader(io.BytesIO(dados))
        return "\n".join((p.extract_text() or "") for p in leitor.pages[:200])
    except Exception as e:
        raise HTTPException(400, f"Não foi possível ler o PDF: {e}")


def comeco_do_edital(url: str) -> str:
    """Só as primeiras páginas: rápido (2 a 4 s) e sem IA. Serve para saber que tipo de seleção é."""
    from pypdf import PdfReader
    dados, _ = _baixar(url)
    if dados[:5] != b"%PDF-":
        p = _SoTexto()
        p.feed(dados.decode("utf-8", errors="ignore"))
        return "\n".join(p.partes)[:15000]
    return "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(dados)).pages[:4])


def _texto_do_edital(e: Edital) -> str:
    if e.pdf_base64:
        try:
            dados = base64.b64decode(e.pdf_base64.split(",")[-1])
        except Exception:
            raise HTTPException(400, "Arquivo inválido.")
        if len(dados) > _LIMITE_ARQUIVO:
            raise HTTPException(400, "Arquivo grande demais (mais de 25 MB).")
        return _texto_do_pdf(dados)
    dados, tipo = _baixar(e.url.strip())
    if dados[:5] == b"%PDF-" or "pdf" in tipo.lower():
        return _texto_do_pdf(dados)
    p = _SoTexto()
    p.feed(dados.decode("utf-8", errors="ignore"))
    return "\n".join(p.partes)


_MESES = "janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro"
_DATA = re.compile(rf"\d{{1,2}}/\d{{1,2}}/(?:20)?\d{{2}}\b|\d{{1,2}}º?\s+de\s+(?:{_MESES})(?:\s+de\s+20\d{{2}})?", re.I)
_PRAZO = re.compile(r"inscri[çc]|isen[çc]|prova|cronograma|per[íi]odo|prazo|taxa|cidade", re.I)

_CARGO = re.compile(r"cargo|vagas|escolaridade|requisito|remunera|vencimento|sal[áa]rio|R\$|carga hor[áa]ria", re.I)

# Título do anexo com a tabela de cargos (em maiúsculas; no sumário ele vem seguido de outro anexo).
_QUADRO = re.compile(r"(?:QUADRO|TABELA|DEMONSTRATIVO)[^\n]{0,40}(?:CARGOS|VAGAS|EMPREGOS)(?![^\n]{0,40};)")


def _recortar(texto: str, limite: int = 60000) -> str:
    texto = re.sub(r"[ \t]+", " ", texto)
    texto = re.sub(r"\n\s*\n+", "\n", texto)
    if len(texto) <= limite:
        return texto
    # O começo traz órgão e regras gerais. O cronograma e a tabela de cargos podem estar em qualquer lugar (muitas
    # vezes em anexos), então metade do espaço vai para os trechos com mais datas e com cara de tabela de cargos.
    inicio, tam = limite // 2, 1200
    blocos = [texto[i:i + tam] for i in range(inicio, len(texto), tam)]
    vezes = Counter(_DATA.findall(texto))   # data repetida em todo rodapé não conta
    def nota_datas(b):
        datas = {d for d in _DATA.findall(b) if vezes[d] <= 12}
        return 3 * len(datas) + len({x.lower() for x in _PRAZO.findall(b)}) if datas else 0
    def nota_cargos(b):
        palavras = {x.lower() for x in _CARGO.findall(b)}
        return len(palavras) if len(palavras) >= 3 else 0
    quero = set()
    def nota_quadro(b):
        return 1 if _QUADRO.search(b) and nota_cargos(b) else 0
    # A tabela de cargos continua nos trechos seguintes; a do anexo, por mais tempo.
    for nota, seguintes in ((nota_datas, 0), (nota_quadro, 7), (nota_cargos, 2)):
        cota = (limite - inicio) // (3 if nota is not nota_datas else 2) // tam
        for i in sorted(range(len(blocos)), key=lambda i: -nota(blocos[i])):
            if cota <= 0 or not nota(blocos[i]):
                break
            for k in range(i, min(i + 1 + seguintes, len(blocos))):
                if k not in quero and cota > 0:
                    quero.add(k)
                    cota -= 1
    saida, anterior = texto[:inicio], -1
    for k in sorted(quero):
        saida += ("" if k == anterior + 1 else "\n[...]\n") + blocos[k]
        anterior = k
    return saida


_PEDIDO = """Você lê editais de concurso público brasileiro e extrai os dados para um site de estudos.
Responda SOMENTE com um objeto JSON, sem texto antes ou depois, com estas chaves:
{"orgao": "nome do órgão, curto (ex.: TRT da 2ª Região (SP))",
 "banca": "banca organizadora (ex.: FCC, FGV, Cebraspe)",
 "uf": "sigla do estado, ou 'Nacional'",
 "areas": ["ids das áreas de estudo que combinam, escolhidos SÓ desta lista: %s"],
 "inscricoes_inicio": "AAAA-MM-DD ou null", "inscricoes_fim": "AAAA-MM-DD ou null",
 "isencao_fim": "último dia para pedir isenção da taxa, AAAA-MM-DD ou null",
 "prova_data": "data da prova objetiva, AAAA-MM-DD ou null",
 "taxa": "valor(es) da taxa de inscrição (ex.: R$ 75,00 (médio) e R$ 90,00 (superior))",
 "cidades": "cidades onde haverá prova, separadas por vírgula",
 "cargos": [{"nome": "cargo e área/especialidade", "escolaridade": "Médio/Superior/...", "vagas": "número de vagas imediatas (e CR se houver)", "salario": "remuneração inicial, ex.: R$ 9.052,00"}],
 "resumo": "2 a 3 frases simples sobre o concurso, para o aluno. Diga na primeira se as vagas são efetivas, de emprego público, temporárias (processo seletivo simplificado) ou de programa de residência"}
Regras: liste TODOS os cargos do quadro de cargos. O resumo fala só do concurso: nunca comente o texto que você recebeu (por exemplo "o trecho não contém"); se faltar um dado, não fale dele. Datas dentro do resumo no formato DD/MM/AAAA.
Use só o que está no texto; se não achar um dado, use null ou "". Não invente datas nem valores.
Datas no formato AAAA-MM-DD. Escreva em português.

TEXTO DO EDITAL:
"""


class CotaDaIA(Exception):
    """A IA (9router) avisou limite de uso. O robô para na hora, para não tirar a IA das outras ferramentas."""


_SINAL_COTA = re.compile(r"\b(429|403)\b|rate.?limit|quota|limit exceeded|too many requests|reset after|usage limit", re.I)


def _perguntar_ia(texto: str, areas: list[dict], robo: bool = False) -> dict:
    return chamar_ia(_PEDIDO % ", ".join(f"{a['id']} ({a['nome']})" for a in areas) + texto, robo=robo)


def _aos_poucos(r, prazo: float) -> str:
    """Junta a resposta que a IA manda em pedaços (SSE). Se vier inteira, num JSON só, também serve."""
    partes, cru = [], []
    for linha in r:
        if time.time() > prazo:
            raise TimeoutError("a resposta passou do tempo")
        linha = linha.decode("utf-8", "ignore").strip()
        if not linha.startswith("data:"):
            cru.append(linha)
            continue
        linha = linha[5:].strip()
        if not linha or linha == "[DONE]":
            continue
        d = json.loads(linha)
        if d.get("error"):
            raise RuntimeError(json.dumps(d["error"], ensure_ascii=False)[:300])
        for c in d.get("choices") or []:
            partes.append((c.get("delta") or {}).get("content") or "")
    if not partes and "".join(cru):
        return json.loads("\n".join(cru))["choices"][0]["message"]["content"] or ""
    return "".join(partes)


def chamar_ia(pedido: str, robo: bool = False, longa: bool = False) -> dict:
    """Manda o pedido à IA e devolve o JSON da resposta. robo=True: um só modelo, e para ao ver limite de uso.
    longa=True: resposta grande, recebida aos poucos e com pouco raciocínio (mais rápida e mais barata)."""
    url = os.environ.get("ROUTER9_URL", "https://ensinoplus-9router.n697dr.easypanel.host/v1").rstrip("/")
    chave = os.environ.get("ROUTER9_API_KEY", "")
    if not chave:
        raise HTTPException(503, "A leitura com IA ainda não está configurada no servidor (falta ROUTER9_API_KEY).")
    # Lista de modelos em ordem: se um estiver fora do ar no 9router, tenta o próximo.
    modelos = [m.strip() for m in os.environ.get("ROUTER9_MODELO", "cx/gpt-6.2-sol,cx/gpt-6.1-sol,combo1").split(",") if m.strip()]
    if robo:   # o robô usa só o primeiro modelo: não passa para outros que outras ferramentas usam
        modelos = modelos[:1]
    falhas, conteudo = [], None
    for modelo in modelos:
        corpo = {"model": modelo, "messages": [{"role": "user", "content": pedido}]}
        if longa:
            corpo.update({"stream": True, "reasoning_effort": "low"})
        req = urllib.request.Request(url + "/chat/completions", data=json.dumps(corpo).encode(),
                                     headers={"Authorization": "Bearer " + chave, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                conteudo = _aos_poucos(r, time.time() + 420) if longa else json.loads(r.read())["choices"][0]["message"]["content"] or ""
            break
        except Exception as e:
            detalhe = str(e)
            try:
                detalhe += " " + e.read().decode("utf-8", "ignore")[:300]   # corpo do erro HTTP do 9router
            except Exception:
                pass
            falhas.append(f"{modelo}: {detalhe}")
            if robo and _SINAL_COTA.search(detalhe):
                raise CotaDaIA(detalhe[:200])
    if conteudo is None:
        print("Ler edital: nenhum modelo respondeu:", falhas)
        raise HTTPException(502, "A IA não respondeu agora. Tente de novo em alguns minutos.")
    achado = re.search(r"\{.*\}", conteudo, re.S)
    try:
        return json.loads(achado.group(0)) if achado else {}
    except json.JSONDecodeError:
        raise HTTPException(502, "A IA respondeu num formato inesperado. Tente de novo.")


@rota.post("/api/admin/concursos/ler-edital")
def ler_edital(e: Edital, request: Request):
    """Lê o edital (link ou PDF) e devolve os campos preenchidos. Não grava nada."""
    _admin(request)
    if not e.url.strip() and not e.pdf_base64:
        raise HTTPException(400, "Cole o link do edital ou escolha o PDF.")
    return extrair_do_edital(e)


def arrumar_resumo(t: str) -> str:
    """Tira frase em que a IA fala do texto que recebeu e passa datas para DD/MM/AAAA."""
    frases = [f for f in re.split(r"(?<=[.!?])\s+(?=[A-ZÀ-Ú])", t) if not re.search(
        r"\b(trecho|texto|documento|edital) (fornecid|recebid|enviad|apresentad|disponibilizad)|\btrecho\b.{0,40}\bn[ãa]o\b", f, re.I)]
    return re.sub(r"\b(20\d{2})-(\d{2})-(\d{2})\b", r"\3/\2/\1", " ".join(frases))


def extrair_do_edital(e: Edital, robo: bool = False) -> dict:
    """Usado pelo botão do painel e pelo robô (robo_concursos.py)."""
    texto = _recortar(_texto_do_edital(e))
    if len(texto.strip()) < 300:
        raise HTTPException(400, "Não achei texto no edital (pode ser um PDF escaneado, só com imagem).")
    areas = consulta("select id, nome from areas order by nome")
    d = _perguntar_ia(texto, areas, robo=robo)
    ids = {a["id"] for a in areas}
    limpo = lambda v: "" if v is None else str(v).strip()
    datas = {k: (limpo(d.get(k))[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", limpo(d.get(k))) else None)
             for k in ("inscricoes_inicio", "inscricoes_fim", "isencao_fim", "prova_data")}
    cargos = [{"nome": limpo(c.get("nome")), "escolaridade": limpo(c.get("escolaridade")), "vagas": limpo(c.get("vagas")),
               "salario": limpo(c.get("salario"))} for c in (d.get("cargos") or []) if isinstance(c, dict) and limpo(c.get("nome"))]
    return {"orgao": limpo(d.get("orgao")), "banca": _banca(limpo(d.get("banca"))), "uf": limpo(d.get("uf")),
            "areas": [a for a in (d.get("areas") or []) if a in ids], **datas, "taxa": limpo(d.get("taxa")),
            "cidades": limpo(d.get("cidades")), "cargos": cargos[:80], "resumo": arrumar_resumo(limpo(d.get("resumo"))),
            "edital_url": e.url.strip() if e.url.strip().startswith("http") else "", "previsto": False, "origem": "ia"}
