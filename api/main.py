"""API do Ensino Plus Concursos.

Intermediária entre a página e o banco `concursos`. A senha do banco fica só aqui
no servidor; a página nunca recebe o gabarito antes de o aluno responder.

Configuração (variáveis de ambiente):
  DATABASE_URL  URL do Postgres apontando para o banco `concursos` (obrigatória).
  CORS_ORIGINS  domínios liberados, separados por vírgula (padrão: *).
"""
import os
import random
import time
from collections import defaultdict, deque

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from pydantic import BaseModel


def _url_banco() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("Defina a variável de ambiente DATABASE_URL (URL do Postgres do banco concursos)")
    return url


pool = ConnectionPool(_url_banco(), min_size=1, max_size=5, kwargs={"row_factory": dict_row}, open=True)

SITE_DIR = os.environ.get("SITE_DIR")  # publicado: a API também serve a página (um só serviço)
app = FastAPI(title="Ensino Plus Concursos API", version="0.1.0",
              docs_url=None if SITE_DIR else "/docs", redoc_url=None, openapi_url=None if SITE_DIR else "/openapi.json")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("CORS_ORIGINS", "" if SITE_DIR else "*").split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["*"],
)

# Envia páginas, scripts e questões compactados (cerca de 4 vezes menores): faz diferença no celular.
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Limite simples por IP: impede baixar o banco inteiro (exigência dos termos da QAPI).
LIMITE_POR_MINUTO = int(os.environ.get("LIMITE_POR_MINUTO", "60"))
_acessos: dict[str, deque] = defaultdict(deque)


@app.middleware("http")
async def limitar(request: Request, call_next):
    caminho = request.url.path
    # Só as chamadas de dados contam: a página em si (scripts, fontes, ícones) faz ~25 pedidos a cada abertura e,
    # contando tudo, quem recarregava 2 ou 3 vezes, ou alunos na mesma rede, eram bloqueados com a página em branco.
    if not caminho.startswith(("/api/", "/oauth/")) or caminho == "/api/asaas/aviso":   # avisos do Asaas têm senha própria; o MCP limita por conta
        return await call_next(request)
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()
    agora = time.time()
    fila = _acessos[ip]
    while fila and agora - fila[0] > 60:
        fila.popleft()
    if len(fila) >= LIMITE_POR_MINUTO:
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail": "Muitas requisições. Aguarde um minuto."}, status_code=429)
    fila.append(agora)
    return await call_next(request)


def consulta(sql: str, params=()):
    with pool.connection() as c:
        return c.execute(sql, params).fetchall()


# Regra de acesso (administração > Textos da página > Acesso), guardada por 10 segundos:
#   login_obrigatorio  exige conta para estudar. Sem a chave no banco, o padrão é exigir (mais seguro).
#   cobranca_ativa     conta nova usa tudo por `teste_dias`; depois, só com plano pago. Exige login também.
_cache_acesso = [0.0, {}]


def regra_de_acesso() -> dict:
    agora = time.time()
    if agora - _cache_acesso[0] > 10:
        try:
            linha = consulta("select valor from conteudo where chave = 'acesso'")
            v = linha[0]["valor"] if linha else {}
            cobrar = v.get("cobranca_ativa") is True
            _cache_acesso[1] = {"cobranca_ativa": cobrar, "teste_dias": int(v.get("teste_dias", 2)),
                                "cobranca_desde": v.get("cobranca_desde"), "teste_cartao_dias": int(v.get("teste_cartao_dias", 30)),
                                "login_obrigatorio": cobrar or v.get("login_obrigatorio", True) is not False}
        except Exception:
            if not _cache_acesso[1]:   # banco fora do ar logo na partida; depois disso vale a última regra lida
                return {"cobranca_ativa": False, "teste_dias": 2, "cobranca_desde": None, "login_obrigatorio": True, "teste_cartao_dias": 0}
        _cache_acesso[0] = agora
    return _cache_acesso[1]


