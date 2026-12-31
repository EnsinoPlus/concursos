// ---------- BUSCA GERAL (lupa do topo, Ctrl+K ou "/") ----------
// Na própria página: ferramentas do site, matérias, tópicos do edital e flashcards da área.
// No servidor (/api/busca): o texto das questões da área. Ignora acentos e maiúsculas; todas as palavras precisam aparecer.
const ATALHOS_BUSCA = [
  { id: 'inicio', nome: 'Sala de estudos (início)', icone: 'home', desc: 'Estudo de hoje, sequência de dias e atalhos.', extra: 'inicio painel hoje' },
  { id: 'perfil', nome: 'Meu perfil', icone: 'user', desc: 'Nome, foto, senha e lembrete por e-mail.', extra: 'senha foto conta lembrete email whatsapp' },
  { id: 'planos', nome: 'Planos e preços', icone: 'crown', desc: 'Assinar, ver ou cancelar o seu plano.', extra: 'assinar pagamento pix cartao cancelar plano' },
  { id: 'area', nome: 'Trocar de área', icone: 'repeat', desc: 'Trabalhista, Administrativa, Bancária e outras.', extra: 'area trocar mudar' }
];
const busca = { termo: '', questoes: [], total: 0, carregando: false, erro: '', aberto: false, cardAberto: null, pedido: 0 };
let temporizadorBusca = null;

