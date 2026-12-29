"""Robô de concursos: todo dia, de madrugada, procura editais novos nas páginas oficiais das bancas.

Como funciona:
- Lê a lista de concursos de cada banca (só fontes oficiais; ver FONTES).
- O que ainda não foi visto (tabela concursos_vistos) tem o edital lido pela IA (concursos.extrair_do_edital)
  e entra em concursos (origem = 'robo'). Se passa na checagem automática (checagem()), já é publicado,
  com o aviso para o aluno conferir o edital; se não, fica "a conferir" (publicado = false).
- Concurso antigo (prova ou inscrições já passadas há tempo) só é marcado como visto, sem entrar na lista.
- Prioridade para a área Trabalhista (TRT, TST, MPT, Auditor-Fiscal do Trabalho), lidos primeiro.
- No máximo `limite` editais por rodada, para não gastar IA demais de uma vez; o resto fica para o dia seguinte.
- A IA (9router) é compartilhada com outras ferramentas: o robô usa um só modelo, manda texto enxuto, roda de
  madrugada e para a rodada no primeiro sinal de limite de uso (CotaDaIA), sem tentar de novo.
- No fim, se houver novidade ou se uma banca não puder ser lida, avisa o administrador principal por e-mail.
- Só roda onde há ROUTER9_API_KEY (no servidor). Configuração em conteudo.chave = 'robo_concursos'.
"""
import datetime
import json
import os
import re
import threading
import time
import urllib.request
from html import unescape
from urllib.parse import urljoin

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel

import documentos as docs_concurso
import retificacoes
from main import consulta, pool

rota = APIRouter()
FUSO = datetime.timezone(datetime.timedelta(hours=-3))
PADRAO = {"ativo": True, "hora": 3, "limite": 5}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
TRABALHISTA = re.compile(r"\b(TRT|TST|MPT|CSJT)\b|trabalho|AFT\b|auditor.fiscal", re.I)
# Seleções que não são concurso nem emprego público: não gastam leitura da IA.
NAO_CONCURSO = re.compile(r"mestrado|vestibular|resid[êe]ncia (m[ée]dica|multi|em [áa]rea)|\bprova AMB\b", re.I)
SELECAO_TEMPORARIA = re.compile(r"simplificad|aprendiz|est[áa]gio|tempor[áa]ri|resid[êe]ncia", re.I)
CONFERIR_TIPO = 40   # por rodada, quantos PDFs abrir só para ver o tipo
_rodando = threading.Lock()


def preparar_tabelas():
    with pool.connection() as c:
        c.execute("""create table if not exists concursos_vistos(
            fonte text not null,
            chave text not null,
            titulo text,
            pagina text,
            edital_url text,
            estado text not null default 'novo',
            concurso_id integer references concursos(id) on delete set null,
            tentativas integer not null default 0,
            erro text,
            visto_em timestamptz not null default now(),
            atualizado_em timestamptz not null default now(),
            primary key (fonte, chave))""")
        try:
            with c.transaction():
                c.execute("alter table concursos_vistos owner to concursos_app")
        except Exception:
            pass


def config() -> dict:
    linha = consulta("select valor from conteudo where chave = 'robo_concursos'")
    return {**PADRAO, **(linha[0]["valor"] if linha else {})}


def _salvar_config(valor: dict):
    consulta("""insert into conteudo(chave, valor, atualizado) values('robo_concursos', %s, now())
                on conflict (chave) do update set valor = excluded.valor, atualizado = now() returning chave""", (Jsonb(valor),))


# ---------- Leitura das páginas ----------
def _pegar(url: str, json_: bool = False):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9"})
    with urllib.request.urlopen(req, timeout=40) as r:
        dados = r.read(8 * 1024 * 1024)
    if json_:
        return json.loads(dados.decode("utf-8-sig"))
    try:
        return dados.decode("utf-8")
    except UnicodeDecodeError:
        return dados.decode("cp1252", errors="ignore")   # alguns sites de banca ainda usam latin-1


def _links(html: str, base: str) -> list[tuple[str, str]]:
    """(endereço, texto) de cada <a> da página."""
    saida = []
    for m in re.finditer(r'<a\s[^>]*href="([^"]+)"[^>]*>(.*?)</a>', html, re.S | re.I):
        texto = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", m.group(2)))).strip()
        href = unescape(m.group(1))
        janela = re.match(r"javascript:.*?'(https?://[^']+)'", href, re.I)   # Fundatec abre alguns PDFs por javascript
        saida.append((janela.group(1) if janela else urljoin(base, href), texto))
    return saida