def situacao_acesso(u: dict) -> dict:
    """O aluno pode estudar? motivo: livre (cobrança desligada) | admin | plano | teste | encerrado | bloqueado."""
    regra = regra_de_acesso()
    if not regra["cobranca_ativa"]:
        return {"liberado": True, "motivo": "livre", "teste_ate": None}
    expirar_planos(u["id"])
    principal = os.environ.get("ADMIN_PRINCIPAL", "").strip().lower()
    if (principal and (u.get("email") or "").lower() == principal) or consulta("select 1 from admins where id = %s", (u["id"],)):
        return {"liberado": True, "motivo": "admin", "teste_ate": None}
    # O teste conta do primeiro acesso, ou do dia em que a cobrança foi ligada, para quem já tinha conta antes.
    linha = consulta("""select plano, greatest(primeiro_acesso, %s::timestamptz) + %s * interval '1 day' as teste_ate
                        from alunos where id = %s""", (regra["cobranca_desde"], regra["teste_dias"], u["id"]))
    if not linha:
        return {"liberado": True, "motivo": "teste", "teste_ate": None}   # a conta ainda está sendo registrada
    a = linha[0]
    if a["plano"] == "bloqueado":
        return {"liberado": False, "motivo": "bloqueado", "teste_ate": None}
    if a["plano"] in ("mensal", "anual"):
        return {"liberado": True, "motivo": "plano", "teste_ate": None}
    ativo = a["teste_ate"].timestamp() > time.time()
    return {"liberado": ativo, "motivo": "teste" if ativo else "encerrado", "teste_ate": a["teste_ate"]}


def exigir_acesso(request: Request):
    """Usada em tudo que é conteúdo de estudo."""
    regra = regra_de_acesso()
    if not regra["login_obrigatorio"]:
        return
    u = usuario_do_token(request)
    if not regra["cobranca_ativa"]:
        return
    s = situacao_acesso(u)
    if s["motivo"] == "bloqueado":
        raise HTTPException(403, "Sua conta está bloqueada. Fale com a equipe Ensino Plus.")
    if not s["liberado"]:
        raise HTTPException(402, "Seu teste grátis terminou. Assine um plano para continuar estudando.")


@app.get("/api/saude")
def saude():
    consulta("select 1")
    return {"ok": True}


@app.get("/api/areas")
def areas():
    # so_materias: a área mostra só as matérias dela, sem as básicas (ex.: área só de Língua Portuguesa).
    return consulta("select id, nome, icone, cor, descricao, cargos, materias, so_materias from areas order by nome")


@app.get("/api/materias")
def materias():
    # total_questoes: quantas questões a matéria tem no banco (a página usa para mostrar "56 de 564").
    return consulta("""select m.id, m.nome, m.comum, m.topicos,
                              (select count(*) from questoes q where q.materia = m.id)::int as total_questoes
                       from materias m order by m.comum desc, m.nome""")


@app.get("/api/questoes")
def questoes(
    request: Request,
    materia: str | None = None,
    area: str | None = None,
    limite: int = Query(10, ge=1, le=100),
    excluir: str | None = Query(None, description="ids já vistos, separados por vírgula"),
    pagina: int | None = Query(None, ge=0, description="carga em páginas (pagina*limite é o ponto de partida)"),
    inicio: int | None = Query(None, ge=0, description="ponto de partida exato; tem prioridade sobre pagina"),
    semente: str = Query("", max_length=40, description="muda o sorteio; com a mesma semente a ordem se repete"),
):
    """Devolve questões SEM gabarito e SEM comentário. Só para quem fez login (protege o banco de cópia anônima).

    Sem `pagina` nem `inicio`: sorteia até 20 questões (modo antigo, com `excluir`).
    Com `pagina` ou `inicio`: devolve até `limite` (máx. 100) questões a partir daquele ponto, numa ordem que se repete
    para a mesma `semente` e que alterna entre as matérias (1ª de cada matéria, 2ª de cada, ...). Assim a página
    carrega a área em lotes e nunca depende de mandar a lista das já recebidas na URL (o modo antigo não funciona
    com milhares de questões, pois `excluir` aceita só 500 códigos)."""
    exigir_acesso(request)
    em_lotes = pagina is not None or inicio is not None
    if not em_lotes:
        limite = min(limite, 20)
    filtros, params = [], []
    if materia:
        filtros.append("q.materia = %s")
        params.append(materia)
    if area:
        filtros.append("""(q.materia = any((select materias from areas where id = %s)::text[])
                          or (m.comum and not coalesce((select so_materias from areas where id = %s), false)))""")
        params += [area, area]
    if excluir:
        ids = [i for i in excluir.split(",") if i][:500]
        filtros.append("not (q.id = any(%s))")
        params.append(ids)
    where = ("where " + " and ".join(filtros)) if filtros else ""
    campos = """q.id, q.materia, m.nome as materia_nome, q.enunciado, q.alternativas, q.fonte, q.origem, q.topico,
                t.titulo as texto_titulo, t.texto as texto_base, t.fonte as texto_fonte,
                exists(select 1 from reportes r where r.questao = q.id and r.status = 'aberto') as em_analise"""
    origem = """from questoes q join materias m on m.id = q.materia
                left join textos_base t on t.codigo = q.texto"""
    if em_lotes:
        ponto = inicio if inicio is not None else pagina * limite
        linhas = consulta(
            f"""select * from (
                    select {campos}, row_number() over (partition by q.materia order by md5(q.id || %s)) as rn
                    {origem} {where}
                ) x order by x.rn, md5(x.materia || %s), x.id limit %s offset %s""",
            (semente, *params, semente, limite, ponto),
        )
        for linha in linhas:
            linha.pop("rn", None)
    else:
        linhas = consulta(
            f"""select {campos} {origem} {where} order by random() limit %s""",
            (*params, limite),
        )
    total = consulta(
        f"select count(*) as n from questoes q join materias m on m.id = q.materia {where}", params
    )[0]["n"]
    return {"total": total, "questoes": linhas}


