// =====================================================================
// CONCURSOS — datas, cargos, vagas, salário e cidades de cada concurso, tirados do edital oficial.
// Os dados vêm de /api/concursos (só os conferidos e publicados pela equipe no painel).
// Os da área do aluno aparecem primeiro. "Estudar para este concurso" liga com o Caderno,
// o Mapa de Calor e o Cronograma. Carregue depois de app.js, filtros.js e mapa.js.
// =====================================================================
const conc = { lista: null, carregando: false, erro: false, aberto: null, todosCargos: false, filtro: 'abertos', uf: '', todasAreas: false, areaId: '', busca: '' };
const SITUACAO_CONC = {
  aberto: ['Inscrições abertas', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'],
  em_breve: ['Inscrições em breve', 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'],
  previsto: ['Previsto', 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200'],
  encerrado: ['Inscrições encerradas', 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'],
  realizado: ['Prova realizada', 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'],
  suspenso: ['Concurso suspenso', 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'],
  cancelado: ['Concurso cancelado', 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200']
};
const FILTROS_CONC = [['abertos', 'Inscrições abertas'], ['previstos', 'Previstos e em breve'], ['encerrados', 'Encerrados'], ['todos', 'Todos']];

async function carregarConcursos() {
  conc.carregando = true; conc.erro = false;
  if (estado.modulo === 'concursos') renderConcursos();
  try { conc.lista = (await pegar('/concursos')).concursos || []; } catch (e) { conc.erro = true; conc.lista = null; }
  conc.carregando = false;
  if (estado.modulo === 'concursos') renderConcursos();
  atualizarNovidades();
}

// ---------- Novidades dos concursos (tela inicial) ----------
// Quem está com inscrição aberta ou por abrir: primeiro os da área do aluno, depois o prazo mais perto.
function novidadesConcursos() {
  const daArea = c => estado.areaId && c.areas.includes(estado.areaId);
  return (conc.lista || []).map(c => {
    const ini = diasAte(c.inscricoes_inicio), fim = diasAte(c.inscricoes_fim), abre = ini !== null && ini > 0;
    return { c, abre, dias: abre ? ini : fim, daArea: !!daArea(c) };
  }).filter(x => ['aberto', 'em_breve'].includes(x.c.situacao) && x.dias !== null && x.dias >= 0)
    .sort((a, b) => b.daArea - a.daArea || a.dias - b.dias);
}
function htmlNovidades() {
  if (conc.erro) return `<p class="text-sm text-slate-600 dark:text-slate-400">Não foi possível carregar os concursos agora.</p><button onclick="carregarConcursos(); atualizarNovidades()" class="${BOTAO2} mt-3">Tentar de novo</button>`;
  if (!conc.lista) return '<p class="text-sm text-slate-500 flex items-center gap-2 py-4"><i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Carregando os concursos...</p>';
  const l = novidadesConcursos();
  if (!l.length) return '<p class="text-sm text-slate-600 dark:text-slate-400 py-2">Nenhuma inscrição aberta ou marcada agora. Toque em "Ver todos" para consultar os outros concursos.</p>';
  // Órgão com mais de um edital (um por cargo): o nome sozinho fica igual, então o cartão diz o cargo.
  const qualCargo = c => (conc.lista.filter(x => x.orgao === c.orgao).length > 1 && (c.cargos || [])[0] || {}).nome || '';
  const linha = ({ c, abre, dias, daArea }) => {
    const cor = abre ? (dias <= 3 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200' : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-100')
      : dias <= 2 ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200' : dias <= 7 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
    const quadro = dias === 0 ? '<span>termina</span><b class="text-base font-extrabold leading-tight">hoje</b>'
      : `<span>${abre ? 'abre em' : dias === 1 ? 'falta' : 'faltam'}</span><b class="text-2xl font-extrabold leading-none">${dias}</b><span>${dias === 1 ? 'dia' : 'dias'}</span>`;
    return `<button onclick="conc.aberto = ${c.id}; abrir('concursos')" class="toque w-full py-3 flex items-center gap-3.5 text-left group">
      <span class="w-16 shrink-0 rounded-xl py-1.5 flex flex-col items-center text-[11px] font-semibold leading-tight ${cor}">${quadro}</span>
      <span class="min-w-0"><strong class="block text-[15px] leading-snug text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-yellow-300 break-words">${esc(c.orgao)}</strong>
      ${qualCargo(c) ? `<span class="block text-xs font-bold text-slate-700 dark:text-slate-300 break-words">${esc(qualCargo(c))}</span>` : ''}
      <span class="block text-xs text-slate-600 dark:text-slate-400 mt-0.5">${daArea ? '<span class="font-bold text-indigo-600 dark:text-yellow-300">Da sua área</span> · ' : ''}${abre ? `Inscrições de ${dataConc(c.inscricoes_inicio).slice(0, 5)} a ${dataConc(c.inscricoes_fim).slice(0, 5)}` : `Inscrições até ${dataConc(c.inscricoes_fim).slice(0, 5)}`}</span>
      ${seloMudanca(c) ? `<span class="block mt-1">${seloMudanca(c)}</span>` : ''}</span></button>`;
  };
  return `<div class="divide-y divide-slate-200 dark:divide-slate-800">${l.slice(0, 5).map(linha).join('')}</div>`;
}
function atualizarNovidades() { const el = document.getElementById('novidades-concursos'); if (el) { el.innerHTML = htmlNovidades(); icones(); } }
function blocoNovidades() {
  if (!conc.lista && !conc.carregando && !conc.erro) setTimeout(() => { if (!conc.lista && !conc.carregando) carregarConcursos(); }, 0);
  return `<section class="${CARTAO}">
    <div class="flex items-center justify-between gap-3 mb-2">
      <h2 class="text-lg font-extrabold text-slate-900 dark:text-white">Novidades dos editais</h2>
      <button onclick="conc.aberto = null; conc.filtro = 'todos'; conc.todasAreas = true; abrir('concursos')" class="toque shrink-0 text-sm font-bold text-indigo-600 dark:text-yellow-300">Ver todos</button>
    </div>
    <div id="novidades-concursos">${htmlNovidades()}</div>
  </section>`;
}
function dataConc(d) { return d ? d.slice(0, 10).split('-').reverse().join('/') : ''; }
function diasAte(d) { return d ? Math.round((new Date(d.slice(0, 10) + 'T12:00:00') - new Date(hoje() + 'T12:00:00')) / 864e5) : null; }
function totalVagas(c) { let t = 0, ok = false; (c.cargos || []).forEach(g => { const n = parseInt(String(g.vagas).replace(/\D.*$/, ''), 10); if (n) { t += n; ok = true; } }); return ok ? t : null; }
function etiquetaConc(c) { const [t, cor] = SITUACAO_CONC[c.situacao] || ['', '']; return `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${cor}">${t}</span>`; }

function abrirConcurso(id) { if (typeof acomp !== 'undefined') acomp.falha = ''; conc.aberto = id; conc.todosCargos = false; renderConcursos(); scrollTo({ top: 0, behavior: 'smooth' }); }
function filtrarConcursos(campo, v) { conc[campo] = v; if (campo === 'areaId') conc.todasAreas = false; renderConcursos(); }
const areaDosConcursos = () => AREAS.find(x => x.id === (conc.areaId || estado.areaId)) || null;

function etiquetaTipo(c) {
  const t = { residencia: 'Residência', temporario: 'Vaga temporária' }[c.tipo];
  return t ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200">${t}</span>` : '';
}
// Concurso nacional vale para qualquer estado escolhido.
const ehNacional = c => /^(nacional|br|brasil)$/i.test((c.uf || '').trim());
const nomeUf = c => ehNacional(c) ? 'Nacional' : c.uf || '';
function listaFiltradaConc(todasAreas = conc.todasAreas, filtro = conc.filtro) {
  let l = conc.lista || [];
  const alvo = conc.areaId || estado.areaId;
  if (!todasAreas && alvo) l = l.filter(c => !c.areas.length || c.areas.includes(alvo));
  if (conc.uf) l = l.filter(c => ehNacional(c) || (c.uf || '').toUpperCase() === conc.uf);
  const grupo = { abertos: ['aberto', 'suspenso'], previstos: ['previsto', 'em_breve'], encerrados: ['encerrado', 'realizado', 'cancelado'] }[filtro];
  if (grupo) l = l.filter(c => grupo.includes(c.situacao));
  // Os da área do aluno primeiro; depois, concursos antes de residência e vaga temporária; depois, quem fecha inscrição ou faz prova antes.
  const daArea = c => (estado.areaId && c.areas.includes(estado.areaId)) ? 0 : 1;
  const fixo = c => ['residencia', 'temporario'].includes(c.tipo) ? 1 : 0;
  const chave = c => c.inscricoes_fim && c.situacao === 'aberto' ? c.inscricoes_fim : (c.prova_data || '9999');
  return [...l].sort((a, b) => daArea(a) - daArea(b) || fixo(a) - fixo(b) || chave(a).localeCompare(chave(b)));
}

// Nada no filtro escolhido: em vez de página vazia, mostra o mais próximo que existir, avisando o que é.
function listaOuOutros() {
  const l = listaFiltradaConc(); if (l.length) return [l, ''];
  const a = areaDosConcursos(), daArea = !conc.todasAreas && a, sit = { abertos: ' com inscrições abertas', previstos: ' previsto ou em breve', encerrados: ' encerrado' }[conc.filtro] || '';
  const falta = `Nenhum concurso${daArea ? ' da área ' + esc(a.nome) : ''}${sit}${conc.uf ? ' em ' + esc(conc.uf) : ''} agora.`;
  for (const [todas, filtro, texto] of [[false, 'todos', 'Veja os outros da sua área:'], [true, conc.filtro, 'Veja os de outras áreas:'], [true, 'todos', 'Veja os outros concursos do site:']]) {
    if ((!daArea && !todas) || (todas === conc.todasAreas && filtro === conc.filtro)) continue;
    const outros = listaFiltradaConc(todas, filtro); if (outros.length) return [outros, `${falta} ${texto}`];
  }
  return [[], falta];
}

// ---------- Busca ----------
// Procura em todos os concursos (sem os filtros), por órgão, banca, cargo, cidade, estado ou assunto do edital.
const ESTADOS_NOME = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal Brasília', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };
function textoDoConcurso(c) {
  const areas = AREAS.filter(x => (c.areas || []).includes(x.id)).map(x => x.nome);
  // "Tribunal Regional do Trabalho" também é achado por "TRT" (iniciais das palavras com maiúscula).
  const sigla = (String(c.orgao).match(/(?<![\p{L}\d])\p{Lu}/gu) || []).join('');
  return semAcento([c.orgao, sigla, c.banca, nomeUf(c), ESTADOS_NOME[(c.uf || '').toUpperCase()], c.cidades, c.resumo, ...areas,
    ...(c.cargos || []).map(g => g.nome)].filter(Boolean).join(' '));
}
function buscarConcursos(termo) {
  const palavras = semAcento(termo).split(/[^a-z0-9]+/).filter(Boolean);
  if (!palavras.length) return [];
  // Sigla curta ("PE", "RJ") só vale como palavra inteira; o resto pode ser um pedaço.
  const casa = (texto, p) => p.length <= 2 ? texto.split(/[^a-z0-9]+/).includes(p) : texto.includes(p);
  const ordem = c => ({ aberto: 0, em_breve: 1, previsto: 2, suspenso: 3 })[c.situacao] ?? 4;
  return (conc.lista || []).filter(c => { const t = textoDoConcurso(c); return palavras.every(p => casa(t, p)); })
    .sort((a, b) => ordem(a) - ordem(b) || (a.inscricoes_fim || a.prova_data || '9999').localeCompare(b.inscricoes_fim || b.prova_data || '9999'));
}
function htmlResultados() {
  if (conc.carregando || (!conc.lista && !conc.erro)) return '<p class="text-sm text-slate-500 flex items-center gap-2"><i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Carregando os concursos...</p>';
  if (conc.erro) return `<p class="text-sm text-rose-600">Não foi possível carregar os concursos. Verifique a conexão.</p><button onclick="carregarConcursos()" class="${BOTAO2}">Tentar de novo</button>`;
  const buscando = !!conc.busca.trim();
  const [l, recado] = buscando ? (x => [x, x.length ? `${x.length === 1 ? '1 concurso encontrado' : x.length + ' concursos encontrados'} em todo o site.` : 'Nenhum concurso com essa busca. Tente o nome do órgão, o cargo, a banca ou o estado.'])(buscarConcursos(conc.busca)) : listaOuOutros();
  return (recado ? `<p role="status" class="text-sm rounded-xl p-3 bg-indigo-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200">${recado}</p>` : '')
    + (l.length ? `<div class="space-y-3">${l.map(cartaoConcurso).join('')}</div>` : '');
}
// Atualiza só os resultados, para o campo não perder o cursor enquanto a pessoa digita.
function pesquisarConcursos(v) {
  conc.busca = v;
  const r = document.getElementById('conc-resultados'), f = document.getElementById('conc-filtros'); if (!r) return;
  if (f) f.classList.toggle('hidden', !!v.trim());
  r.innerHTML = htmlResultados(); icones();
}
function limparBuscaConc() { pesquisarConcursos(''); const i = document.getElementById('conc-busca'); if (i) { i.value = ''; i.focus(); } }

function renderConcursos() {
  if (!conc.lista && !conc.carregando && !conc.erro) { carregarConcursos(); return; }
  const pn = document.getElementById('painel');
  if (conc.aberto && conc.lista) { const c = conc.lista.find(x => x.id === conc.aberto); if (c) { pn.innerHTML = paginaConcurso(c); icones(); carregarConteudoConcurso(c.id); return; } conc.aberto = null; }
  const chip = (sel, texto, acao) => `<button onclick="${acao}" class="toque px-3 py-1.5 rounded-full text-xs font-bold border ${sel ? 'border-indigo-600 bg-indigo-600 text-white dark:border-yellow-300 dark:bg-yellow-300 dark:text-indigo-950' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}">${texto}</button>`;
  const a = area(), ufs = (conc.lista || []).some(ehNacional) ? [...UFS].sort() : [...new Set((conc.lista || []).map(c => (c.uf || '').toUpperCase()).filter(Boolean))].sort();
  const topo = `${cabecalhoModulo('Concursos', 'Concursos abertos e previstos', 'Datas, vagas, salários e cidades de prova, tirados do edital oficial.')}
    <div class="flex gap-2">
      <input id="conc-busca" type="search" value="${esc(conc.busca).replace(/"/g, '&quot;')}" oninput="pesquisarConcursos(this.value)" aria-label="Pesquisar concursos e editais" placeholder="Pesquisar órgão, cargo, banca, cidade ou estado"
        class="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-900 dark:text-white">
      <button type="button" onclick="limparBuscaConc()" class="${BOTAO2}">Limpar</button>
    </div>
    <div id="conc-filtros" class="space-y-5 ${conc.busca.trim() ? 'hidden' : ''}">
    <div class="flex flex-wrap gap-2">${FILTROS_CONC.map(([v, t]) => chip(conc.filtro === v, t, `filtrarConcursos('filtro', '${v}')`)).join('')}</div>
    <div class="grid sm:grid-cols-2 gap-3">
      <label class="text-xs font-bold text-slate-500">Estado
        <select onchange="filtrarConcursos('uf', this.value)" class="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white">
          <option value="">Todos</option>${ufs.map(u => `<option ${u === conc.uf ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
      <div class="sm:col-span-2 text-xs font-bold text-slate-500">Área<div class="mt-1 flex flex-wrap gap-2">${chip(conc.todasAreas || !(conc.areaId || estado.areaId), 'Todas', "filtrarConcursos('todasAreas', true)")}${AREAS.filter(x => !x.so_materias).map(x => chip(!conc.todasAreas && (conc.areaId || estado.areaId) === x.id, esc(x.nome), `filtrarConcursos('areaId', '${x.id}')`)).join('')}</div></div>
    </div></div>`;
  pn.innerHTML = `<div class="${CARTAO} space-y-5">${topo}<div id="conc-resultados" class="space-y-3">${htmlResultados()}</div>
    <p class="text-[11px] text-slate-500">Confira sempre o edital oficial antes de se inscrever: datas e regras podem mudar por retificação.</p></div>`;
  icones();
}

// Retificações: o que mudou no edital depois de publicado (api/retificacoes.py). A mais nova vem primeiro.
function seloMudanca(c) {
  const r = (c.retificacoes || [])[0];
  if (!r || diasAte(r.data) < -30) return '';
  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200">Edital mudou em ${dataConc(r.data)}</span>`;
}
function itensMudanca(r) {
  const val = (m, v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? dataConc(v) : esc(v || '');
  const data = m => ['inscricoes_inicio', 'inscricoes_fim', 'isencao_fim', 'prova_data'].includes(m.campo);
  return (r.mudancas || []).map(m => data(m)
    ? `<div class="flex justify-between gap-4 py-1.5 text-sm"><span class="shrink-0">${esc(m.rotulo)}</span><span class="text-right">${m.de ? `<s class="opacity-70">${val(m, m.de)}</s> <span aria-label="mudou para">→</span> ` : ''}<strong>${m.para ? val(m, m.para) : 'sem data definida'}</strong></span></div>`
    : `<p class="py-1.5 text-sm break-words"><strong>${esc(m.rotulo)}:</strong> ${esc(m.para || '')}</p>`).join('');
}
function quadroMudancas(c) {
  const l = c.retificacoes || []; if (!l.length) return '';
  const r = l[0], parou = ['suspenso', 'cancelado'].includes(c.situacao);
  const link = x => x.url ? `<a href="${attr(x.url)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 text-xs font-bold underline">Ver documento oficial<i data-lucide="external-link" class="w-3.5 h-3.5"></i></a>` : '';
  const texto = r.conferindo ? '<p class="text-sm">Saiu um documento de mudança neste edital e ainda estamos conferindo. As informações abaixo podem estar desatualizadas: veja o documento oficial.</p>'
    : (itensMudanca(r) || (r.resumo ? `<p class="text-sm">${esc(r.resumo)}</p>` : ''));
  return `<div role="status" class="rounded-xl p-4 space-y-2 ${parou ? 'bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200' : 'bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200'}">
    <p class="text-sm font-bold flex items-center gap-2"><i data-lucide="alert-triangle" class="w-4 h-4 shrink-0"></i>${parou ? SITUACAO_CONC[c.situacao][0] : `O edital mudou em ${dataConc(r.data)}`}</p>
    <div>${texto}</div>${link(r)}
    ${l.length > 1 ? `<details class="text-xs"><summary class="cursor-pointer font-bold">Mudanças anteriores (${l.length - 1})</summary><div class="mt-2 space-y-3">${l.slice(1).map(x => `<div><p class="font-bold">${dataConc(x.data)} · ${esc(x.titulo || 'Retificação')}</p>${x.conferindo ? '<p>Em conferência.</p>' : itensMudanca(x) || `<p>${esc(x.resumo || '')}</p>`}${link(x)}</div>`).join('')}</div></details>` : ''}</div>`;
}

// Gabaritos, resultados e convocações achados na página da banca (api/documentos.py).
const TIPOS_DOC = [['gabarito', 'Gabaritos'], ['resultado', 'Resultados'], ['convocacao', 'Convocações e locais de prova']];
function quadroDocumentos(c) {
  const todos = c.documentos || []; if (!todos.length) return '';
  const item = d => `<a href="${attr(d.url)}" target="_blank" rel="noopener" class="toque flex items-center gap-3 py-2 text-sm"><i data-lucide="file-text" class="w-4 h-4 shrink-0 text-indigo-600 dark:text-yellow-300"></i><span class="min-w-0 break-words">${esc(d.titulo || 'Documento oficial')}${d.data ? `<span class="block text-xs text-slate-500">${dataConc(d.data)}</span>` : ''}</span></a>`;
  const grupos = TIPOS_DOC.map(([tipo, nome]) => {
    const l = todos.filter(d => d.tipo === tipo); if (!l.length) return '';
    return `<details class="rounded-xl border border-slate-200 dark:border-slate-800 p-3"><summary class="cursor-pointer text-sm font-semibold">${nome} (${l.length})</summary><div class="mt-2">${l.map(item).join('')}</div></details>`;
  }).join('');
  return `<div><p class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Andamento do concurso</p><div class="space-y-2">${grupos}</div><p class="text-[11px] text-slate-500 mt-2">Links para os documentos publicados pela banca. Confira também na página oficial.</p></div>`;
}

function cartaoConcurso(c) {
  const vagas = totalVagas(c), cargos = (c.cargos || []).map(g => g.nome).slice(0, 2).join(', ');
  const fim = c.situacao === 'aberto' && c.inscricoes_fim ? diasAte(c.inscricoes_fim) : null;
  const marcas = [
    c.situacao === 'aberto' && c.inscricoes_fim ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${fim <= 5 ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'}">Inscrições até ${dataConc(c.inscricoes_fim)}${fim <= 5 ? ` (${fim === 0 ? 'hoje' : fim === 1 ? 'amanhã' : 'faltam ' + fim + ' dias'})` : ''}</span>` : etiquetaConc(c),
    etiquetaTipo(c),
    seloMudanca(c),
    c.prova_data && !['realizado', 'suspenso', 'cancelado'].includes(c.situacao) ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">Prova ${dataConc(c.prova_data)}</span>` : ''
  ].join('');
  return `<button onclick="abrirConcurso(${c.id})" class="toque w-full text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-yellow-300">
    <span class="flex items-start justify-between gap-3"><span class="min-w-0"><strong class="block text-sm text-slate-900 dark:text-white">${esc(c.orgao)}</strong>
      <span class="block text-xs text-slate-600 dark:text-slate-400 mt-0.5">${[c.banca, nomeUf(c), cargos, vagas ? vagas.toLocaleString('pt-BR') + ' vagas' : ''].filter(Boolean).map(esc).join(' · ')}</span></span>
      <i data-lucide="chevron-right" class="w-4 h-4 shrink-0 text-slate-400 mt-0.5"></i></span>
    <span class="flex flex-wrap gap-1.5 mt-2">${marcas}</span></button>`;
}

// Disciplinas e conteúdo programático (vêm da QAPI; só existem para alguns concursos). Carrega ao abrir o concurso.
const conteudoConc = {};
async function carregarConteudoConcurso(id) {
  const alvo = () => document.getElementById('conc-conteudo');
  if (!alvo()) return;
  try {
    if (!conteudoConc[id]) conteudoConc[id] = (await pegar(`/concursos/${id}/conteudo`)).dados || [];
  } catch (e) { return; }
  const el = alvo(); const dados = conteudoConc[id];
  if (!el || !dados.length) return;
  const linhas = dados.map(d => {
    const info = [d.questoes ? `${d.questoes} questões` : '', d.peso ? `peso ${d.peso}` : ''].filter(Boolean).join(' · ');
    const tops = (d.topicos || []).map(t => `<li class="${t.pai ? 'ml-4 ' : ''}text-xs text-slate-700 dark:text-slate-300">${esc(t.nome)}</li>`).join('');
    return tops ? `<details class="rounded-xl border border-slate-200 dark:border-slate-800 p-3"><summary class="cursor-pointer text-sm font-semibold flex flex-wrap justify-between gap-2"><span>${esc(d.materia)}</span><span class="text-xs font-normal text-slate-500">${info}</span></summary><ul class="mt-2 space-y-1 list-disc pl-5">${tops}</ul></details>`
      : `<div class="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-sm font-semibold flex flex-wrap justify-between gap-2"><span>${esc(d.materia)}</span><span class="text-xs font-normal text-slate-500">${info}</span></div>`;
  }).join('');
  el.innerHTML = `<p class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Disciplinas e conteúdo programático</p><div class="space-y-2">${linhas}</div><p class="text-[11px] text-slate-500 mt-2">Disciplinas e conteúdo fornecidos por QAPI, sem conferência da equipe. Confirme no edital oficial.</p>`;
}

// "1" → "1 vaga"; "700 (537 homens...)" → "700 vagas (537 homens...)"; "Cadastro reserva" fica como está.
function textoVagas(v) {
  const t = String(v || '').trim(), m = t.match(/^(\d+)(?![\d.,])(.*)$/);
  if (!m || /vaga/i.test(t)) return t;
  return `${Number(m[1]).toLocaleString('pt-BR')} ${Number(m[1]) === 1 ? 'vaga' : 'vagas'}${m[2]}`;
}
function paginaConcurso(c) {
  const linha = (rot, val) => val ? `<div class="flex justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-sm"><span class="text-slate-500">${rot}</span><span class="font-semibold text-right">${val}</span></div>` : '';
  const insc = c.inscricoes_inicio && c.inscricoes_fim ? `${dataConc(c.inscricoes_inicio)} a ${dataConc(c.inscricoes_fim)}` : c.inscricoes_fim ? 'até ' + dataConc(c.inscricoes_fim) : '';
  const falta = c.prova_data && !['suspenso', 'cancelado'].includes(c.situacao) ? diasAte(c.prova_data) : null;
  const titulo = (t) => `<p class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">${t}</p>`;
  const datas = [linha('Inscrições', insc), linha('Pedido de isenção da taxa até', dataConc(c.isencao_fim)), linha('Taxa', esc(c.taxa)), linha('Prova objetiva', dataConc(c.prova_data))].join('');
  const listaCargos = c.cargos || [], mostrar = conc.todosCargos ? listaCargos : listaCargos.slice(0, 6);
  const cargos = mostrar.map(g => `<div class="flex justify-between gap-4 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-sm">
    <span class="min-w-0"><span class="font-semibold">${esc(g.nome)}</span><span class="block text-xs text-slate-500">${[g.escolaridade, textoVagas(g.vagas)].filter(Boolean).map(esc).join(' · ')}</span></span>
    <span class="font-bold text-right max-w-[45%] break-words">${esc(g.salario).replace(/R\$ /g, () => 'R$&nbsp;')}</span></div>`).join('')
    + (listaCargos.length > 6 && !conc.todosCargos ? `<button onclick="conc.todosCargos = true; renderConcursos()" class="${BOTAO2} mt-2">Ver os ${listaCargos.length} cargos</button>` : '');
  const temQuestoes = c.banca && estado.areaId;
  const atalho = (ic, txt, acao) => `<button onclick="${acao}" class="toque w-full flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-yellow-300 text-left text-sm font-semibold"><i data-lucide="${ic}" class="w-5 h-5 text-indigo-600 dark:text-yellow-300"></i>${txt}</button>`;
  return `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Concurso', esc(c.orgao), [c.banca ? 'Banca ' + esc(c.banca) : '', esc(nomeUf(c))].filter(Boolean).join(' · '), true)}
    <button onclick="abrirConcurso(null)" class="${BOTAO2}"><i data-lucide="arrow-left" class="w-4 h-4"></i> Todos os concursos</button>
    <div class="flex flex-wrap gap-1.5">${etiquetaConc(c)}${etiquetaTipo(c)}</div>
    ${quadroMudancas(c)}
    ${typeof botaoAcompanhar === 'function' ? botaoAcompanhar(c) : ''}
    ${c.resumo ? `<p class="text-sm text-slate-700 dark:text-slate-300">${esc(c.resumo)}</p>` : ''}
    ${datas ? `<div>${titulo('Datas')}${datas}${falta !== null && falta >= 0 ? `<p class="mt-2 rounded-xl bg-indigo-600 dark:bg-yellow-400 text-white dark:text-indigo-950 text-center text-sm font-bold py-2">${falta === 0 ? 'A prova é hoje' : `Faltam ${falta} dia${falta === 1 ? '' : 's'} para a prova`}</p>` : ''}</div>` : ''}
    ${cargos ? `<div>${titulo('Cargos, vagas e salário inicial')}${cargos}</div>` : ''}
    ${quadroDocumentos(c)}
    <div id="conc-conteudo"></div>
    ${c.cidades ? `<div>${titulo('Onde é a prova')}<p class="text-sm">${esc(c.cidades)}</p></div>` : ''}
    <div class="space-y-2">${titulo('Estudar este edital')}
      ${c.edital_url ? atalho('list-checks', 'Estudar pelos tópicos deste edital', `abrirFormEdital(${c.id})`) : ''}
      ${temQuestoes ? atalho('check-square', 'Questões da ' + esc(c.banca) + ' no Caderno', `treinarBancaConcurso(${c.id})`) : ''}
      ${c.banca ? atalho('flame', 'O que mais cai na ' + esc(c.banca) + '', `mapaDoConcurso(${c.id})`) : ''}
      ${c.prova_data && falta > 0 ? atalho('calendar-days', 'Montar meu cronograma até ' + dataConc(c.prova_data), `cronogramaDoConcurso(${c.id})`) : ''}
      ${c.edital_url ? `<a href="${attr(c.edital_url)}" target="_blank" rel="noopener" class="toque w-full flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400 text-sm font-semibold"><i data-lucide="file-text" class="w-5 h-5 text-indigo-600 dark:text-yellow-300"></i>Edital oficial<i data-lucide="external-link" class="w-4 h-4 ml-auto text-slate-400"></i></a>` : ''}
    </div>
    ${c.origem === 'qapi' ? `<p class="text-[11px] rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 p-2">Informações do concurso fornecidas por QAPI, ainda sem conferência da equipe. Datas e vagas podem mudar: confira sempre o edital oficial antes de se inscrever.</p>` : c.origem === 'robo' ? `<p class="text-[11px] rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 p-2">Lido automaticamente do edital oficial em ${dataConc(c.atualizado_em)}, ainda sem conferência da equipe. Datas podem mudar por retificação: confira sempre o edital antes de se inscrever.</p>`
      : `<p class="text-[11px] text-slate-500">Informações tiradas do edital oficial${c.atualizado_em ? ', conferidas em ' + dataConc(c.atualizado_em) : ''}. Confira sempre o edital antes de se inscrever.</p>`}
  </div>`;
}

// Atalhos que ligam o concurso às ferramentas que já existem.
function bancaDoConcurso(id) { const c = (conc.lista || []).find(x => x.id === id); return c ? c.banca : ''; }
function treinarBancaConcurso(id) { aplicarFiltrosCaderno({ ...filtroVazio(), bancas: [bancaDoConcurso(id)] }, 'todas'); }
function mapaDoConcurso(id) {
  if (mapa.area !== estado.areaId) { mapa.dados = null; mapa.area = estado.areaId; }
  mapa.bancas = [bancaDoConcurso(id)]; mapa.materia = 'todas'; abrir('mapa');
}
function cronogramaDoConcurso(id) {
  const c = (conc.lista || []).find(x => x.id === id); if (!c) return;
  estado.editandoCronograma = true; abrir('cronograma');
  const campo = document.querySelector('#painel input[name=prova]'); if (campo) campo.value = c.prova_data.slice(0, 10);
}