def _escolher_edital(pdfs: list[tuple[str, str]]) -> str | None:
    """Entre os PDFs da página, o edital de abertura (ou o edital consolidado/retificado mais recente)."""
    ruins = re.compile(r"retifica|convoca|resultado|gabarito|homologa|recurso|isen|inscri|deferid|candidatos|local|estat|comunicado|extrato", re.I)
    def nota(par):
        u, t = par
        alvo = (t + " " + u.rsplit("/", 1)[-1]).lower()
        if re.search(r"impugna|respost|resultado|convoca|gabarito|homologa|deferi|prorroga|^\W*(\d{2}/\d{2}/\d{4})?\W*anexo", alvo):
            return 9
        if "abertura" in alvo:
            if re.search(r"atualizad|consolidad|retificado", alvo):
                return 0   # edital de abertura já com as retificações aplicadas
            return 2 if "retifica" in alvo else 1
        if re.search(r"edital", alvo) and ("retificado" in alvo or "consolidado" in alvo) and not re.search(r"resultado|convoca|gabarito", alvo):
            return 3
        if re.search(r"edital", alvo) and not ruins.search(alvo):
            return 4
        return 9
    melhores = sorted(pdfs, key=nota)
    return melhores[0][0] if melhores and nota(melhores[0]) < 9 else None


def _recente(html: str, dias: int = 120) -> bool:
    """A página tem alguma data dd/mm/aaaa dos últimos `dias` dias (ou futura)?"""
    limite = datetime.date.today() - datetime.timedelta(days=dias)
    for d, m, a in re.findall(r"\b(\d{2})/(\d{2})/(20\d{2})\b", html):
        try:
            if datetime.date(int(a), int(m), int(d)) >= limite:
                return True
        except ValueError:
            pass
    return False


def fonte_fcc() -> list[dict]:
    base = "https://www.concursosfcc.com.br/"
    html = _pegar(base)
    codigos = sorted(set(re.findall(r"concursos/([a-z0-9]+)/index\.html", html, re.I)))
    itens = []
    for cod in codigos:
        pagina = f"{base}concursos/{cod}/index.html"
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        titulo = re.search(r"<title>(.*?)</title>", h, re.S | re.I)
        titulo = re.sub(r"\s+", " ", unescape(titulo.group(1))).strip() if titulo else cod
        pdfs = [(u.split("file=")[-1], t) for u, t in _links(h, pagina) if ".pdf" in u.lower()]
        itens.append({"chave": cod, "titulo": titulo, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs})
        time.sleep(0.5)
    return itens


def fonte_fgv() -> list[dict]:
    base = "https://conhecimento.fgv.br/concursos"
    html = _pegar(base)
    slugs = sorted(set(re.findall(r'href="/concursos/([a-z0-9._-]+)"', html, re.I)) - {"nosso-portfolio"})
    itens = []
    for slug in slugs:
        pagina = f"{base}/{slug}"
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        # A lista da FGV mistura concursos de anos atrás: só segue os que têm alguma data nos últimos 4 meses ou adiante.
        if not _recente(h):
            itens.append({"chave": slug, "titulo": slug, "pagina": pagina, "edital": None, "antigo": True})
            continue
        titulo = re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S | re.I)
        titulo = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", titulo.group(1)))).strip() if titulo else slug
        pdfs = [(u, t) for u, t in _links(h, pagina) if u.lower().endswith(".pdf")]
        itens.append({"chave": slug, "titulo": titulo, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs})
        time.sleep(0.5)
    return itens


def fonte_cebraspe() -> list[dict]:
    api = "https://apis.cebraspe.org.br/cebraspe/eventos"
    fases = _pegar(api + "/tipo/concursos/", json_=True)
    ano = datetime.date.today().year
    itens = []
    for fase in fases:
        if fase.get("faseEvento") == "Encerrados":
            continue
        for ev in fase.get("eventos") or []:
            ident = ev.get("eventoURL")
            if not ident:
                continue
            if int(ev.get("eventoAno") or 0) < ano - 1:
                itens.append({"chave": ident, "titulo": ev.get("eventoNomeAbreviado") or ident, "pagina": "", "edital": None, "antigo": True})
                continue
            try:
                d = _pegar(f"{api}/{ident}", json_=True)
                d = d[0] if isinstance(d, list) else d
            except Exception:
                continue
            arquivos = d.get("arquivosEdital") or []
            if isinstance(arquivos, str):
                arquivos = []
            pdfs = []
            for a in arquivos:
                nome = a.get("nomeArquivo") or ""
                if not nome.lower().endswith(".pdf"):
                    continue
                url = (f"https://cdn.cebraspe.org.br/{nome}" if a.get("isGuid")
                       else f"https://cdn.cebraspe.org.br/concursos/{ident}/arquivos/{nome}")
                pdfs.append((url, a.get("descricaoArquivo") or ""))
            itens.append({"chave": ident, "titulo": ev.get("eventoNomeAbreviado") or ident,
                          "pagina": f"https://www.cebraspe.org.br/concursos/{ident}", "edital": _escolher_edital(pdfs), "docs": pdfs,
                          "aberto": fase.get("faseEvento") in ("Novos", "Inscrições Abertas")})
            time.sleep(0.5)
    return itens