# ---------- FILTROS DO CADERNO (tópico, banca, órgão, ano, cargo, tipo) ----------
# Bancas e cargos vêm escritos de jeitos diferentes (CESPE e CEBRASPE, "Advogado(a)" e "Advogado"): o filtro junta.
SQL_BANCA = """(case when coalesce(q.origem->>'banca', '') = '' then null
    when upper(q.origem->>'banca') in ('CESPE', 'CEBRASPE') or q.origem->>'banca' ilike 'cespe/%%' then 'Cebraspe'
    when q.origem->>'banca' ilike 'fgv%%' then 'FGV'
    when q.origem->>'banca' = 'FCC' or q.origem->>'banca' ilike 'funda__o carlos chagas' then 'FCC'
    when q.origem->>'banca' ilike '%%cesgranrio%%' then 'Cesgranrio'
    when q.origem->>'banca' ilike '%%consulplan%%' then 'Consulplan'
    when q.origem->>'banca' in ('IV/UFG', 'Instituto Verbena UFG') then 'Instituto Verbena (UFG)'
    when q.origem->>'banca' ilike 'uno%%chapec%%' or q.origem->>'banca' ilike 'unochapec%%' then 'Unochapecó'
    else q.origem->>'banca' end)"""
SQL_CARGO = r"""nullif(trim(regexp_replace(regexp_replace(coalesce(q.origem->>'cargo', ''), '\((a|as|o|os)\)', '', 'g'), '\s+', ' ', 'g')), '')"""
SQL_ORGAO = "nullif(trim(coalesce(q.origem->>'orgao', '')), '')"
SQL_ASSUNTO = "nullif(trim(coalesce(q.origem->>'assunto', '')), '')"
SQL_ANO = r"(case when q.origem->>'ano' ~ '^[0-9]{4}$' then q.origem->>'ano' end)"
SQL_CERTO_ERRADO = "((select count(*) from jsonb_object_keys(q.alternativas)) = 2)"
SQL_AREA = """(q.materia = any((select materias from areas where id = %s)::text[])
              or (m.comum and not coalesce((select so_materias from areas where id = %s), false)))"""


