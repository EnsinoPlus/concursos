// =====================================================================
// FILTROS DO CADERNO — tópico do edital, banca, órgão, ano, cargo, tipo e situação, como nos sites de concurso.
// A matéria continua no seletor do Caderno (estado.filtroMateria), que a trilha e a busca também usam.
// Com algum filtro ligado, o Caderno busca as questões em /api/questoes/busca (sem gabarito, em lotes).
// Os filtros salvos e as favoritas vão para o progresso da conta (sync.js). Carregue depois de app.js.
// =====================================================================
const CHAVE_FILTROS = 'concursos-filtros';
const GRUPOS_LISTA = [['topicos', 'Tópico'], ['bancas', 'Banca'], ['orgaos', 'Órgão'], ['cargos', 'Cargo']];
const SITUACOES = [[null, 'Todas'], ['nao', 'Não resolvidas'], ['errei', 'Errei'], ['acertei', 'Acertei'], ['favoritas', 'Favoritas']];
const TIPOS = [[null, 'Todos'], ['me', 'Múltipla escolha'], ['ce', 'Certo ou errado']];

function filtroVazio() { return { topicos: [], bancas: [], orgaos: [], cargos: [], anoDe: null, anoAte: null, tipo: null, situacao: null }; }
function lerFiltrosCaderno() {
  try { return { ...filtroVazio(), ...(JSON.parse(localStorage.getItem(CHAVE_FILTROS)) || {}) }; } catch (e) { return filtroVazio(); }
}
let filtrosCaderno = lerFiltrosCaderno();
let totalFiltro = null, porMateriaFiltro = {};
const opcoesFiltro = { area: null, dados: null, carregando: null };

function contarFiltros(f = filtrosCaderno) {
  return GRUPOS_LISTA.reduce((n, [g]) => n + (f[g].length ? 1 : 0), 0) + (f.anoDe || f.anoAte ? 1 : 0) + (f.tipo ? 1 : 0) + (f.situacao ? 1 : 0);
}
// Todas as matérias do site: primeiro as da área escolhida, depois as demais em ordem alfabética.
function materiasDoSite() {
  const daArea = materiasDaArea().filter(m => MATERIAS[m]);
  const outras = Object.keys(MATERIAS).filter(m => !daArea.includes(m)).sort((a, b) => MATERIAS[a].nome.localeCompare(MATERIAS[b].nome, 'pt-BR'));
  return [...daArea, ...outras];
}
// Fora da área do aluno, as listas escondem as matérias quase vazias e os "Conhecimentos ..." genéricos (ficam os específicos e os do cargo).
function materiaNaLista(m) { return materiasDaArea().includes(m) || (/^conhecimentos(especificos|docargo)/.test(m) || (!/^conhecimento/.test(m) && totalDaMateria(m) >= 10)); }
function temFiltroAvancado() { return contarFiltros() > 0; }
function totalCaderno(m) { return temFiltroAvancado() ? (porMateriaFiltro[m] || 0) : totalDaMateria(m); }