def _titulo(h: str, tag: str = "h1") -> str:
    m = re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", h, re.S | re.I)
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", m.group(1)))).strip() if m else ""


def fonte_cesgranrio() -> list[dict]:
    """Lista em cesgranrio.org.br/concursos; os editais ficam no portal (lista pública de conteúdos do evento)."""
    base = "https://www.cesgranrio.org.br/concursos/"
    paginas = sorted(set(re.findall(r'https://www\.cesgranrio\.org\.br/concurso/[a-z0-9-]+/', _pegar(base))))
    itens = []
    for pagina in paginas:
        chave = pagina.rstrip("/").rsplit("/", 1)[-1]
        if "vestibular" in chave:
            continue
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        titulo = _titulo(h) or chave
        evento = re.search(r"concursos\.cesgranrio\.org\.br/portal/avaliacoes/(\d+)", h)
        pdfs = []
        if evento:
            try:
                dados = _pegar(f"https://concursos.cesgranrio.org.br/api/PortalEventoConteudos/publico/{evento.group(1)}", json_=True)
                for c in dados.get("data") or []:
                    pdfs += [(u, t) for u, t in _links(c.get("texto") or "", pagina) if ".pdf" in u.lower()]
            except Exception:
                pass
        else:
            pdfs = [(u, t) for u, t in _links(h, pagina) if ".pdf" in u.lower() and "wp-content" not in u]
        if not _recente(h) and not pdfs:
            itens.append({"chave": chave, "titulo": titulo, "pagina": pagina, "edital": None, "antigo": True})
            continue
        itens.append({"chave": chave, "titulo": titulo, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs})
        time.sleep(0.5)
    return itens


def fonte_quadrix() -> list[dict]:
    base = "https://quadrix.org.br/"
    paginas = sorted(set(re.findall(r'https://quadrix\.org\.br/concurso/\d+-[a-z0-9-]+', _pegar(base))))
    itens = []
    for pagina in paginas:
        chave = pagina.rsplit("/", 1)[-1].split("-", 1)[0]
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        pdfs = [(u, t) for u, t in _links(h, pagina) if u.lower().endswith(".pdf")]
        itens.append({"chave": chave, "titulo": _titulo(h) or pagina, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs,
                      **({"antigo": True} if not _recente(h) else {})})
        time.sleep(0.5)
    return itens


def fonte_ibfc() -> list[dict]:
    """concursos.ibfc.org.br: /index/1/ (abertos) e /index/3/ (em andamento)."""
    base = "https://concursos.ibfc.org.br"
    ids = set()
    for lista in ("/index/1/", "/index/3/"):
        ids |= set(re.findall(r"/informacoes/(\d+)/", _pegar(base + lista)))
    itens = []
    for i in sorted(ids, key=int):
        pagina = f"{base}/informacoes/{i}/"
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        texto = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", h)))
        nome = re.search(r"(?:Concurso P[úu]blico|Processo Seletivo[^0-9]{0,30}?)\s+(.{5,200}?)\s+Inscri[çc][õo]es de", texto)
        titulo = nome.group(1).strip() if nome else f"IBFC {i}"
        # Inscrições encerradas há mais de 6 meses: concurso antigo, não vale gastar IA.
        prazo = re.search(r"Inscri[çc][õo]es de (\d{2}/\d{2}/\d{4}) a (\d{2}/\d{2}/\d{4})", texto)
        fim = re.search(r"Inscri[çc][õo]es de \d{2}/\d{2}/\d{4} a (\d{2})/(\d{2})/(\d{4})", texto)
        if fim and datetime.date(int(fim.group(3)), int(fim.group(2)), int(fim.group(1))) < datetime.date.today() - datetime.timedelta(days=180):
            itens.append({"chave": i, "titulo": titulo, "pagina": pagina, "edital": None, "antigo": True})
            continue
        pdfs = [(u.split("pdf=")[-1], t) for u, t in _links(h, pagina) if ".pdf" in u.lower()]
        itens.append({"chave": i, "titulo": titulo, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs,
                      "datas": _datas_da_pagina(*prazo.groups()) if prazo else {},
                      **({"antigo": True} if not _recente(h) else {})})
        time.sleep(0.5)
    return itens