@app.get("/api/questoes/filtros")
def opcoes_de_filtro(request: Request, area: str):
    """Opções de cada filtro, com quantas questões da área cada uma tem."""
    exigir_acesso(request)
    base = f"from questoes q join materias m on m.id = q.materia where {SQL_AREA}"
    p = (area, area)
    def contar(expr, ordem="n desc, v"):
        return consulta(f"select v, count(*)::int as n from (select {expr} as v {base}) x where v is not null group by v order by {ordem}", p)
    tipos = consulta(f"select {SQL_CERTO_ERRADO} as ce, count(*)::int as n {base} group by 1", p)
    # Tópicos do edital: na ordem da matéria (como o aluno estuda), com a matéria junto.
    tops = consulta(f"select q.materia as m, q.topico as v, count(*)::int as n {base} and q.topico is not null group by 1, 2", p)
    da_area = (consulta("select materias from areas where id = %s", (area,)) or [{"materias": []}])[0]["materias"] or []
    ordem = {x["id"]: ((da_area.index(x["id"]) if x["id"] in da_area else 100 + i), x["topicos"] or [])
             for i, x in enumerate(consulta("select id, topicos from materias order by nome"))}
    def posicao(t):
        i, lista = ordem.get(t["m"], (999, []))
        return (i, lista.index(t["v"]) if t["v"] in lista else 999)
    return {
        "topicos": sorted(tops, key=posicao),
        "bancas": contar(SQL_BANCA), "orgaos": contar(SQL_ORGAO), "cargos": contar(SQL_CARGO),
        "assuntos": contar(SQL_ASSUNTO), "anos": contar(SQL_ANO, "v desc"),
        "tipos": {("ce" if t["ce"] else "me"): t["n"] for t in tipos},
    }


# ---------- MAPA DE CALOR: quantas questões de cada matéria/tópico cada banca tem ----------
@app.get("/api/questoes/mapa")
def mapa_de_calor(request: Request, area: str, desde: int | None = None):
    """Contagem por matéria, tópico e banca (só questões com banca). A tela calcula as porcentagens."""
    exigir_acesso(request)
    filtro_ano = f" and {SQL_ANO}::int >= %s" if desde else ""
    p = (area, area) + ((desde,) if desde else ())
    linhas = consulta(f"""select q.materia as m, q.topico as t, b, count(*)::int as n
        from (select q.*, {SQL_BANCA} as b from questoes q) q join materias m on m.id = q.materia
        where {SQL_AREA}{filtro_ano} and b is not null group by 1, 2, 3""", p)
    return {"celulas": linhas}


# ---------- ESTATÍSTICAS DO ALUNO: tópico e banca das questões que ele respondeu ----------
class IdsQuestoes(BaseModel):
    ids: list[str] = []


@app.post("/api/questoes/info")
def info_das_questoes(request: Request, corpo: IdsQuestoes):
    """Para cada questão: matéria, tópico e banca (sem gabarito). Usado nas estatísticas."""
    exigir_acesso(request)
    ids = list(dict.fromkeys(corpo.ids))[:6000]
    if not ids:
        return {"questoes": {}}
    linhas = consulta(f"select q.id, q.materia as m, q.topico as t, {SQL_BANCA} as b from questoes q where q.id = any(%s)", (ids,))
    return {"questoes": {x["id"]: {"m": x["m"], "t": x["t"], "b": x["b"]} for x in linhas}}


class Busca(BaseModel):
    area: str
    materias: list[str] = []
    bancas: list[str] = []
    orgaos: list[str] = []
    cargos: list[str] = []
    assuntos: list[str] = []
    topicos: list[str] = []
    ano_de: int | None = None
    ano_ate: int | None = None
    tipo: str | None = None              # "ce" (certo ou errado) ou "me" (múltipla escolha)
    excluir: list[str] = []              # "não resolvidas": as já respondidas
    somente: list[str] | None = None     # "errei", "acertei", "favoritas"
    limite: int = 100
    inicio: int = 0
    semente: str = ""