// Corpo do pedido ao servidor. A situação vira lista de questões a tirar ou a manter.
function corpoBusca(f, materia, inicio, limite) {
  const r = respostas(), ids = Object.keys(r);
  const corpo = { area: estado.areaId, bancas: f.bancas, orgaos: f.orgaos, cargos: f.cargos, topicos: f.topicos || [],
    ano_de: f.anoDe, ano_ate: f.anoAte, tipo: f.tipo, inicio, limite, semente: estado.semente || '' };
  if (materia) corpo.materias = [materia];
  if (f.situacao === 'nao') corpo.excluir = ids;
  if (f.situacao === 'errei') corpo.somente = ids.filter(id => !r[id].acertou);
  if (f.situacao === 'acertei') corpo.somente = ids.filter(id => r[id].acertou);
  if (f.situacao === 'favoritas') corpo.somente = ler().favoritas || [];
  return corpo;
}
async function pedirBusca(corpo) {
  const r = await fetch(API + '/questoes/busca', { method: 'POST', headers: cabecalhos(true), body: JSON.stringify(corpo) });
  if (r.status === 402 && !semAcesso()) definirAcesso({ liberado: false, motivo: 'encerrado', teste_ate: null });
  if (!r.ok) { const e = new Error('busca ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
// Usada por carregarQuestoesArea e carregarMaisQuestoes (app.js) quando há filtro ligado.
async function loteFiltrado(inicio, materia) {
  const lote = await pedirBusca(corpoBusca(filtrosCaderno, materia, inicio, LOTE_QUESTOES));
  if (!materia && lote.total != null) { totalFiltro = lote.total; porMateriaFiltro = lote.por_materia || {}; }
  return lote;
}

function gravarFiltrosCaderno() { try { localStorage.setItem(CHAVE_FILTROS, JSON.stringify(filtrosCaderno)); } catch (e) {} }
function aplicarFiltrosCaderno(f, materia) {
  filtrosCaderno = { ...filtroVazio(), ...f };
  if (materia !== undefined) estado.filtroMateria = materia || 'todas';
  totalFiltro = null; porMateriaFiltro = {};
  gravarFiltrosCaderno();
  estado.qIdx = 0; estado.escolhida = null;
  carregarQuestoesArea();
  abrir('questoes');
}
function limparFiltrosCaderno(recarregar) {
  const tinha = temFiltroAvancado();
  filtrosCaderno = filtroVazio(); totalFiltro = null; porMateriaFiltro = {}; gravarFiltrosCaderno();
  if (recarregar && tinha) { estado.qIdx = 0; carregarQuestoesArea(); abrir('questoes'); }
}
function removerFiltro(grupo, valor) {
  const f = JSON.parse(JSON.stringify(filtrosCaderno));
  if (grupo === 'ano') { f.anoDe = null; f.anoAte = null; }
  else if (grupo === 'tipo' || grupo === 'situacao') f[grupo] = null;
  else f[grupo] = f[grupo].filter(v => v !== valor);
  aplicarFiltrosCaderno(f);
}

// ---------- Barra do Caderno: botão Filtros, Salvos e os filtros ligados ----------
function attr(t) { return esc(t).replace(/'/g, '&#39;'); }
function arg(t) { return JSON.stringify(String(t)).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }   // texto seguro dentro de onclick="..."
function barraFiltros() {
  const f = filtrosCaderno, n = contarFiltros();
  const chip = (texto, grupo, valor) => `<button onclick='removerFiltro(${JSON.stringify(grupo)}, ${valor === undefined ? 'null' : attr(JSON.stringify(valor))})' class="toque shrink-0 inline-flex items-center gap-1 pl-3 pr-2 py-1.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold max-w-[16rem]"><span class="truncate">${esc(texto)}</span><i data-lucide="x" class="w-3.5 h-3.5 shrink-0 opacity-80"></i></button>`;
  const chips = [
    ...GRUPOS_LISTA.flatMap(([g]) => f[g].map(v => chip(v, g, v))),
    ...(f.anoDe || f.anoAte ? [chip(f.anoDe && f.anoAte ? (f.anoDe === f.anoAte ? f.anoDe : `${f.anoDe} a ${f.anoAte}`) : f.anoDe ? `Desde ${f.anoDe}` : `Até ${f.anoAte}`, 'ano')] : []),
    ...(f.tipo ? [chip(TIPOS.find(t => t[0] === f.tipo)[1], 'tipo')] : []),
    ...(f.situacao ? [chip(SITUACOES.find(t => t[0] === f.situacao)[1], 'situacao')] : [])
  ];
  const salvos = (ler().filtrosSalvos || []).length;
  return `<div class="space-y-2">
    <div class="flex gap-2">
      <button onclick="abrirPainelFiltros()" class="toque flex-1 h-11 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-md shadow-yellow-500/20"><i data-lucide="sliders-horizontal" class="w-4 h-4"></i>Filtros${n ? ` <span class="min-w-5 h-5 px-1 rounded-full bg-indigo-950 text-yellow-300 text-[11px] inline-flex items-center justify-center">${n}</span>` : ''}</button>
      <button onclick="abrirFiltrosSalvos()" class="toque h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="bookmark" class="w-4 h-4"></i>Salvos${salvos ? ` (${salvos})` : ''}</button>
      <button onclick="abrir('mapa')" title="O que mais cai na prova" aria-label="O que mais cai na prova" class="toque h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="flame" class="w-4 h-4 text-orange-500"></i><span class="hidden sm:inline">O que mais cai</span></button>
    </div>
    ${chips.length ? `<div class="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">${chips.join('')}${chips.length > 1 ? `<button onclick="limparFiltrosCaderno(true)" class="toque shrink-0 text-[11px] font-bold text-slate-500 underline px-1">Limpar</button>` : ''}</div>` : ''}
  </div>`;
}
function semResultadoFiltros() {
  return `<div class="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-400"><p>Nenhuma questão com estes filtros${estado.filtroMateria !== 'todas' ? ' nesta matéria' : ''}.</p>
    <button onclick="limparFiltrosCaderno(true)" class="${BOTAO2}"><i data-lucide="x" class="w-4 h-4"></i> Limpar filtros</button></div>`;
}

// ---------- Favoritas ----------
function ehFavorita(id) { return (ler().favoritas || []).includes(id); }
function alternarFavorita(id) {
  const d = ler(); const lista = d.favoritas || [];
  d.favoritas = lista.includes(id) ? lista.filter(x => x !== id) : [...lista, id];
  salvar(d); abrir(estado.modulo);
}
function botaoFavorita(q) {
  const fav = ehFavorita(q.id);
  return `<button onclick='alternarFavorita(${attr(JSON.stringify(q.id))})' title="${fav ? 'Tirar das favoritas' : 'Guardar nas favoritas'}" aria-label="Favorita" class="toque inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold ${fav ? 'border-yellow-400 bg-yellow-50 dark:bg-yellow-400/10 text-yellow-700 dark:text-yellow-300' : 'border-slate-300 dark:border-slate-700 text-slate-500'}"><i data-lucide="star" class="w-3.5 h-3.5 ${fav ? 'fill-current' : ''}"></i>${fav ? 'Favorita' : 'Favoritar'}</button>`;
}

// ---------- Painel de filtros ----------
let rascunho = null, rascMateria = 'todas', abertos = new Set(), buscas = {}, contagem = { n: null, id: 0 };
async function opcoesDaArea() {
  if (opcoesFiltro.area === estado.areaId && opcoesFiltro.dados) return opcoesFiltro.dados;
  if (opcoesFiltro.carregando && opcoesFiltro.area === estado.areaId) return opcoesFiltro.carregando;
  opcoesFiltro.area = estado.areaId; opcoesFiltro.dados = null;
  opcoesFiltro.carregando = pegar('/questoes/filtros?area=' + encodeURIComponent(estado.areaId)).then(d => { opcoesFiltro.dados = d; opcoesFiltro.carregando = null; return d; })
    .catch(e => { opcoesFiltro.carregando = null; opcoesFiltro.area = null; throw e; });
  return opcoesFiltro.carregando;
}
async function abrirPainelFiltros() {
  rascunho = JSON.parse(JSON.stringify(filtrosCaderno)); rascMateria = estado.filtroMateria;
  buscas = {}; abertos = new Set(['materia', ...GRUPOS_LISTA.map(g => g[0]).filter(g => rascunho[g].length)]);
  abrirFolha('Filtros', `<div id="pf"><p class="px-2.5 py-6 text-sm text-slate-500 flex items-center gap-2"><i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Carregando as opções...</p></div>`);
  try { await opcoesDaArea(); } catch (e) {
    const pf = document.getElementById('pf'); if (pf) pf.innerHTML = '<p class="px-2.5 py-6 text-sm text-rose-600">Não foi possível carregar os filtros. Verifique a conexão e tente de novo.</p>'; return;
  }
  desenharPainel(); contarRascunho();
}
function desenharPainel() {
  const pf = document.getElementById('pf'); if (!pf || !opcoesFiltro.dados) return;
  const caixa = pf.closest('[role=dialog]'), rolagem = caixa ? caixa.scrollTop : 0;
  const o = opcoesFiltro.dados, f = rascunho;
  const opcao = (sel, texto, n, acao, radio) => `<button onclick="${acao}" class="toque inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border text-left ${sel ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950 text-slate-900 dark:text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}"><i data-lucide="${radio ? (sel ? 'circle-dot' : 'circle') : (sel ? 'check-square' : 'square')}" class="w-3.5 h-3.5 shrink-0 ${sel ? 'text-indigo-600 dark:text-yellow-300' : ''}"></i>${texto}${n != null ? ` <span class="opacity-60">${n}</span>` : ''}</button>`;
  const mats = materiasDoSite().filter(m => totalDaMateria(m) > 0 && materiaNaLista(m));
  const anos = o.anos.map(a => a.v);
  const selAno = (campo, rot) => `<label class="flex-1 text-[11px] font-bold text-slate-500">${rot}<select onchange="rascunho.${campo} = this.value ? +this.value : null; desenharPainel(); contarRascunho()" class="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm font-semibold text-slate-900 dark:text-white"><option value="">Qualquer</option>${anos.map(a => `<option ${+a === f[campo] ? 'selected' : ''}>${a}</option>`).join('')}</select></label>`;
  pf.innerHTML = `<div class="px-2.5">
    ${secaoPainel('materia', 'Matéria', rascMateria === 'todas' ? 'Todas' : esc(MATERIAS[rascMateria].nome), `<div class="flex flex-wrap gap-2">${opcao(rascMateria === 'todas', 'Todas', null, "escolherMateriaPainel('todas')", 1)}${mats.map(m => opcao(rascMateria === m, esc(MATERIAS[m].nome), totalDaMateria(m), `escolherMateriaPainel('${m}')`, 1)).join('')}</div>`)}
    ${secaoPainel('situacao', 'Situação', SITUACOES.find(([v]) => v === f.situacao)[1], `<div class="flex flex-wrap gap-2">${SITUACOES.map(([v, t]) => opcao(f.situacao === v, t, null, `rascunho.situacao=${v ? `'${v}'` : 'null'}; desenharPainel(); contarRascunho()`, 1)).join('')}</div>`)}
    ${GRUPOS_LISTA.map(([g, nome]) => secaoLista(g, nome, o[g], opcao)).join('')}
    ${secaoPainel('ano', 'Ano', f.anoDe || f.anoAte ? [f.anoDe && 'de ' + f.anoDe, f.anoAte && 'até ' + f.anoAte].filter(Boolean).join(' ') : 'Qualquer', `<div class="flex items-end gap-2">${selAno('anoDe', 'De')}<span class="pb-2.5 text-xs text-slate-500">até</span>${selAno('anoAte', 'Até')}</div>`)}
    ${secaoPainel('tipo', 'Tipo de questão', TIPOS.find(([v]) => v === f.tipo)[1], `<div class="flex flex-wrap gap-2">${TIPOS.map(([v, t]) => opcao(f.tipo === v, t, v ? o.tipos[v] || 0 : null, `rascunho.tipo=${v ? `'${v}'` : 'null'}; desenharPainel(); contarRascunho()`, 1)).join('')}</div>`)}
  </div>
  <div class="sticky -bottom-6 -mx-4 -mb-6 px-4 pt-3 pb-6 mt-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex gap-2">
    <button onclick="rascunho = filtroVazio(); rascMateria = 'todas'; desenharPainel(); contarRascunho()" class="${BOTAO2} py-3">Limpar</button>
    <button onclick="salvarFiltroAtual()" class="${BOTAO2} py-3"><i data-lucide="bookmark-plus" class="w-4 h-4"></i>Salvar</button>
    <button id="pf-ver" onclick="fecharFolha(); aplicarFiltrosCaderno(rascunho, rascMateria)" class="${BOTAO} flex-1 py-3 text-sm">${textoVer()}</button>
  </div>`;
  icones();
  if (caixa) caixa.scrollTop = rolagem;
}
// Ao trocar a matéria no painel, tira os tópicos marcados que são de outra matéria.
function escolherMateriaPainel(m) {
  rascMateria = m;
  if (m !== 'todas') rascunho.topicos = rascunho.topicos.filter(t => (opcoesFiltro.dados.topicos || []).some(i => i.v === t && i.m === m));
  desenharPainel(); contarRascunho();
}
// Grupo do painel com a setinha: abre e fecha ao tocar no título. Fechado, mostra à direita o que está escolhido.
function secaoPainel(g, nome, resumo, conteudo) {
  const aberto = abertos.has(g);
  return `<div class="border-b border-slate-200 dark:border-slate-800"><button id="pf-cab-${g}" onclick="alternarSecaoPainel('${g}')" aria-expanded="${aberto}" class="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left"><span class="shrink-0 text-sm font-extrabold">${nome}</span>
    <span class="min-w-0 text-xs font-bold text-indigo-600 dark:text-yellow-300 flex items-center gap-1.5"><span class="truncate">${resumo}</span><i data-lucide="chevron-${aberto ? 'up' : 'down'}" class="w-5 h-5 shrink-0"></i></span></button>${aberto ? `<div class="pb-4 space-y-2.5">${conteudo}</div>` : ''}</div>`;
}
function alternarSecaoPainel(g) {
  if (abertos.has(g)) abertos.delete(g); else abertos.add(g);
  desenharPainel();
  const b = document.getElementById('pf-cab-' + g); if (b) b.focus({ preventScroll: true });
}
// Tópico, banca, órgão e cargo: lista com busca. As marcadas aparecem primeiro.
function secaoLista(g, nome, itens, opcao) {
  const n = rascunho[g].length, o = g === 'bancas' ? 'a' : 'o';
  return secaoPainel(g, nome, n ? `${n} marcad${o}${n === 1 ? '' : 's'}` : `Tod${o}s`, `${itensVisiveis(g, itens).length > 10 ? `<div class="relative"><i data-lucide="search" class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i><input value="${attr(buscas[g] || '')}" oninput="buscas['${g}'] = this.value; desenharLista('${g}')" placeholder="Buscar ${nome.toLowerCase()}..." class="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm"></div>` : ''}
    <div id="pf-lista-${g}" class="flex flex-wrap gap-2">${itensDaLista(g, itens, opcao)}</div>`);
}
// Tópicos: só os da matéria escolhida no painel; com "Todas", todos (com o nome da matéria).
function itensVisiveis(g, itens) { return g === 'topicos' && rascMateria !== 'todas' ? itens.filter(i => i.m === rascMateria) : itens; }
function rotuloItem(g, i) {
  return esc(i.v) + (g === 'topicos' && rascMateria === 'todas' && MATERIAS[i.m] ? ` <span class="opacity-60 font-normal">· ${esc(MATERIAS[i.m].nome)}</span>` : '');
}
function semAcento(t) { return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function itensDaLista(g, itens, opcao) {
  opcao = opcao || ((sel, texto, n, acao) => `<button onclick="${acao}" class="toque inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border text-left ${sel ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950 text-slate-900 dark:text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}"><i data-lucide="${sel ? 'check-square' : 'square'}" class="w-3.5 h-3.5 shrink-0 ${sel ? 'text-indigo-600 dark:text-yellow-300' : ''}"></i>${texto} <span class="opacity-60">${n}</span></button>`);
  itens = itensVisiveis(g, itens);
  const marcados = rascunho[g], termo = semAcento(buscas[g] || '');
  const achados = itens.filter(i => !marcados.includes(i.v) && (!termo || semAcento(i.v + ' ' + (MATERIAS[i.m] ? MATERIAS[i.m].nome : '')).includes(termo)));
  const marcadosItens = g === 'topicos' ? itens.filter(i => marcados.includes(i.v)).filter((i, k, l) => l.findIndex(x => x.v === i.v) === k) : itens.filter(i => marcados.includes(i.v));
  const mostrar = [...marcadosItens, ...achados];
  return mostrar.map(i => opcao(marcados.includes(i.v), rotuloItem(g, i), i.n, `marcarNaLista('${g}', ${arg(i.v)})`)).join('')
    + (!mostrar.length ? '<span class="text-xs text-slate-500">Nada encontrado.</span>' : '');
}
function desenharLista(g) {
  const el = document.getElementById('pf-lista-' + g);
  if (el) { el.innerHTML = itensDaLista(g, opcoesFiltro.dados[g]); icones(); }
}
function marcarNaLista(g, v) {
  const l = rascunho[g];
  rascunho[g] = l.includes(v) ? l.filter(x => x !== v) : [...l, v];
  desenharPainel(); contarRascunho();
}
function textoVer() {
  if (contagem.n === null) return '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Contando...';
  return contagem.n ? `Ver ${contagem.n.toLocaleString('pt-BR')} ${contagem.n === 1 ? 'questão' : 'questões'}` : 'Nenhuma questão';
}
let esperaContagem = null;
function contarRascunho() {
  contagem.n = null; const id = ++contagem.id;
  const b = document.getElementById('pf-ver'); if (b) { b.innerHTML = textoVer(); icones(); }
  clearTimeout(esperaContagem);
  esperaContagem = setTimeout(async () => {
    try {
      const r = await pedirBusca(corpoBusca(rascunho, rascMateria === 'todas' ? null : rascMateria, 0, 1));
      if (id !== contagem.id) return;
      contagem.n = r.total || 0;
    } catch (e) { if (id === contagem.id) contagem.n = 0; }
    const btn = document.getElementById('pf-ver'); if (btn) { btn.innerHTML = textoVer(); icones(); }
  }, 350);
}

// ---------- Filtros salvos ----------
function salvarFiltroAtual() {
  const f = rascunho || filtrosCaderno, m = rascunho ? rascMateria : estado.filtroMateria;
  if (!contarFiltros(f) && m === 'todas') { alert('Escolha pelo menos um filtro antes de salvar.'); return; }
  const nome = (prompt('Dê um nome para estes filtros (ex.: FCC de Trabalho, só as que errei):') || '').trim().slice(0, 60);
  if (!nome) return;
  const d = ler(); d.filtrosSalvos = [{ nome, f, materia: m }, ...(d.filtrosSalvos || []).filter(s => s.nome !== nome)].slice(0, 30);
  salvar(d);
  alert('Filtros salvos. Para usar de novo, toque em "Salvos" no Caderno.');
}
function abrirFiltrosSalvos() {
  const lista = ler().filtrosSalvos || [];
  abrirFolha('Filtros salvos', lista.length ? `<div class="space-y-2 xl:max-w-xl">${lista.map((s, i) => {
    const partes = [s.materia && s.materia !== 'todas' && MATERIAS[s.materia] ? MATERIAS[s.materia].nome : null, ...GRUPOS_LISTA.flatMap(([g]) => s.f[g] || []),
      s.f.anoDe || s.f.anoAte ? `${s.f.anoDe || '...'} a ${s.f.anoAte || '...'}` : null, s.f.tipo ? TIPOS.find(t => t[0] === s.f.tipo)[1] : null,
      s.f.situacao ? SITUACOES.find(t => t[0] === s.f.situacao)[1] : null].filter(Boolean);
    return `<div class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
      <div class="min-w-0 flex-1"><p class="text-sm font-bold">${esc(s.nome)}</p><p class="text-[11px] text-slate-500 truncate">${esc(partes.join(' · '))}</p></div>
      <button onclick="usarFiltroSalvo(${i})" class="${BOTAO} !py-2">Usar</button>
      <button onclick="apagarFiltroSalvo(${i})" aria-label="Apagar" class="p-2 rounded-lg text-slate-400 hover:text-rose-500"><i data-lucide="trash-2" class="w-4 h-4"></i></button></div>`;
  }).join('')}</div>` : '<p class="px-2.5 py-4 text-sm text-slate-600 dark:text-slate-400">Você ainda não salvou filtros. Abra <b>Filtros</b>, escolha o que quer e toque em <b>Salvar</b>.</p>');
}
function usarFiltroSalvo(i) { const s = (ler().filtrosSalvos || [])[i]; if (!s) return; fecharFolha(); aplicarFiltrosCaderno(s.f, s.materia || 'todas'); }
function apagarFiltroSalvo(i) { const d = ler(); (d.filtrosSalvos || []).splice(i, 1); salvar(d); abrirFiltrosSalvos(); }