def _encerrado_ha_tempo(fim: str | None, dias: int = 180) -> bool:
    """Inscrições (dd/mm/aaaa) encerradas há mais de `dias` dias: concurso antigo, não vale gastar IA."""
    m = re.match(r"(\d{2})/(\d{2})/(\d{4})", fim or "")
    try:
        return bool(m) and datetime.date(int(m[3]), int(m[2]), int(m[1])) < datetime.date.today() - datetime.timedelta(days=dias)
    except ValueError:
        return False


def _datas_da_pagina(inicio: str | None, fim: str | None) -> dict:
    """Datas de inscrição que a própria banca informa na página (completam o que a IA não achar no PDF)."""
    saida = {}
    for campo, valor in (("inscricoes_inicio", inicio), ("inscricoes_fim", fim)):
        m = re.match(r"(\d{2})/(\d{2})/(\d{4})", valor or "")
        if m:
            saida[campo] = f"{m[3]}-{m[2]}-{m[1]}"
    return saida


def fonte_aocp() -> list[dict]:
    """Instituto AOCP: lista e publicações em JSON público. O servidor às vezes devolve 500; tenta de novo."""
    api = "https://link.institutoaocp.org.br/api/concursos"

    def ler(url):
        for vez in range(3):
            try:
                return _pegar(url, json_=True)
            except Exception:
                if vez == 2:
                    raise
                time.sleep(3)

    itens = []
    for c in ler(api):
        if c.get("status") not in ("SUBSCRIBE", "IN_PROGRESS"):
            continue
        item = {"chave": str(c["id"]), "titulo": c.get("nome") or str(c["id"]),
                "pagina": f"https://www.institutoaocp.org.br/concursos/{c['id']}", "edital": None,
                "datas": _datas_da_pagina(c.get("dataInicioInscricao"), c.get("dataInscricao"))}
        if _encerrado_ha_tempo(c.get("dataInscricao")):
            itens.append({**item, "antigo": True})
            continue
        try:
            d = ler(f"{api}/{c['id']}")
        except Exception:
            continue
        pubs = [(p.get("url") or "", p.get("nome") or "") for x in (d if isinstance(d, list) else [d]) for p in x.get("publicacoes") or []]
        pdfs = [(u, t) for u, t in pubs if ".pdf" in u.lower()]
        itens.append({**item, "edital": _escolher_edital(pdfs), "docs": pdfs})
        time.sleep(0.5)
    return itens


def fonte_fundatec() -> list[dict]:
    base = "https://www.fundatec.org.br/portal/concursos/"
    nomes = {}
    for lista in ("abertos", "proximos", "andamento"):
        for u, t in _links(_pegar(f"{base}concursos_{lista}.php"), base):
            m = re.search(r"index_concursos\.php\?concurso=(\d+)", u)
            if m and t:
                nomes.setdefault(m.group(1), t)
    itens = []
    for i, titulo in sorted(nomes.items(), key=lambda x: int(x[0])):
        pagina = f"{base}index_concursos.php?concurso={i}"
        try:
            h = _pegar(pagina)
        except Exception:
            continue
        texto = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", h)))
        ini = re.search(r"In[íi]cio Inscri[çc][õo]es:\s*(\d{2}/\d{2}/\d{4})", texto)
        fim = re.search(r"Fim Inscri[çc][õo]es:\s*(\d{2}/\d{2}/\d{4})", texto)
        if fim and _encerrado_ha_tempo(fim.group(1)):
            itens.append({"chave": i, "titulo": titulo, "pagina": pagina, "edital": None, "antigo": True})
            continue
        # O ?id= do link muda a cada visita: sem ele o endereço é fixo e não gera concurso repetido.
        pdfs = [(u.split("?")[0], t) for u, t in _links(h, pagina) if ".pdf" in u.lower()]
        itens.append({"chave": i, "titulo": titulo, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs,
                      "datas": _datas_da_pagina(ini and ini.group(1), fim and fim.group(1))})
        time.sleep(0.5)
    return itens