@app.post("/api/questoes/busca")
def buscar_questoes(corpo: Busca, request: Request):
    """Como /api/questoes em lotes, mas com os filtros do Caderno. Também SEM gabarito."""
    exigir_acesso(request)
    # Com uma matéria escolhida no filtro, vale qualquer matéria do site (não só as da área do aluno).
    filtros, params = ([], []) if corpo.materias else ([SQL_AREA], [corpo.area, corpo.area])
    for expr, valores in ((("q.materia"), corpo.materias), (SQL_BANCA, corpo.bancas), (SQL_ORGAO, corpo.orgaos),
                          (SQL_CARGO, corpo.cargos), (SQL_ASSUNTO, corpo.assuntos),
                          ("q.topico", corpo.topicos)):
        if valores:
            filtros.append(f"{expr} = any(%s)")
            params.append(valores[:300])
    if corpo.ano_de:
        filtros.append(f"{SQL_ANO}::int >= %s")
        params.append(corpo.ano_de)
    if corpo.ano_ate:
        filtros.append(f"{SQL_ANO}::int <= %s")
        params.append(corpo.ano_ate)
    if corpo.tipo in ("ce", "me"):
        filtros.append(SQL_CERTO_ERRADO if corpo.tipo == "ce" else f"not {SQL_CERTO_ERRADO}")
    if corpo.excluir:
        filtros.append("not (q.id = any(%s))")
        params.append(corpo.excluir[:5000])
    if corpo.somente is not None:
        filtros.append("q.id = any(%s)")
        params.append(corpo.somente[:5000])
    where = " and ".join(filtros)
    origem = """from questoes q join materias m on m.id = q.materia
                left join textos_base t on t.codigo = q.texto"""
    campos = """q.id, q.materia, m.nome as materia_nome, q.enunciado, q.alternativas, q.fonte, q.origem, q.topico,
                t.titulo as texto_titulo, t.texto as texto_base, t.fonte as texto_fonte,
                exists(select 1 from reportes r where r.questao = q.id and r.status = 'aberto') as em_analise"""
    limite = max(1, min(corpo.limite, 100))
    linhas = consulta(
        f"""select * from (
                select {campos}, row_number() over (partition by q.materia order by md5(q.id || %s)) as rn
                {origem} where {where}
            ) x order by x.rn, md5(x.materia || %s), x.id limit %s offset %s""",
        (corpo.semente, *params, corpo.semente, limite, max(0, corpo.inicio)),
    )
    for linha in linhas:
        linha.pop("rn", None)
    resposta = {"questoes": linhas}
    if corpo.inicio == 0:   # total e total por matéria só na primeira página (a página usa para "Carregadas X de Y")
        por = consulta(f"select q.materia, count(*)::int as n from questoes q join materias m on m.id = q.materia where {where} group by 1", params)
        resposta["por_materia"] = {r["materia"]: r["n"] for r in por}
        resposta["total"] = sum(resposta["por_materia"].values())
    return resposta


class Pacote(BaseModel):
    materias: list[str]
    quantidade: int = 50
    excluir: list[str] = []          # já respondidas (para "só as que ainda não fiz")
    somente: list[str] | None = None  # só estas (para "só as que errei")


PACOTE_MAXIMO = 200        # por download
PACOTE_POR_DIA = 600       # por conta, somando os downloads do dia (termos da QAPI: nada de baixar o banco todo)
_baixadas_no_dia: dict[str, tuple[str, int]] = {}


@app.post("/api/questoes/pacote")
def pacote_de_questoes(corpo: Pacote, request: Request):
    """Pacote para estudar sem internet: vem COM gabarito, porque a correção acontece no aparelho.
    O pacote fica guardado dentro do site (não vira arquivo) e há limite por download e por dia."""
    exigir_acesso(request)
    try:
        dono = usuario_do_token(request)["id"]
    except HTTPException:
        dono = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()
    materias = [m for m in corpo.materias if m][:40]
    if not materias:
        raise HTTPException(400, "Escolha pelo menos uma matéria.")
    hoje_ = time.strftime("%Y-%m-%d")
    dia, usadas = _baixadas_no_dia.get(dono, (hoje_, 0))
    if dia != hoje_:
        usadas = 0
    quantidade = max(1, min(corpo.quantidade, PACOTE_MAXIMO, PACOTE_POR_DIA - usadas))
    if usadas >= PACOTE_POR_DIA:
        raise HTTPException(429, f"Você já baixou {PACOTE_POR_DIA} questões hoje. Amanhã dá para baixar mais.")
    filtros, params = ["q.materia = any(%s)"], [materias]
    if corpo.excluir:
        filtros.append("not (q.id = any(%s))")
        params.append(corpo.excluir[:5000])
    if corpo.somente is not None:
        filtros.append("q.id = any(%s)")
        params.append(corpo.somente[:5000])
    linhas = consulta(
        f"""select q.id, q.materia, m.nome as materia_nome, q.enunciado, q.alternativas, q.fonte, q.origem, q.topico,
                   trim(q.correta) as correta, case when q.fonte = 'QAPI' then '' else coalesce(q.comentario, '') end as comentario,
                   t.titulo as texto_titulo, t.texto as texto_base, t.fonte as texto_fonte
            from questoes q join materias m on m.id = q.materia left join textos_base t on t.codigo = q.texto
            where {" and ".join(filtros)} order by random() limit %s""",
        (*params, quantidade),
    )
    _baixadas_no_dia[dono] = (hoje_, usadas + len(linhas))
    return {"questoes": linhas, "restam_hoje": PACOTE_POR_DIA - usadas - len(linhas)}