function semAcentos(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
function palavrasBusca(t) { return semAcentos(t).split(/[^a-z0-9]+/).filter(p => p.length >= 2).slice(0, 6); }
function casaBusca(texto, palavras) { const n = semAcentos(texto); return palavras.length > 0 && palavras.every(p => n.includes(p)); }
// Destaca as palavras encontradas (sem perder os acentos do texto original).
function realcar(texto, palavras) {
  const t = String(texto || '');
  let norm = ''; for (const c of t) norm += (semAcentos(c)[0] || c);   // um caractere por caractere, para as posições baterem
  const marcar = new Array(t.length).fill(false);
  palavras.forEach(p => { let i = norm.indexOf(p); while (i >= 0) { for (let k = i; k < i + p.length; k++) marcar[k] = true; i = norm.indexOf(p, i + 1); } });
  let saida = '', dentro = false;
  [...t].forEach((c, i) => {
    if (marcar[i] && !dentro) { saida += '<mark class="bg-yellow-300 text-indigo-950 rounded px-0.5">'; dentro = true; }
    if (!marcar[i] && dentro) { saida += '</mark>'; dentro = false; }
    saida += esc(c);
  });
  return saida + (dentro ? '</mark>' : '');
}
// Trecho curto em volta da primeira palavra encontrada.
function trechoBusca(texto, palavras, tam = 150) {
  const t = String(texto || '').replace(/[*_]+/g, '').replace(/\s+/g, ' ').trim();
  const i = palavras.length ? semAcentos(t).indexOf(palavras[0]) : -1;
  const ini = Math.max(0, i - 50);
  return (ini > 0 ? '…' : '') + t.slice(ini, ini + tam) + (ini + tam < t.length ? '…' : '');
}

function abrirBusca() {
  if (busca.aberto) { const c = document.getElementById('busca-campo'); if (c) c.focus(); return; }
  busca.aberto = true;
  const fundo = document.createElement('div');
  fundo.id = 'busca-fundo';
  fundo.className = 'fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 sm:pt-20';
  fundo.onclick = e => { if (e.target === fundo) fecharBusca(); };
  fundo.innerHTML = `<div role="dialog" aria-label="Buscar" class="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[75vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
    <div class="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
      <i data-lucide="search" class="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0"></i>
      <input id="busca-campo" type="search" autocomplete="off" placeholder="Buscar questões, concursos, tópicos, flashcards..." value="${esc(busca.termo)}"
        oninput="digitarBusca(this.value)" class="flex-1 min-w-0 bg-transparent outline-none text-base py-1 text-slate-900 dark:text-white placeholder:text-slate-500">
      ${area() ? `<button onclick="fecharBusca(); semAcesso() ? abrir('planos') : abrirPainelFiltros()" class="shrink-0 text-xs font-bold px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 bg-indigo-100 dark:bg-slate-800 text-indigo-700 dark:text-slate-100"><i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i>Filtros${contarFiltros() ? `<span class="min-w-4 h-4 px-1 rounded-full bg-indigo-600 text-white text-[10px] inline-flex items-center justify-center">${contarFiltros()}</span>` : ''}</button>` : ''}
      <button onclick="fecharBusca()" class="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">Fechar</button>
    </div>
    <div id="busca-resultados" class="overflow-y-auto p-3 sm:p-4 space-y-4"></div>
  </div>`;
  document.body.appendChild(fundo);
  document.body.style.overflow = 'hidden';
  desenharBusca(); icones();
  setTimeout(() => { const c = document.getElementById('busca-campo'); if (c) { c.focus(); c.select(); } }, 30);
}
function fecharBusca() {
  const f = document.getElementById('busca-fundo'); if (f) f.remove();
  busca.aberto = false; document.body.style.overflow = '';
}
function digitarBusca(v) {
  busca.termo = v; busca.cardAberto = null;
  desenharBusca();
  clearTimeout(temporizadorBusca);
  temporizadorBusca = setTimeout(buscarQuestoes, 350);
}
async function buscarQuestoes() {
  const palavras = palavrasBusca(busca.termo), pedido = ++busca.pedido;
  busca.questoes = []; busca.total = 0; busca.erro = '';
  if (!palavras.length || !usandoAPI || !area() || semAcesso()) { busca.carregando = false; desenharBusca(); return; }
  busca.carregando = true; desenharBusca();
  try {
    const r = await pegar(`/busca?q=${encodeURIComponent(busca.termo)}&area=${encodeURIComponent(estado.areaId)}`);
    if (pedido !== busca.pedido) return;   // o aluno continuou digitando
    busca.questoes = r.questoes; busca.total = r.total;
  } catch (e) {
    if (pedido !== busca.pedido) return;
    busca.erro = e.status === 429 ? 'Muitas buscas seguidas. Espere alguns segundos.' : 'Não foi possível buscar nas questões agora.';
  }
  busca.carregando = false; desenharBusca();
}

function grupoBusca(titulo, icone, itens, rodape = '') {
  if (!itens.length && !rodape) return '';
  return `<section><h3 class="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2"><i data-lucide="${icone}" class="w-3.5 h-3.5"></i>${titulo}</h3>
    <div class="space-y-1.5">${itens.join('')}</div>${rodape}</section>`;
}
const ITEM_BUSCA = 'w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200 dark:border-slate-700 block';

function desenharBusca() {
  const caixa = document.getElementById('busca-resultados'); if (!caixa) return;
  const palavras = palavrasBusca(busca.termo);
  if (!palavras.length) {
    caixa.innerHTML = `<div class="text-sm text-slate-600 dark:text-slate-400 space-y-2 p-1">
      <p>Digite uma ou mais palavras. A busca procura em:</p>
      <ul class="grid sm:grid-cols-2 gap-1.5 text-xs">
        <li class="flex gap-2"><i data-lucide="check-square" class="w-4 h-4 text-indigo-500"></i>Questões da sua área</li>
        <li class="flex gap-2"><i data-lucide="list-checks" class="w-4 h-4 text-indigo-500"></i>Matérias e tópicos do edital</li>
        <li class="flex gap-2"><i data-lucide="layers" class="w-4 h-4 text-indigo-500"></i>Flashcards</li>
        <li class="flex gap-2"><i data-lucide="compass" class="w-4 h-4 text-indigo-500"></i>Ferramentas do site</li>
      </ul>
      <p class="text-xs text-slate-500">Exemplos: <button onclick="exemploBusca('férias')" class="underline">férias</button>, <button onclick="exemploBusca('crase')" class="underline">crase</button>, <button onclick="exemploBusca('aviso prévio')" class="underline">aviso prévio</button>, <button onclick="exemploBusca('cronograma')" class="underline">cronograma</button>. Acentos não importam.</p>
    </div>`;
    icones(); return;
  }
  const temArea = !!area();
  // Ferramentas e atalhos
  const ferramentas = [...ATALHOS_BUSCA, ...MODULOS.filter(m => m.grupo !== 'breve')]
    .filter(m => casaBusca(`${m.nome} ${m.desc} ${m.extra || ''}`, palavras)).slice(0, 5)
    .map(m => `<button onclick="irBuscaModulo('${m.id}')" class="${ITEM_BUSCA} flex items-center gap-3">
      <i data-lucide="${m.icone}" class="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0"></i>
      <span class="min-w-0"><strong class="block text-sm text-slate-900 dark:text-white">${realcar(m.nome, palavras)}</strong><span class="block text-xs text-slate-600 dark:text-slate-400 truncate">${esc(m.desc)}</span></span></button>`);
  // Concursos publicados: órgão, banca ou estado
  const itensConcursos = ((typeof conc !== 'undefined' && conc.lista) || []).filter(c => casaBusca(`${c.orgao} ${c.banca} ${c.uf}`, palavras)).slice(0, 4)
    .map(c => `<button onclick="irBuscaConcurso(${c.id})" class="${ITEM_BUSCA}">
      <strong class="block text-sm text-slate-900 dark:text-white">${realcar(c.orgao, palavras)}</strong>
      <span class="text-xs text-slate-600 dark:text-slate-400">${c.banca ? `Banca ${realcar(c.banca, palavras)}` : 'Concurso'}${c.inscricoes_fim ? ` · inscrições até ${dataConc(c.inscricoes_fim)}` : ''}</span></button>`);
  // Matérias e tópicos do edital da área
  const mats = temArea ? materiasDaArea() : [];
  const materias = mats.filter(m => MATERIAS[m] && casaBusca(MATERIAS[m].nome, palavras)).slice(0, 4)
    .map(m => `<button onclick="irBuscaMateria('${m}')" class="${ITEM_BUSCA}">
      <strong class="block text-sm text-slate-900 dark:text-white">${realcar(MATERIAS[m].nome, palavras)}</strong>
      <span class="text-xs text-slate-600 dark:text-slate-400">${totalDaMateria(m).toLocaleString('pt-BR')} questões · ${MATERIAS[m].topicos.length} tópicos no edital · toque para treinar</span></button>`);
  const topicos = [];
  mats.forEach(m => (MATERIAS[m] ? MATERIAS[m].topicos : []).forEach((t, i) => { if (casaBusca(t, palavras)) topicos.push({ m, t, i }); }));
  const marcas = typeof marcasEdital === 'function' ? marcasEdital() : {};
  const itensTopicos = topicos.slice(0, 6).map(x => `<button onclick="irBuscaTopico('${x.m}', ${x.i})" class="${ITEM_BUSCA}">
      <span class="block text-sm text-slate-900 dark:text-white">${marcas[x.m + ':' + x.i] ? '<span class="text-emerald-600" title="Já estudado">✓</span> ' : ''}${realcar(x.t, palavras)}</span>
      <span class="text-xs text-slate-600 dark:text-slate-400">${esc(MATERIAS[x.m].nome)} · edital</span></button>`);
  // Flashcards
  const cards = temArea ? baralho().filter(c => casaBusca(`${c.frente} ${c.verso}`, palavras)) : [];
  const itensCards = cards.slice(0, 6).map((c, i) => `<button onclick="alternarCardBusca(${i})" class="${ITEM_BUSCA}">
      <span class="block text-sm font-semibold text-slate-900 dark:text-white">${realcar(c.frente, palavras)}</span>
      ${busca.cardAberto === i ? `<span class="block mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-sm text-emerald-800 dark:text-emerald-300">${realcar(String(c.verso).replace(/<[^>]+>/g, ''), palavras)}</span>`
        : `<span class="text-xs text-slate-600 dark:text-slate-400">${esc(MATERIAS[c.materia] ? MATERIAS[c.materia].nome : '')} · toque para ver a resposta</span>`}</button>`);
  // Questões (servidor)
  let rodapeQuestoes = '';
  if (!temArea) rodapeQuestoes = '<p class="text-xs text-slate-500 p-1">Escolha sua área para buscar nas questões.</p>';
  else if (semAcesso()) rodapeQuestoes = '<p class="text-xs text-slate-500 p-1">A busca nas questões fica disponível com um plano ativo.</p>';
  else if (busca.carregando) rodapeQuestoes = '<p class="text-xs text-slate-500 p-1 flex items-center gap-2"><i data-lucide="loader" class="w-3.5 h-3.5 animate-spin"></i>Procurando nas questões...</p>';
  else if (busca.erro) rodapeQuestoes = `<p class="text-xs text-rose-600 p-1">${esc(busca.erro)}</p>`;
  else if (!busca.questoes.length) rodapeQuestoes = '<p class="text-xs text-slate-500 p-1">Nenhuma questão com essas palavras.</p>';
  else if (busca.total > busca.questoes.length) rodapeQuestoes = `<p class="text-xs text-slate-500 p-1">Mostrando ${busca.questoes.length.toLocaleString('pt-BR')} de ${busca.total.toLocaleString('pt-BR')}. Acrescente palavras para achar mais rápido.</p>`;
  const r = respostas();
  const itensQuestoes = busca.carregando ? [] : busca.questoes.map((q, i) => `<button onclick="irBuscaQuestao(${i})" class="${ITEM_BUSCA}">
      <span class="flex flex-wrap items-center gap-x-2 text-[11px] font-bold text-indigo-700 dark:text-indigo-400 mb-1">${esc(q.materia_nome)}${q.fonte ? `<span class="font-normal text-slate-500">${esc(q.fonte)}</span>` : ''}${r[q.id] ? '<span class="text-emerald-600">· já respondida</span>' : ''}</span>
      <span class="block text-sm text-slate-800 dark:text-slate-200">${realcar(trechoBusca(q.enunciado, palavras), palavras)}</span></button>`);
  const tituloQ = `Questões${busca.total ? ` (${busca.total.toLocaleString('pt-BR')})` : ''}`;
  const html = [
    grupoBusca('Concursos', 'megaphone', itensConcursos),
    grupoBusca('Ferramentas', 'compass', ferramentas),
    grupoBusca('Matérias', 'book-open', materias),
    grupoBusca(`Tópicos do edital${topicos.length > 6 ? ` (${topicos.length})` : ''}`, 'list-checks', itensTopicos),
    grupoBusca(`Flashcards${cards.length > 6 ? ` (6 de ${cards.length})` : ''}`, 'layers', itensCards),
    grupoBusca(tituloQ, 'check-square', itensQuestoes, rodapeQuestoes)
  ].join('');
  caixa.innerHTML = html;
  icones();
}
function exemploBusca(t) { const c = document.getElementById('busca-campo'); if (c) { c.value = t; c.focus(); } digitarBusca(t); }
function alternarCardBusca(i) { busca.cardAberto = busca.cardAberto === i ? null : i; desenharBusca(); }

// ---------- busca grande da tela inicial ----------
// O campo abre a busca geral e "Filtros" abre o painel do Caderno; os atalhos são as duas matérias com mais questões da área, Português e bancas.
function blocoBuscaInicio() {
  const chip = (texto, acao, icone) => `<button onclick="${acao}" class="toque shrink-0 whitespace-nowrap px-4 py-1.5 rounded-full text-sm font-semibold bg-white dark:bg-slate-900 text-indigo-900 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:border-indigo-600 dark:hover:border-yellow-300 inline-flex items-center gap-1.5"><i data-lucide="${icone}" class="w-4 h-4"></i>${texto}</button>`;
  const nome = primeiroNome(), ligados = contarFiltros();
  return `<section class="pt-1">
    <h1 class="text-[21px] sm:text-4xl lg:text-[26px] xl:text-4xl font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white">${nome ? `${esc(nome)}, o` : 'O'} que vamos estudar hoje?</h1>
    <div class="mt-4 sm:mt-5 w-full flex items-center gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-indigo-600 dark:hover:border-yellow-300">
      <button onclick="abrirBusca()" class="flex-1 min-w-0 h-11 pl-2.5 flex items-center gap-3 text-left rounded-xl">
        <i data-lucide="search" class="max-sm:hidden w-5 h-5 shrink-0 text-slate-900 dark:text-slate-200"></i>
        <span class="min-w-0 truncate text-[13px] sm:text-base lg:max-xl:text-sm text-slate-500 dark:text-slate-400">Matéria, banca ou concurso</span>
      </button>
      <button onclick="semAcesso() ? abrir('planos') : abrirPainelFiltros()" class="shrink-0 h-11 px-3 sm:px-4 rounded-xl inline-flex items-center gap-1.5 sm:gap-2 bg-indigo-100 hover:bg-indigo-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-indigo-700 dark:text-slate-100 font-bold text-sm sm:text-base"><i data-lucide="sliders-horizontal" class="w-4 h-4"></i>Filtros${ligados ? `<span class="min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-[11px] inline-flex items-center justify-center" aria-label="${ligados} em uso">${ligados}</span>` : ''}</button>
      <button onclick="abrirBusca()" aria-label="Buscar" class="shrink-0 h-11 max-sm:w-11 sm:px-6 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 font-extrabold text-base inline-flex items-center justify-center"><i data-lucide="search" class="sm:hidden w-5 h-5"></i><span class="max-sm:hidden">Buscar</span></button>
    </div>
    <div class="mt-3.5 flex gap-2 overflow-x-auto max-sm:-mr-4 max-sm:pr-4 sm:flex-wrap sem-barra">
      ${chip('Resolver questões', "abrir('questoes')", 'check-square')}
      ${chip('Montar cronograma', "abrir('cronograma')", 'calendar-days')}
      ${chip('Revisar flashcards', "abrir('flashcards')", 'layers')}
      ${chip('Ver meu desempenho', "abrir('desempenho')", 'trophy')}
      ${chip('Ver concursos', "abrir('concursos')", 'megaphone')}
      ${chip('Estudar com IA', "document.getElementById('cartao-ia').scrollIntoView({ behavior: 'smooth', block: 'center' })", 'message-circle')}
    </div>
  </section>`;
}

// ---------- para onde cada resultado leva ----------
function irBuscaConcurso(id) { fecharBusca(); conc.aberto = id; abrir('concursos'); }
function irBuscaModulo(id) {
  fecharBusca();
  if (id === 'area') trocarArea(); else abrir(id);
}
function irBuscaMateria(m) { fecharBusca(); treinarMateria(m); if (QUESTOES.filter(q => q.materia === m).length < Math.min(LOTE_QUESTOES, totalDaMateria(m))) carregarMaisQuestoes(); }
function irBuscaTopico(m, i) {
  fecharBusca();
  const d = ler(); if ((d.editalAbertos || {})[m] === false) { d.editalAbertos[m] = true; salvar(d); }
  abrir('edital');
  setTimeout(() => {
    const alvo = [...document.querySelectorAll('#painel label')].find(l => l.textContent.trim() === MATERIAS[m].topicos[i].trim());
    if (!alvo) return;
    alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    alvo.classList.add('ring-2', 'ring-yellow-400', 'rounded-lg', 'bg-yellow-100', 'dark:bg-yellow-900/40');
    setTimeout(() => alvo.classList.remove('ring-2', 'ring-yellow-400', 'bg-yellow-100', 'dark:bg-yellow-900/40'), 2500);
  }, 400);
}
function irBuscaQuestao(i) {
  const q = busca.questoes[i]; if (!q) return;
  fecharBusca();
  acrescentarQuestoes([q]); aplicarGabaritos();
  estado.filtroMateria = q.materia;
  const pos = questoesFiltradas().findIndex(x => x.id === q.id);
  estado.qIdx = pos >= 0 ? pos : 0;
  estado.escolhida = null; estado.riscadas = new Set();
  abrir('questoes');
  setTimeout(rolarParaQuestao, 100);
}

// Atalhos de teclado: Ctrl+K (ou Cmd+K) e "/" abrem; Esc fecha.
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && busca.aberto) { fecharBusca(); return; }
  const digitando = /^(input|textarea|select)$/i.test((e.target.tagName || '')) || e.target.isContentEditable;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !digitando)) {
    if (estadoConteudo !== 'ok' || !document.getElementById('btn-busca') || document.getElementById('btn-busca').offsetParent === null) return;
    e.preventDefault(); abrirBusca();
  }
});