def fonte_consulplan() -> list[dict]:
    """Instituto Consulplan: a página lista abertos, em andamento e encerrados; só interessam os dois primeiros."""
    base = "https://www.institutoconsulplan.org.br"
    h = re.split(r"<h3[^>]*>\s*Encerrados", _pegar(base + "/Concursos"))[0]
    itens, vistos = [], set()
    for cartao in re.split(r'<div class="card custom-card', h)[1:]:
        titulo = _titulo(cartao, "h5")
        pagina = next((u for u, t in _links(cartao, base) if "Mais Informa" in t), None)
        if not pagina or pagina in vistos:
            continue
        vistos.add(pagina)
        try:
            d = _pegar(pagina)
        except Exception:
            continue
        pdfs = [(u, t) for u, t in _links(d, pagina) if u.lower().endswith(".pdf")]
        itens.append({"chave": pagina.split("/", 3)[-1], "titulo": titulo or pagina, "pagina": pagina, "edital": _escolher_edital(pdfs), "docs": pdfs,
                      **({"antigo": True} if not _recente(d) else {})})
        time.sleep(0.5)
    return itens


# Idecan e Vunesp ficam de fora: os sites bloqueiam leitura automática.
FONTES = {"FCC": fonte_fcc, "FGV": fonte_fgv, "Cebraspe": fonte_cebraspe,
          "Cesgranrio": fonte_cesgranrio, "Quadrix": fonte_quadrix, "IBFC": fonte_ibfc,
          "Instituto AOCP": fonte_aocp, "Fundatec": fonte_fundatec, "Consulplan": fonte_consulplan}


# Bancas em que os documentos estão no HTML da própria página do concurso.
PAGINA_SIMPLES = ("FCC", "FGV", "Quadrix", "IBFC", "Fundatec", "Consulplan")


def _completar_documentos(documentos: dict, fontes: dict):
    """Concurso publicado que não está mais (ou ainda) na lista da banca: lê a página dele direto, para não perder mudanças."""
    for c in retificacoes._acompanhados() + docs_concurso.acompanhados():
        par = (c["fonte"], c["chave"])
        if par in documentos or c["fonte"] not in PAGINA_SIMPLES or "erro" in fontes.get(c["fonte"], {"erro": 1}) or not c["pagina"]:
            continue
        try:
            documentos[par] = [(re.split(r"(?:file|pdf)=(?=http)", u)[-1].split("?")[0] if c["fonte"] != "Quadrix" else u, t)
                               for u, t in _links(_pegar(c["pagina"]), c["pagina"]) if ".pdf" in u.lower()]
            time.sleep(0.5)
        except Exception as e:
            print(f"[robo] página do concurso {c['id']}: {str(e)[:150]}", flush=True)


# ---------- Uma rodada ----------
def _antigo(d: dict) -> bool:
    hoje = datetime.date.today()
    def dia(k):
        try:
            return datetime.date.fromisoformat((d.get(k) or "")[:10])
        except ValueError:
            return None
    prova, fim = dia("prova_data"), dia("inscricoes_fim")
    if prova:
        return prova < hoje - datetime.timedelta(days=30)
    return bool(fim and fim < hoje - datetime.timedelta(days=60))


def checagem(d: dict) -> list[str]:
    """Problemas que impedem a publicação automática. Lista vazia = pode publicar sozinho."""
    hoje = datetime.date.today()
    def dia(k):
        try:
            return datetime.date.fromisoformat((d.get(k) or "")[:10])
        except ValueError:
            return None
    ini, fim, prova = dia("inscricoes_inicio"), dia("inscricoes_fim"), dia("prova_data")
    p = []
    if not (d.get("orgao") or "").strip():
        p.append("sem órgão")
    if not (d.get("banca") or "").strip():
        p.append("sem banca")
    if not [c for c in (d.get("cargos") or []) if (c.get("nome") or "").strip()]:
        p.append("nenhum cargo lido")
    if not prova and not fim:
        p.append("sem data de inscrição nem de prova")
    if prova and prova < hoje:
        p.append("prova já passou")
    if prova and prova > hoje + datetime.timedelta(days=730):
        p.append("data da prova estranha (mais de 2 anos)")
    if ini and fim and ini > fim:
        p.append("inscrição termina antes de começar")
    if fim and prova and fim > prova:
        p.append("inscrição termina depois da prova")
    if not (d.get("edital_url") or "").startswith("http"):
        p.append("sem link do edital")
    return p


def rodada(forcar: bool = False) -> dict:
    """Lê as fontes, registra o que é novo e lê até `limite` editais. Devolve o resumo."""
    from concursos import Edital, extrair_do_edital, _valores, _CAMPOS, ConcursoDados
    if not _rodando.acquire(blocking=False):
        return {"erro": "O robô já está rodando."}
    with pool.connection() as trava:
        if not trava.execute("select pg_try_advisory_lock(812605)").fetchone()["pg_try_advisory_lock"]:
            _rodando.release()
            return {"erro": "O robô já está rodando em outro processo."}
        try:
            return _rodada(Edital, extrair_do_edital, _valores, _CAMPOS, ConcursoDados)
        finally:
            trava.execute("select pg_advisory_unlock(812605)")
            _rodando.release()