class Resposta(BaseModel):
    resposta: str


@app.post("/api/questoes/{qid}/responder")
def responder(qid: str, corpo: Resposta, request: Request):
    exigir_acesso(request)
    linhas = consulta("select correta, comentario, alternativas, fonte from questoes where id = %s", (qid,))
    if not linhas:
        raise HTTPException(404, "Questão não encontrada")
    q = linhas[0]
    letra = corpo.resposta.strip().upper()[:1]
    if letra not in q["alternativas"]:
        raise HTTPException(400, "Alternativa inválida")
    # Os comentários que vieram da QAPI não são confiáveis (citam súmulas e artigos errados): ficam no banco, mas não
    # vão para o aluno. No lugar deles, a página mostra os comentários dos alunos (comentarios.py).
    comentario = "" if q["fonte"] == "QAPI" else q["comentario"]
    return {"acertou": letra == q["correta"].strip(), "correta": q["correta"].strip(), "comentario": comentario}


# ---------- LOGIN (contas próprias do Concursos; rotas em contas.py) ----------
SESSAO_DIAS = 30


def token_hash(bruto: str) -> str:
    """No banco fica só o hash do código de sessão ou do link, nunca o código em si."""
    import hashlib
    return hashlib.sha256(bruto.encode()).hexdigest()


def sessao_do_pedido(request: Request) -> dict:
    cab = request.headers.get("authorization", "")
    if not cab.lower().startswith("bearer "):
        raise HTTPException(401, "Faça login")
    linha = consulta("""select s.token, s.conta_id, c.email, c.nome, c.confirmado_em from sessoes s join contas c on c.id = s.conta_id
                        where s.token = %s and s.expira_em > now()""", (token_hash(cab[7:].strip()),))
    if not linha:
        raise HTTPException(401, "Login expirado. Entre de novo.")
    return linha[0]


def usuario_do_token(request: Request) -> dict:
    """Confere a sessão e devolve o usuário (mesmo formato usado pelo resto da API)."""
    s = sessao_do_pedido(request)
    return {"id": str(s["conta_id"]), "email": s["email"], "email_confirmed_at": s["confirmado_em"],
            "user_metadata": {"full_name": s["nome"]}}


TOLERANCIA_DIAS = 3  # assinatura que renova sozinha: dias extras enquanto o cartão é cobrado de novo


def expirar_planos(aid: str | None = None):
    """Plano mensal/anual vencido volta para gratuito (a validade vale até o fim do dia informado)."""
    consulta("""update alunos a set plano = 'gratuito' where a.plano in ('mensal', 'anual') and a.plano_validade is not null
                and (%s::uuid is null or a.id = %s::uuid)
                and a.plano_validade + case when exists (select 1 from assinaturas s where s.aluno_id = a.id and s.renova
                      and s.status = 'ativa') then %s else 0 end < (now() at time zone 'America/Fortaleza')::date
                returning a.id""", (aid, aid, TOLERANCIA_DIAS))


def aplicar_pre_cadastro(aid, email):
    """Se um administrador cadastrou este e-mail antes, aplica os dados dele no primeiro acesso."""
    pre = consulta("delete from alunos_pre where email = lower(%s) returning *", (email or "",))
    if pre:
        p = pre[0]
        consulta("""update alunos set plano = %s, plano_validade = %s, origem = %s, observacao = %s,
                    nome = coalesce(%s, nome), whatsapp = coalesce(%s, whatsapp), cidade = coalesce(%s, cidade),
                    uf = coalesce(%s, uf), concurso_alvo = coalesce(%s, concurso_alvo) where id = %s returning id""",
                 (p["plano"], p["plano_validade"], p["origem"], p["observacao"], p["nome"], p["whatsapp"], p["cidade"],
                  p["uf"], p["concurso_alvo"], aid))