def _rodada(Edital, extrair, _valores, _CAMPOS, ConcursoDados) -> dict:
    cfg = config()
    inicio = datetime.datetime.now(FUSO)
    resumo = {"inicio": inicio.isoformat(), "fontes": {}, "novos": [], "antigos": 0, "erros": []}
    datas_pagina, abertos, documentos = {}, set(), {}
    # 1) Listas das bancas
    for nome, fn in FONTES.items():
        try:
            itens = fn()
            if not itens:
                raise RuntimeError("nenhum concurso encontrado (a página pode ter mudado)")
            novos = 0
            for it in itens:
                datas_pagina[(nome, it["chave"])] = it.get("datas") or {}
                documentos[(nome, it["chave"])] = it.get("docs") or []
                if it.get("aberto"):
                    abertos.add((nome, it["chave"]))
                r = consulta("""insert into concursos_vistos(fonte, chave, titulo, pagina, edital_url, estado)
                    values(%s,%s,%s,%s,%s,%s) on conflict (fonte, chave) do update
                      set edital_url = coalesce(concursos_vistos.edital_url, excluded.edital_url),
                          estado = case when concursos_vistos.estado = 'sem_edital' and excluded.edital_url is not null
                                        then 'novo' else concursos_vistos.estado end
                    returning (xmax = 0) as inserido""",
                             (nome, it["chave"], it["titulo"][:300], it["pagina"], it["edital"],
                              "antigo" if it.get("antigo") or NAO_CONCURSO.search(it["titulo"]) else ("novo" if it["edital"] else "sem_edital")))
                novos += 1 if r and r[0]["inserido"] else 0
            resumo["fontes"][nome] = {"lidos": len(itens), "novos": novos}
        except Exception as e:
            resumo["fontes"][nome] = {"erro": str(e)[:300]}
            resumo["erros"].append(f"{nome}: {e}")
    # 2) Mudanças nos concursos já publicados (retificacoes.py): passam na frente e contam no mesmo limite do dia
    limite = int(cfg.get("limite", 5))
    resumo["retificacoes"] = []
    try:
        _completar_documentos(documentos, resumo["fontes"])
        retificacoes.registrar(documentos)
        resumo["documentos_novos"] = docs_concurso.registrar(documentos)
        lidas = retificacoes.ler_pendentes(limite, TRABALHISTA)
        resumo["retificacoes"] = lidas["itens"]
        limite -= lidas["lidas"]
        if lidas["cota"]:
            limite, resumo["parou_por_cota"] = 0, True
            resumo["erros"].append("A IA avisou limite de uso: parei a rodada para não atrapalhar as outras ferramentas. Continuo amanhã.")
    except Exception as e:
        resumo["erros"].append(f"Retificações: {str(e)[:300]}")
    # 3) Ler os editais pendentes: trabalhistas, depois inscrição aberta, depois sem data conhecida, por fim encerrados
    hoje = datetime.date.today().isoformat()
    def ordem(p):
        chave = (p["fonte"], p["chave"])
        fim = datas_pagina.get(chave, {}).get("inscricoes_fim")
        prazo = 0 if chave in abertos or (fim and fim >= hoje) else (2 if fim else 1)
        # Entre os abertos, o que fecha antes vem primeiro.
        return (1 if p["estado"] == "depois" else 0, 0 if TRABALHISTA.search(p["titulo"] or "") else 1, prazo, fim if prazo == 0 and fim else "9999")
    pendentes = consulta("""select fonte, chave, titulo, edital_url, estado from concursos_vistos
        where estado in ('novo', 'depois') and edital_url is not null and tentativas < 3 order by visto_em""")
    pendentes.sort(key=ordem)
    lidos = conferidos = 0
    fila = list(pendentes)
    while fila and lidos < limite:
        p = fila.pop(0)
        if consulta("select id from concursos where edital_url = %s", (p["edital_url"],)):
            consulta("update concursos_vistos set estado = 'ja_cadastrado', atualizado_em = now() where fonte = %s and chave = %s returning chave",
                     (p["fonte"], p["chave"]))
            continue
        # Residência e vaga temporária vão para o fim da fila, sem gastar leitura da IA. Só abre o começo do PDF.
        if p["estado"] == "novo" and conferidos < CONFERIR_TIPO:
            conferidos += 1
            try:
                from concursos import comeco_do_edital, tipo_da_selecao
                outro = SELECAO_TEMPORARIA.search(p["titulo"] or "") or tipo_da_selecao(comeco_do_edital(p["edital_url"])) != "concurso"
            except Exception:
                outro = False   # a leitura completa, logo abaixo, registra o erro
            if outro:
                consulta("update concursos_vistos set estado = 'depois', atualizado_em = now() where fonte = %s and chave = %s returning chave",
                         (p["fonte"], p["chave"]))
                p["estado"] = "depois"
                resumo["depois"] = resumo.get("depois", 0) + 1
                fila.append(p)
                continue
        lidos += 1
        try:
            d = extrair(Edital(url=p["edital_url"]), robo=True)
            for campo, valor in datas_pagina.get((p["fonte"], p["chave"]), {}).items():
                d[campo] = d.get(campo) or valor
            if _antigo(d):
                consulta("update concursos_vistos set estado = 'antigo', atualizado_em = now() where fonte = %s and chave = %s returning chave",
                         (p["fonte"], p["chave"]))
                resumo["antigos"] += 1
                continue
            problemas = checagem(d)
            d["origem"], d["publicado"] = "robo", not problemas
            if not d.get("orgao"):
                d["orgao"] = p["titulo"] or p["chave"]
            if not d.get("banca"):
                d["banca"] = p["fonte"]
            marcas = ", ".join(["%s"] * 16)
            novo = consulta(f"insert into concursos({_CAMPOS}) values({marcas}) returning id, orgao, banca",
                            _valores(ConcursoDados(**d)))[0]
            consulta("""update concursos_vistos set estado = 'lido', concurso_id = %s, erro = null, atualizado_em = now()
                        where fonte = %s and chave = %s returning chave""", (novo["id"], p["fonte"], p["chave"]))
            resumo["novos"].append({"id": novo["id"], "orgao": novo["orgao"], "banca": novo["banca"],
                                    "publicado": not problemas, "problemas": problemas,
                                    "trabalhista": bool(TRABALHISTA.search((p["titulo"] or "") + " " + novo["orgao"]))})
        except Exception as e:
            if type(e).__name__ == "CotaDaIA":
                resumo["erros"].append("A IA avisou limite de uso: parei a rodada para não atrapalhar as outras ferramentas. Continuo amanhã.")
                resumo["parou_por_cota"] = True
                break
            detalhe = getattr(e, "detail", None) or str(e)
            consulta("""update concursos_vistos set tentativas = tentativas + 1, erro = %s, atualizado_em = now(),
                        estado = case when tentativas + 1 >= 3 then 'erro' else estado end
                        where fonte = %s and chave = %s returning chave""", (str(detalhe)[:300], p["fonte"], p["chave"]))
    resumo["pendentes"] = len(fila)
    resumo["fim"] = datetime.datetime.now(FUSO).isoformat()
    _salvar_config({**cfg, "ultima": resumo})
    print(f"[robo] {len(resumo['novos'])} novos, {resumo['antigos']} antigos, erros: {resumo['erros']}", flush=True)
    if resumo["novos"] or resumo["erros"] or resumo["retificacoes"]:
        _avisar(resumo)
    return resumo


def _avisar(resumo: dict):
    para = os.environ.get("ADMIN_PRINCIPAL", "").strip()
    if not para:
        return
    try:
        from contas import _enviar_email
        from html import escape
        site = (os.environ.get("SITE_URL") or "").rstrip("/")
        novos = sorted(resumo["novos"], key=lambda n: not n["trabalhista"])
        linha = lambda n: f'<li>{"⭐ " if n["trabalhista"] else ""}{escape(n["orgao"])} ({escape(n["banca"] or "")})' + \
            (f' <span style="color:#b45309">— {escape(", ".join(n.get("problemas") or []))}</span>' if n.get("problemas") else "") + "</li>"
        pub = [n for n in novos if n.get("publicado")]
        conf = [n for n in novos if not n.get("publicado")]
        itens = ((f'<p style="font-size:13px;font-weight:bold;color:#047857">Publicados no site (passaram na checagem):</p><ul>{"".join(map(linha, pub))}</ul>' if pub else "") +
                 (f'<p style="font-size:13px;font-weight:bold;color:#b45309">Esperando você conferir:</p><ul>{"".join(map(linha, conf))}</ul>' if conf else ""))
        erros = "".join(f"<li>{escape(e)}</li>" for e in resumo["erros"])
        mudou = resumo.get("retificacoes") or []
        if mudou:
            rot = {"suspensao": "CONCURSO SUSPENSO", "cancelamento": "CONCURSO CANCELADO", "retomada": "Concurso retomado"}
            detalhe = lambda m: ", ".join(x for x in (rot.get(m.get("tipo")), m.get("motivo") or m.get("resumo") or m.get("titulo")) if x)
            linha_m = lambda m: f"<li><b>{escape(m['orgao'])}</b>: {escape(detalhe(m))}</li>"
            for estado, rotulo, cor in (("lida", "Editais que mudaram (já atualizado no site):", "#047857"), ("conferir", "Mudanças esperando você conferir:", "#b45309")):
                parte = [m for m in mudou if m["estado"] == estado]
                if parte:
                    itens += f'<p style="font-size:13px;font-weight:bold;color:{cor}">{rotulo}</p><ul>{"".join(map(linha_m, parte))}</ul>'
        extra = (f'<div style="font-size:14px;line-height:1.6;color:#0f1a45">{itens}</div>' if itens else "") + \
                (f'<p style="font-size:13px;color:#b91c1c">Não consegui ler:</p><ul style="font-size:13px;color:#b91c1c">{erros}</ul>' if erros else "")
        n = len(novos)
        assunto = (f"Concursos: {len(pub)} publicado(s), {len(conf)} para conferir" if n else "Robô de concursos: uma banca não foi lida")
        texto = ("O robô achou editais novos nas páginas oficiais das bancas. Os que passaram na checagem automática já estão no site, "
                 "com o aviso para o aluno conferir o edital; os outros estão em <b>A conferir</b>." if n else "Alguma página de banca não pôde ser lida hoje.")
        if mudou:
            assunto = f"{assunto}, {len(mudou)} edital(is) com mudança" if n else f"Concursos: {len(mudou)} edital(is) com mudança"
            if not n:
                texto = "O robô achou mudanças nos editais de concursos que estão no site."
        _enviar_email(para, None, assunto, assunto, texto, "Abrir o painel", site + "/admin.html",
                      aviso="Aviso automático do robô de concursos.", extra_html=extra)
    except Exception as e:
        print("[robo] falha ao avisar por e-mail:", e, flush=True)