@app.post("/api/alunos/entrar")
def aluno_entrar(request: Request):
    """Registra (ou atualiza) o aluno deste projeto no primeiro acesso de cada sessão."""
    u = usuario_do_token(request)
    expirar_planos()
    meta = u.get("user_metadata") or {}
    nome = meta.get("full_name") or meta.get("name")
    linha = consulta(
        """insert into alunos(id, email, nome) values(%s, %s, %s)
           on conflict(id) do update set email = excluded.email, nome = coalesce(alunos.nome, excluded.nome),
             ultimo_acesso = now(), acessos = alunos.acessos + 1
           returning id, email, nome, plano, primeiro_acesso, acessos""",
        (u["id"], u.get("email"), nome),
    )[0]
    aplicar_pre_cadastro(u["id"], u.get("email"))
    linha = consulta("select id, email, nome, plano, plano_validade, primeiro_acesso, acessos from alunos where id = %s", (u["id"],))[0]
    # Convite de administrador pendente para este e-mail: vira admin agora.
    if consulta("delete from admin_convites where email = lower(%s) returning email", (u.get("email") or "",)):
        consulta("insert into admins(id) values(%s) on conflict do nothing returning id", (u["id"],))
    linha["acesso"] = situacao_acesso(u)
    return linha


@app.get("/api/flashcards")
def flashcards(request: Request, materia: str | None = None, area: str | None = None):
    exigir_acesso(request)
    filtros, params = [], []
    if materia:
        filtros.append("f.materia = %s")
        params.append(materia)
    if area:
        filtros.append("""(f.materia = any((select materias from areas where id = %s)::text[])
                          or (m.comum and not coalesce((select so_materias from areas where id = %s), false)))""")
        params += [area, area]
    where = ("where " + " and ".join(filtros)) if filtros else ""
    return consulta(
        f"select f.id, f.materia, f.frente, f.verso from flashcards f join materias m on m.id = f.materia {where} order by f.id",
        params,
    )


# Coluna das áreas que mostram só as próprias matérias (sem as básicas).
try:
    with pool.connection() as _c:
        _c.execute("alter table areas add column if not exists so_materias boolean not null default false")
except Exception as _e:
    print("aviso: coluna so_materias:", _e)

# Assinaturas e cobrança pelo Asaas (assinaturas.py). As tabelas são criadas na partida.
from assinaturas import rota as _rota_assinaturas, preparar_tabelas as _preparar_assinaturas  # noqa: E402

app.include_router(_rota_assinaturas)
try:
    _preparar_assinaturas()
except Exception as _e:
    print("Aviso: tabelas de assinaturas não preparadas agora:", _e)

# Área administrativa (admin.py)
from admin import rota as _rota_admin  # noqa: E402

app.include_router(_rota_admin)

# Perfil do aluno (perfil.py)
from perfil import rota as _rota_perfil  # noqa: E402

app.include_router(_rota_perfil)


# Progresso do aluno (progresso.py) e textos editáveis da página (conteudo.py)
from progresso import rota as _rota_progresso  # noqa: E402
from conteudo import rota as _rota_conteudo  # noqa: E402

app.include_router(_rota_progresso)
app.include_router(_rota_conteudo)

# Importação de questões da QAPI (qapi.py). As colunas novas (texto, origem) são criadas na partida.
from qapi import rota as _rota_qapi, preparar_tabelas as _preparar_qapi  # noqa: E402

app.include_router(_rota_qapi)
try:
    _preparar_qapi()
except Exception as _e:  # dois processos ligando juntos podem colidir; o outro termina o serviço
    print("Aviso: tabelas da QAPI não preparadas agora:", _e)

# Contas de login (contas.py). As tabelas são criadas na partida.
from contas import rota as _rota_contas, preparar_tabelas as _preparar_contas  # noqa: E402

app.include_router(_rota_contas)
try:
    _preparar_contas()
except Exception as _e:
    print("Aviso: tabelas de contas não preparadas agora:", _e)

# Reportar erro em questão (reportes.py). A tabela é criada na partida.
from reportes import rota as _rota_reportes, preparar_tabela as _preparar_reportes  # noqa: E402

app.include_router(_rota_reportes)
try:
    _preparar_reportes()
except Exception as _e:
    print("Aviso: tabela de reportes não preparada agora:", _e)

# Comentários dos alunos nas questões (comentarios.py). As tabelas são criadas na partida.
from comentarios import rota as _rota_comentarios, preparar_tabelas as _preparar_comentarios  # noqa: E402

app.include_router(_rota_comentarios)
try:
    _preparar_comentarios()
except Exception as _e:
    print("Aviso: tabelas de comentários não preparadas agora:", _e)


# Conector MCP (mcp.py): o aluno estuda pelo Claude ou outra IA. As tabelas são criadas na partida.
from mcp import rota as _rota_mcp, preparar_tabelas as _preparar_mcp  # noqa: E402

app.include_router(_rota_mcp)
try:
    _preparar_mcp()
except Exception as _e:
    print("Aviso: tabelas do MCP não preparadas agora:", _e)


# Concursos: datas, cargos e cidades de cada concurso, tirados do edital oficial (concursos.py).
from concursos import rota as _rota_concursos, preparar_tabelas as _preparar_concursos  # noqa: E402

app.include_router(_rota_concursos)
try:
    _preparar_concursos()
except Exception as _e:
    print("Aviso: tabela de concursos não preparada agora:", _e)


# Robô de concursos (robo_concursos.py): todo dia lê as páginas oficiais das bancas e cadastra editais "a conferir".
import robo_concursos as _robo  # noqa: E402
import retificacoes as _retificacoes  # noqa: E402

app.include_router(_retificacoes.rota)
app.include_router(_robo.rota)
try:
    _robo.preparar_tabelas()
    _retificacoes.preparar_tabelas()
    import documentos as _documentos
    _documentos.preparar_tabelas()
    _robo.iniciar()
except Exception as _e:
    print("Aviso: robô de concursos não preparado agora:", _e)


# Meu edital: o aluno envia o edital dele e estuda pelos tópicos do cargo (meuedital.py).
from meuedital import rota as _rota_meu_edital, preparar_tabelas as _preparar_meu_edital  # noqa: E402

app.include_router(_rota_meu_edital)
try:
    _preparar_meu_edital()
except Exception as _e:
    print("Aviso: tabelas de meu edital não preparadas agora:", _e)


# Busca nas questões (busca.py).
from busca import rota as _rota_busca  # noqa: E402

app.include_router(_rota_busca)

# Lembrete de estudo por e-mail (lembretes.py). Começa desligado; só roda onde há BREVO_API_KEY.
import lembretes as _lembretes  # noqa: E402

app.include_router(_lembretes.rota)
try:
    _lembretes.preparar_tabelas()
except Exception as _e:
    print("Aviso: tabelas de lembretes não preparadas agora:", _e)
_lembretes.iniciar()

# Acompanhar concurso: avisos de prazos e mudanças por e-mail (acompanhar.py). Começa desligado.
import acompanhar as _acompanhar  # noqa: E402

app.include_router(_acompanhar.rota)
try:
    _acompanhar.preparar_tabelas()
    _acompanhar.iniciar()
except Exception as _e:
    print("Aviso: avisos de concursos não preparados agora:", _e)


# ---------- Site (página dos alunos e administração) servido pela própria API ----------
if SITE_DIR and os.path.isdir(SITE_DIR):
    from fastapi.staticfiles import StaticFiles

    @app.middleware("http")
    async def cabecalhos_de_seguranca(request: Request, call_next):
        resposta = await call_next(request)
        resposta.headers.setdefault("X-Content-Type-Options", "nosniff")
        resposta.headers.setdefault("X-Frame-Options", "DENY")
        resposta.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        # Páginas, scripts e estilos: o navegador sempre confere se há versão nova (ETag), para uma
        # publicação valer na hora, inclusive no celular. Fontes, imagens e vendor podem ficar guardados.
        caminho = request.url.path
        if caminho.endswith("/") or caminho.endswith((".html", ".js", ".css", ".webmanifest")) and not caminho.startswith("/vendor/"):
            resposta.headers["Cache-Control"] = "no-cache"
        return resposta

    app.mount("/", StaticFiles(directory=SITE_DIR, html=True), name="site")