# ---------- Laço diário ----------
def _laco():
    time.sleep(120)
    while True:
        try:
            cfg = config()
            agora = datetime.datetime.now(FUSO)
            ultima = (cfg.get("ultima") or {}).get("inicio", "")[:10]
            if cfg.get("ativo") and agora.hour >= int(cfg.get("hora", 3)) and ultima != agora.date().isoformat():
                rodada()
        except Exception as e:
            print("[robo] erro na rodada:", e, flush=True)
        time.sleep(900)


def iniciar():
    if os.environ.get("ROUTER9_API_KEY", "").strip():
        threading.Thread(target=_laco, daemon=True, name="robo-concursos").start()


# ---------- Painel ----------
class ConfigRobo(BaseModel):
    ativo: bool = True
    hora: int = 3
    limite: int = 5


def _admin(request: Request):
    from admin import exigir_admin
    return exigir_admin(request)


@rota.get("/api/admin/robo-concursos")
def ver_robo(request: Request):
    _admin(request)
    cfg = config()
    contagem = consulta("select fonte, estado, count(*)::int as n from concursos_vistos group by 1, 2 order by 1, 2")
    erros = consulta("""select fonte, titulo, pagina, erro from concursos_vistos where estado = 'erro' or (erro is not null and estado = 'novo')
                        order by atualizado_em desc limit 10""")
    return {"config": {k: cfg[k] for k in ("ativo", "hora", "limite")}, "ultima": cfg.get("ultima"),
            "contagem": contagem, "erros": erros, "rodando": _rodando.locked(),
            "pode_rodar": bool(os.environ.get("ROUTER9_API_KEY", "").strip())}


@rota.put("/api/admin/robo-concursos")
def salvar_robo(corpo: ConfigRobo, request: Request):
    _admin(request)
    cfg = config()
    _salvar_config({**cfg, "ativo": corpo.ativo, "hora": max(0, min(23, corpo.hora)), "limite": max(1, min(30, corpo.limite))})
    return {"ok": True}


@rota.post("/api/admin/robo-concursos/rodar")
def rodar_agora(request: Request):
    _admin(request)
    if _rodando.locked():
        return {"ok": False, "mensagem": "O robô já está rodando."}
    threading.Thread(target=rodada, daemon=True, name="robo-concursos-agora").start()
    return {"ok": True, "mensagem": "Robô iniciado. Leva alguns minutos; atualize a página depois."}
