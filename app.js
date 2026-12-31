// =====================================================================
// ENSINO PLUS CONCURSOS — LÓGICA DA PÁGINA
// Todo o conteúdo (matérias, áreas, questões, flashcards, textos) vem da API; nada fica escrito na página.
// O progresso do aluno fica na conta (sync.js), com uma cópia neste navegador (localStorage).
// =====================================================================

// ---------- ARMAZENAMENTO ----------
const CHAVE = 'ensinoplus-concursos-v2';
function ler() { try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch (e) { return {}; } }
function salvar(d) { try { localStorage.setItem(CHAVE, JSON.stringify(d)); } catch (e) {} }
function dataISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function hoje() { return dataISO(new Date()); }
function esc(t) { const div = document.createElement('div'); div.textContent = t == null ? '' : String(t); return div.innerHTML; }
// Texto com Markdown simples (negrito, itálico, sublinhado e quebras de linha). Escapa tudo antes,
// então é seguro para conteúdo vindo de fora (questões da QAPI).
function md(t) {
  return esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<u>$1</u>')
    .replace(/(^|[\s(])\*(?!\s)([^*\n]+?)\*(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>')
    .replace(/\n/g, '<br>');
}
function icones() { if (window.lucide) lucide.createIcons(); }

// ---------- CONTEÚDO (preenchido pela API em carregarDaAPI) ----------
const MATERIAS = {};
const AREAS = [];
const MATERIAS_COMUNS = [];
const QUESTOES = [];
const FLASHCARDS = [];
let estadoConteudo = 'carregando'; // carregando | ok | erro

// ---------- ESTADO ----------
const estado = {
  modulo: 'inicio',
  areaId: ler().areaId || null,
  filtroMateria: 'todas',
  qIdx: 0,
  escolhida: null,
  riscadas: new Set(),
  cardAtual: null,
  cardVirado: false,
  carregandoQuestoes: false,
  reportando: null,
  tipoAnalise: 'reclamacao',
  semente: ''
};
function area() { return AREAS.find(a => a.id === estado.areaId) || null; }
function materiasDaArea() {
  const a = area();
  if (a && a.so_materias) return a.materias.filter(m => MATERIAS[m]);   // área só com as próprias matérias
  return a ? [...MATERIAS_COMUNS, ...a.materias.filter(m => !MATERIAS_COMUNS.includes(m))] : [...MATERIAS_COMUNS];
}

// ---------- CORES (classes completas para o Tailwind reconhecer) ----------
const COR = {
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300',
  slate: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
  rose: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  cyan: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
};
const CARTAO = 'bg-white dark:bg-slate-900/90 backdrop-blur-sm rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm dark:shadow-none';
const BOTAO = 'px-4 py-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 font-bold text-xs shadow-lg shadow-yellow-500/25 inline-flex items-center justify-center gap-2 transition-colors';
const BOTAO2 = 'px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors';

// ---------- MÓDULOS ----------
const MODULOS = [
  { id: 'questoes', cor: 'indigo', nome: 'Caderno de Questões', icone: 'check-square', grupo: 'pratica', desc: 'Questões da sua área e das matérias básicas, com comentários dos alunos e cartão de respostas.' },
  { id: 'flashcards', cor: 'emerald', nome: 'Flashcards de Revisão', icone: 'layers', grupo: 'pratica', desc: 'Cartões de memorização que voltam na hora certa conforme sua avaliação.' },
  { id: 'baixadas', cor: 'emerald', nome: 'Questões Baixadas', icone: 'download', grupo: 'pratica', desc: 'Baixe questões neste aparelho e resolva mesmo sem internet. As respostas entram no seu desempenho.' },
  { id: 'apostilas', cor: 'blue', nome: 'Biblioteca de Apostilas', icone: 'book-open', grupo: 'pratica', desc: 'Apostilas por concurso e cadernos de cada matéria, para salvar e imprimir.' },
  { id: 'redacao', cor: 'orange', nome: 'Redação e Discursiva', icone: 'pen-line', grupo: 'pratica', desc: 'Folha pautada com contador de linhas e roteiro de autoavaliação pelos critérios das bancas.' },
  { id: 'cronograma', cor: 'indigo', nome: 'Meu Cronograma', icone: 'calendar-days', grupo: 'estrategia', desc: 'Informe a data da prova, as horas por dia e os dias da semana: o site monta sua trilha de estudos.' },
  { id: 'concursos', cor: 'emerald', nome: 'Concursos Abertos', icone: 'megaphone', grupo: 'estrategia', desc: 'Datas, vagas, salários e cidades de prova de cada concurso, tirados do edital oficial.' },
  { id: 'edital', cor: 'blue', nome: 'Matérias do edital', icone: 'list-checks', grupo: 'estrategia', desc: 'Checklist das matérias e tópicos da sua área, com a porcentagem já estudada.' },
  { id: 'desempenho', cor: 'amber', nome: 'Minhas Estatísticas', icone: 'trophy', grupo: 'estrategia', desc: 'Seu acerto por tópico comparado com o que cada banca cobra, evolução por semana e pontos fracos.' },
  { id: 'mapa', cor: 'orange', nome: 'O que mais cai na prova', icone: 'flame', grupo: 'estrategia', desc: 'Veja quais matérias e tópicos mais caem em cada banca e treine direto o que pesa mais.' },
  { id: 'pegadinhas', cor: 'violet', nome: 'Marcador de Pegadinhas', icone: 'search-check', grupo: 'estrategia', desc: 'Cole qualquer texto de estudo e veja destacadas as palavras que as bancas usam para enganar.' },
  { id: 'recursos', cor: 'cyan', nome: 'Modelo de Recurso', icone: 'file-text', grupo: 'estrategia', desc: 'Monte o texto do recurso contra o gabarito preliminar a partir dos seus argumentos.' },
  { id: 'tutor', cor: 'slate', nome: 'Tutor com IA', icone: 'message-circle', grupo: 'breve', desc: 'Conversa com perguntas e correções em tempo real.' },
  { id: 'podcast', cor: 'slate', nome: 'Resumos em Áudio', icone: 'headphones', grupo: 'breve', desc: 'Resumos narrados para ouvir no trânsito ou na academia.' }
];

// ---------- MENUS (topo no computador, barra embaixo no celular) ----------
const MENUS = [
  { id: 'estudar', nome: 'Estudar', icone: 'target', desc: 'Treinar a matéria: questões, revisão e seu plano de estudos.', itens: ['apostilas', 'questoes', 'flashcards', 'cronograma', 'desempenho', 'mapa', 'redacao', 'baixadas', 'pegadinhas'] },
  { id: 'editais', nome: 'Concursos e editais', icone: 'megaphone', desc: 'Extra para quem já escolheu a prova: concursos abertos, editais e recursos.', itens: ['concursos', 'edital', 'recursos'] }
];
const MAIS_USADAS = ['questoes', 'flashcards', 'edital', 'desempenho'];
function moduloPorId(id) { return MODULOS.find(m => m.id === id); }
function pctEdital() {
  const marcas = marcasEdital(); let f = 0, t = 0;
  materiasDaArea().forEach(m => { const tops = (MATERIAS[m] && MATERIAS[m].topicos) || []; t += tops.length; f += tops.filter((_, i) => marcas[m + ':' + i]).length; });
  return t ? Math.round(f / t * 100) : 0;
}
// Número útil ao lado de cada ferramenta (só quando já há área escolhida).
function infoModulo(id) {
  if (!area()) return '';
  try {
    if (id === 'questoes') { const n = materiasDaArea().reduce((t, m) => t + totalDaMateria(m), 0); return n ? n.toLocaleString('pt-BR') + ' na sua área' : ''; }
    if (id === 'flashcards') { const n = pendentes().length; return n ? n.toLocaleString('pt-BR') + ' para hoje' : 'nenhum para hoje'; }
    if (id === 'edital') return pctEdital() + '% estudado';
    if (id === 'baixadas' && typeof lerPacotes === 'function') { const n = lerPacotes().length; return n ? n + (n === 1 ? ' pacote' : ' pacotes') : 'sem internet'; }
    if (id === 'desempenho') { const d = sequenciaDias(); return d + (d === 1 ? ' dia seguido' : ' dias seguidos'); }
  } catch (e) {}
  return '';
}
function itemMenu(id) {
  const m = moduloPorId(id), info = infoModulo(id);
  return `<button onclick="fecharMenus(); abrir('${m.id}')" class="w-full text-left flex items-start gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 ${estado.modulo === m.id ? 'bg-slate-100 dark:bg-slate-800' : ''}">
    <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${COR[m.cor] || COR.indigo}"><i data-lucide="${m.icone}" class="w-4 h-4"></i></span>
    <span class="min-w-0"><span class="flex flex-wrap items-center gap-x-2 text-sm font-bold text-slate-900 dark:text-white">${m.nome}${info ? `<span class="text-[10px] font-bold text-indigo-600 dark:text-yellow-300">${info}</span>` : ''}</span>
    <span class="block text-[11px] leading-snug text-slate-600 dark:text-slate-400 mt-0.5">${m.desc}</span></span>
  </button>`;
}
function grupoMenu(g, comTitulo) {
  return `<div>${comTitulo ? `<p class="px-2.5 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">${g.nome}</p>` : `<p class="px-2.5 pt-1 pb-2 text-xs font-semibold text-indigo-700 dark:text-yellow-300">${g.desc}</p>`}${g.itens.map(itemMenu).join('')}</div>`;
}
function menuDoModulo(id) { const g = MENUS.find(x => x.itens.includes(id)); return g ? g.id : id; }
function renderMenus() {
  const atual = menuDoModulo(estado.modulo);
  const ativo = 'bg-white/20 dark:bg-slate-800';
  const topo = document.getElementById('menu-topo');
  const aberto = topo && topo.querySelector('[data-painel]:not([hidden])');
  if (topo) topo.innerHTML = `<button onclick="fecharMenus(); abrir('inicio')" class="px-2.5 2xl:px-3 py-2 rounded-xl inline-flex items-center gap-1.5 hover:bg-white/15 dark:hover:bg-slate-800 ${atual === 'inicio' ? ativo : ''}"><i data-lucide="home" class="w-4 h-4"></i>Início</button>` +
    MENUS.map(g => `<div class="relative" data-menu><button onclick="alternarMenu('${g.id}')" class="px-2.5 2xl:px-3 py-2 rounded-xl inline-flex items-center gap-1.5 hover:bg-white/15 dark:hover:bg-slate-800 ${atual === g.id ? ativo : ''}">${g.nome}<i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>
      <div id="menu-${g.id}" data-painel hidden class="absolute left-0 top-full mt-2 w-[380px] p-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl text-slate-900 dark:text-slate-100 font-normal"></div></div>`).join('');
  if (aberto) alternarMenu(aberto.id.replace('menu-', ''));   // mantém aberto o menu que o aluno abriu
  const barra = document.getElementById('barra-celular');
  if (barra) barra.innerHTML = [{ id: 'inicio', nome: 'Início', icone: 'home' }, ...MENUS].map(g => `<button onclick="${g.id === 'inicio' ? "fecharMenus(); abrir('inicio')" : `abrirFolhaMenu('${g.id}')`}" class="flex flex-col items-center gap-0.5 pt-2 pb-2.5 ${atual === g.id ? 'text-indigo-600 dark:text-yellow-300' : 'text-slate-500 dark:text-slate-400'}"><span class="px-4 py-1 rounded-full ${atual === g.id ? 'bg-indigo-100 dark:bg-yellow-400/15' : ''}"><i data-lucide="${g.icone}" class="w-5 h-5"></i></span>${g.nome}</button>`).join('');
}
function alternarMenu(id) {
  const p = document.getElementById('menu-' + id); if (!p) return;
  const abrirEste = p.hidden;
  fecharMenus();
  if (abrirEste) { p.innerHTML = grupoMenu(MENUS.find(g => g.id === id)); p.hidden = false; icones(); }
}
function fecharMenus() { document.querySelectorAll('[data-painel]').forEach(p => { p.hidden = true; }); fecharFolha(); }
document.addEventListener('click', e => { if (!e.target.closest('[data-menu]')) document.querySelectorAll('[data-painel]').forEach(p => { p.hidden = true; }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenus(); });
// Janela que sobe de baixo no celular e fica no meio da tela no computador.
function abrirFolha(titulo, html) {
  fecharFolha();
  const el = document.createElement('div');
  el.id = 'folha';
  el.className = 'fixed inset-0 z-[70] flex items-end xl:items-center justify-center bg-slate-950/60 xl:p-6';
  el.onclick = e => { if (e.target === el) fecharFolha(); };
  el.innerHTML = `<div role="dialog" aria-label="${titulo}" class="w-full xl:max-w-4xl max-h-[85vh] overflow-y-auto rounded-t-3xl xl:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 pb-6 shadow-2xl text-slate-900 dark:text-slate-100">
    <div class="flex items-center justify-between mb-2"><h2 class="text-base font-extrabold px-2.5">${titulo}</h2><button onclick="fecharFolha()" aria-label="Fechar" class="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"><i data-lucide="x" class="w-4 h-4"></i></button></div>${html}</div>`;
  // A página de trás para de rolar (entrada.css); o espaço da barra de rolagem fica guardado para nada pular de lugar.
  const raiz = document.documentElement;
  raiz.style.paddingRight = (innerWidth - raiz.clientWidth) + 'px';
  document.body.appendChild(el);
  icones();
}
function fecharFolha() { const f = document.getElementById('folha'); if (f) { f.remove(); document.documentElement.style.paddingRight = ''; } }
function abrirFolhaMenu(id) { const g = MENUS.find(x => x.id === id); abrirFolha(g.nome, `<div class="xl:max-w-md">${grupoMenu(g)}</div>`); }
function abrirTodasFerramentas() {
  const breve = MODULOS.filter(m => m.grupo === 'breve').map(m => m.nome).join(' e ');
  abrirFolha('Todas as ferramentas', `<div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">${MENUS.map(g => grupoMenu(g, true)).join('')}</div>
`);
}
// Botão "Área" do topo: sem área, leva à escolha na tela inicial; com área, abre a lista para trocar.
function trocarArea() {
  if (!area()) { abrir('inicio', true); return; }
  abrirFolha('Trocar de área', `<div class="grid sm:grid-cols-2 gap-2">${AREAS.map(x => {
    const sel = x.id === estado.areaId;
    return `<button onclick="fecharFolha(); escolherArea('${x.id}', 'questoes')" class="text-left p-3 rounded-xl border ${sel ? 'border-indigo-600 dark:border-yellow-400 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'}">
      <span class="flex items-center gap-2.5"><span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${COR[x.cor] || COR.indigo}"><i data-lucide="${x.icone}" class="w-4 h-4"></i></span><strong class="text-sm">${x.nome}</strong>${sel ? '<span class="ml-auto text-[10px] font-bold text-indigo-600 dark:text-yellow-300">ATUAL</span>' : ''}</span>
      <span class="block text-[11px] text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">${x.descricao}</span></button>`;
  }).join('')}</div>`);
}

// ---------- CELULAR COM CARA DE APP ----------
// Barra do topo dentro das ferramentas: seta de voltar, nome da tela e busca.
function renderBarraApp() {
  const b = document.getElementById('barra-app');
  if (!b) return;
  const em = estado.modulo !== 'inicio';
  b.hidden = !em;
  if (!em) return;
  const t = tituloApp || { titulo: (moduloPorId(estado.modulo) || {}).nome || 'Ensino Plus Concursos' };
  b.innerHTML = `<div class="h-14 px-2 flex items-center gap-1 text-white">
    <button onclick="${t.voltar || "abrir('inicio')"}" aria-label="Voltar" class="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-white/15 active:bg-white/30"><i data-lucide="arrow-left" class="w-6 h-6"></i></button>
    <div class="min-w-0 flex-1 px-1.5"><p class="font-extrabold text-base leading-tight truncate">${t.titulo}</p>${t.rotulo ? `<p class="text-[11px] text-indigo-100 dark:text-slate-400 truncate">${t.rotulo}</p>` : ''}</div>
    <button onclick="abrirBusca()" aria-label="Buscar" class="w-10 h-10 shrink-0 rounded-full flex items-center justify-center active:bg-white/15"><i data-lucide="search" class="w-5 h-5"></i></button>
  </div>`;
}
// Convite para instalar o site como app (só no celular, fora do app instalado, no máximo a cada 3 dias).
let pedidoInstalar = null, sugeriuInstalar = false;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalar = e; });
function appInstalado() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function talvezSugerirInstalar() {
  if (appInstalado() || innerWidth >= 768) return;
  let depois = 0;
  try { depois = +localStorage.getItem('instalar-depois') || 0; } catch (e) {}
  if (Date.now() < depois) return;
  setTimeout(() => { if (estado.modulo === 'inicio' && !document.getElementById('folha')) mostrarInstalar(); }, 5000);
}
function adiarInstalar(dias) { try { localStorage.setItem('instalar-depois', String(Date.now() + dias * 864e5)); } catch (e) {} }
function mostrarInstalar() {
  adiarInstalar(3);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const passos = ios
    ? [['share', 'Toque em <b>Compartilhar</b> na barra do Safari'], ['square-plus', 'Escolha <b>Adicionar à Tela de Início</b>'], ['check', 'Toque em <b>Adicionar</b>. Pronto!']]
    : [['ellipsis-vertical', 'Toque no menu <b>⋮</b> do navegador'], ['smartphone', 'Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>'], ['check', 'Confirme. Pronto!']];
  abrirFolha('Instale o app', `<div class="space-y-4 px-1">
    <div class="flex items-center gap-3"><img src="icone-192.png" alt="" class="w-14 h-14 rounded-2xl"><p class="text-sm text-slate-600 dark:text-slate-400">Abra a sala de estudos direto da tela do celular, em tela cheia, sem a barra do navegador. Não ocupa espaço: é o mesmo site.</p></div>
    ${pedidoInstalar && !ios
      ? `<button onclick="instalarAgora()" class="w-full h-12 rounded-2xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 font-extrabold text-sm inline-flex items-center justify-center gap-2"><i data-lucide="download" class="w-4 h-4"></i>Instalar agora</button>`
      : passos.map(([ic, t]) => `<div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-100 dark:bg-slate-800"><span class="w-9 h-9 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><i data-lucide="${ic}" class="w-5 h-5"></i></span><p class="text-sm">${t}</p></div>`).join('')}
    <button onclick="adiarInstalar(14); fecharFolha()" class="w-full py-2 text-xs font-semibold text-slate-500">Agora não</button>
  </div>`);
}
async function instalarAgora() {
  if (!pedidoInstalar) return;
  pedidoInstalar.prompt();
  const r = await pedidoInstalar.userChoice;
  pedidoInstalar = null;
  fecharFolha();
  if (r.outcome !== 'accepted') adiarInstalar(14);
}

// ---------- TESTE GRÁTIS E PLANO ----------
// Quem decide é o servidor (api/main.py, situacao_acesso). Aqui só mostramos o resultado.
let cobrancaAtiva = false, diasDeTeste = 2, diasNoCartaoDoSite = 30;
let acesso = null;   // { liberado, motivo, teste_ate }; null = sem conta ou ainda não sabemos
function semAcesso() { return !!(acesso && !acesso.liberado); }
function definirAcesso(a) { acesso = a; mostrarFaixaAcesso(); }
// O servidor respondeu que o acesso acabou (o teste pode terminar com a página aberta).
function acessoEncerrado() {
  if (!semAcesso()) definirAcesso({ liberado: false, motivo: 'encerrado', teste_ate: null });
  abrir('planos');
}
function tempoRestante(ate) {
  const min = Math.max(0, Math.floor((new Date(ate) - Date.now()) / 60000)), h = Math.floor(min / 60), d = Math.floor(h / 24);
  const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
  if (d >= 1) return `falta${d === 1 && !(h % 24) ? '' : 'm'} ${n(d, 'dia', 'dias')}${h % 24 ? ' e ' + n(h % 24, 'hora', 'horas') : ''}`;
  return h >= 1 ? `falta${h === 1 ? '' : 'm'} ${n(h, 'hora', 'horas')}` : `falta${min === 1 ? '' : 'm'} ${n(min, 'minuto', 'minutos')}`;
}
function mostrarFaixaAcesso() {
  const el = document.getElementById('faixa-acesso');
  if (!el) return;
  const teste = acesso && acesso.motivo === 'teste' && acesso.teste_ate, fim = acesso && acesso.motivo === 'encerrado';
  el.hidden = !(teste || fim);
  if (teste) el.innerHTML = `Teste grátis: ${tempoRestante(acesso.teste_ate)}. <button onclick="abrir('planos')" class="underline font-extrabold">Ver planos</button>`;
  if (fim) el.innerHTML = `Seu teste grátis terminou. <button onclick="abrir('planos')" class="underline font-extrabold">Assinar para continuar</button>`;
}
setInterval(mostrarFaixaAcesso, 60000);

// ---------- NAVEGAÇÃO ----------
function abrir(modulo, rolarParaAreas) {
  if (estadoConteudo !== 'ok') { telaConteudo(); return; }
  if (typeof destinoDoLink === 'function') modulo = destinoDoLink(modulo);
  if (semAcesso() && !['inicio', 'perfil', 'planos', 'desempenho', 'concursos'].includes(modulo)) modulo = 'planos';
  if (modulo !== 'inicio' && modulo !== 'perfil' && modulo !== 'planos' && !area()) { modulo = 'inicio'; rolarParaAreas = true; }
  // Só volta ao topo quando troca de tela. Marcar, riscar, confirmar etc. redesenham a mesma tela e mantêm a posição.
  const trocouDeTela = estado.modulo !== modulo;
  estado.modulo = modulo;
  tituloApp = null;
  const render = {
    inicio: renderInicio, questoes: renderQuestoes, flashcards: renderFlashcards, redacao: renderRedacao,
    cronograma: () => renderCronograma(), edital: () => paginaEdital(), simulado: () => renderEstatisticas(), desempenho: () => renderEstatisticas(), pegadinhas: renderPegadinhas, recursos: renderRecursos,
    baixadas: () => renderBaixadas(), apostilas: () => renderApostilas(),
    mapa: () => renderMapa(),
    concursos: () => renderConcursos(),
    perfil: () => renderPerfil(),
    planos: () => renderPlanos()
  }[modulo] || renderInicio;
  render();
  renderLateral();
  // Tela inicial com área escolhida ocupa a largura toda (sem a coluna da direita).
  const cheia = estado.modulo === 'inicio' && !!area();
  const pn = document.getElementById('painel'), lt = document.getElementById('lateral');
  pn.classList.toggle('lg:col-span-8', !cheia); pn.classList.toggle('lg:col-span-12', cheia); lt.hidden = cheia;
  if (trocouDeTela) fecharMenus();
  document.body.classList.toggle('em-ferramenta', estado.modulo !== 'inicio');
  renderBarraApp();
  if (typeof avisoConexao === 'function') avisoConexao();
  if (estado.modulo === 'inicio' && area() && !sugeriuInstalar) { sugeriuInstalar = true; talvezSugerirInstalar(); }   // redesenho em segundo plano não fecha a janela aberta
  atualizarCabecalho();
  icones();
  if (rolarParaAreas) { const el = document.getElementById('bloco-areas'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else if (trocouDeTela) window.scrollTo({ top: 0, behavior: 'smooth' });
}
// Leva a tela até o início da questão (usado ao ir para outra questão).
function rolarParaQuestao() { const el = document.getElementById('painel'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function atualizarCabecalho() {
  mostrarCronometro();
  const a = area();
  document.getElementById('label-area').textContent = a ? `Área: ${a.nome}` : 'Escolha sua área';
  renderMenus();
  // Botão Planos do topo só na tela inicial; nas outras telas ele fica dentro do perfil.
  const bp = document.getElementById('btn-planos'); if (bp) bp.style.display = estado.modulo === 'inicio' ? '' : 'none';
}
// destino: tela aberta depois da escolha (a janela "Trocar de área" leva direto ao Caderno de Questões).
function escolherArea(id, destino = 'inicio') {
  const mudou = estado.areaId !== id;
  estado.areaId = id;
  estado.filtroMateria = 'todas';
  if (mudou && typeof limparFiltrosCaderno === 'function') limparFiltrosCaderno(false);
  estado.qIdx = 0;
  const d = ler(); d.areaId = id; salvar(d);
  if (mudou) carregarQuestoesArea();
  abrir(destino);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
let tituloApp = null;   // nome da tela atual, usado na barra de app do celular
// Cartão do conector MCP na tela inicial (o botão Baixar Questões agora fica na barra de cima).
function baixarENovidade() {
  return typeof cartaoClaude === 'function' ? cartaoClaude() : '';
}
function cabecalhoModulo(rotulo, titulo, sub, semVoltar) {
  tituloApp = { rotulo, titulo };
  return `<div class="pb-4 border-b border-slate-200 dark:border-slate-800 mb-5">
    ${semVoltar ? '' : `<button onclick="abrir('inicio')" class="max-md:hidden toque mb-4 inline-flex items-center gap-2 pl-3 pr-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 dark:bg-yellow-400 dark:hover:bg-yellow-300 text-white dark:text-indigo-950 font-bold text-sm shadow-md"><i data-lucide="arrow-left" class="w-5 h-5"></i> Voltar ao início</button>`}
    <span class="block text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">${rotulo}</span>
    <h2 class="text-xl font-bold text-slate-900 dark:text-white mt-0.5">${titulo}</h2>
    ${sub ? `<p class="text-xs text-slate-600 dark:text-slate-400 mt-1">${sub}</p>` : ''}
  </div>`;
}

// ---------- INÍCIO ----------
const AREA_FOCO = 'trabalhista';   // área em destaque na página inicial
function cartaoFoco(x) {
  const sel = x.id === estado.areaId;
  const especificas = x.materias.filter(m => MATERIAS[m] && (x.so_materias || !MATERIAS_COMUNS.includes(m)));
  const comuns = x.so_materias ? [] : MATERIAS_COMUNS.filter(m => MATERIAS[m]);
  const total = [...comuns, ...especificas].reduce((t, m) => t + totalDaMateria(m), 0);
  return `<div class="rounded-2xl border-2 ${sel ? 'border-indigo-600 dark:border-yellow-400' : 'border-indigo-500/60'} bg-white/90 dark:bg-slate-900/90 p-5 sm:p-6 space-y-4 shadow-sm">
    <div class="flex items-start gap-3">
      <span class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${COR[x.cor] || COR.indigo}"><i data-lucide="${x.icone}" class="w-5 h-5"></i></span>
      <div class="min-w-0">
        ${sel ? '<span class="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300">Sua área</span>' : ''}
        <h3 class="text-lg font-extrabold text-slate-900 dark:text-white leading-tight">Área ${x.nome}</h3>
        <p class="text-sm text-slate-600 dark:text-slate-400 mt-1">${x.descricao}</p>
      </div>
    </div>
    <div class="flex flex-wrap gap-1.5">${especificas.map(m => `<span class="text-[11px] font-semibold px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">${MATERIAS[m].nome}</span>`).join('')}</div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      ${total ? `<p class="text-sm"><strong>${total.toLocaleString('pt-BR')} questões</strong> ${x.so_materias ? (especificas.length > 1 ? 'nessas matérias' : 'nesta matéria') : 'nessas matérias e nas básicas'}</p>` : '<span></span>'}
      <button onclick="escolherArea('${x.id}')" class="${BOTAO} w-full sm:w-auto">${sel ? 'Ir para a mesa de estudos' : 'Estudar esta área'}</button>
    </div>
  </div>`;
}
function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
function primeiroNome() {
  const n = (typeof perfil !== 'undefined' && perfil && perfil.nome) || (typeof usuario !== 'undefined' && usuario && usuario.nome) || '';
  const p = n.trim().split(/\s+/)[0] || '';
  return p ? p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1).toLocaleLowerCase('pt-BR') : '';
}
function resumoProgresso() {
  const porMateria = estatisticas();
  let total = 0, acertos = 0;
  Object.values(porMateria).forEach(s => { total += s.total; acertos += s.acertos; });
  return { total, pct: total ? Math.round(acertos / total * 100) : null, dias: sequenciaDias(), cards: pendentes().length };
}
function numeroDestaque(valor, rotulo, cor, corRotulo = 'text-slate-500 dark:text-slate-400') {
  return `<div class="min-w-0"><p class="text-2xl font-extrabold tracking-tight ${cor}">${valor}</p><p class="text-[11px] ${corRotulo}">${rotulo}</p></div>`;
}
function cartaoAreaSite(g) {
  const principal = g.id === 'estudar';
  const frase = principal ? 'Quero estudar' : 'Concursos e editais';
  const linhas = g.itens.slice(0, principal ? 4 : 3).map(id => {
    const m = moduloPorId(id), info = infoModulo(id);
    return `<button onclick="abrir('${m.id}')" class="w-full text-left flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
      <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${COR[m.cor] || COR.indigo}"><i data-lucide="${m.icone}" class="w-4 h-4"></i></span>
      <span class="min-w-0 flex-1"><span class="block text-sm font-bold text-slate-900 dark:text-white">${m.nome}${info ? `<span class="ml-2 text-[10px] font-bold text-indigo-600 dark:text-yellow-300">${info}</span>` : ''}</span><span class="block text-[11px] leading-snug text-slate-600 dark:text-slate-400">${m.desc}</span></span></button>`;
  }).join('');
  return `<section class="${CARTAO} !p-5 space-y-2 flex flex-col ${principal ? 'lg:col-span-2 border-2 !border-indigo-600 dark:!border-yellow-400' : ''}">
    <div class="flex items-center gap-3 pb-1"><span class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${principal ? 'bg-indigo-600 text-yellow-300' : 'bg-slate-200 dark:bg-slate-800 text-indigo-700 dark:text-yellow-300'}"><i data-lucide="${g.icone}" class="w-5 h-5"></i></span>
      <div class="min-w-0"><h3 class="${principal ? 'text-xl' : 'text-base'} font-extrabold leading-tight text-slate-900 dark:text-white">${frase}${principal ? '' : '<span class="ml-2 align-middle text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-yellow-300 text-indigo-950">Bônus</span>'}</h3><p class="text-xs text-slate-600 dark:text-slate-400">${g.desc}</p></div></div>
    ${linhas}
    <button onclick="abrirFolhaMenu('${g.id}')" class="${BOTAO2} mt-auto">Ver tudo em ${g.nome}</button>
  </section>`;
}
function renderInicio() {
  const a = area();
  // No destaque: a área que o aluno escolheu; quem ainda não escolheu vê a área foco do site.
  const foco = a || AREAS.find(x => x.id === AREA_FOCO);
  const cardsArea = AREAS.filter(x => x !== foco).map(x => {
    const sel = x.id === estado.areaId;
    return `<button onclick="escolherArea('${x.id}')" class="cartao-clicavel text-left p-4 rounded-2xl border ${sel ? 'border-indigo-600 dark:border-yellow-400 ring-2 ring-indigo-200 dark:ring-yellow-400/30 bg-indigo-50/80 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90'}">
      <div class="flex items-center gap-2.5">
        <span class="w-9 h-9 rounded-xl flex items-center justify-center ${COR[x.cor] || COR.indigo}"><i data-lucide="${x.icone}" class="w-4 h-4"></i></span>
        <strong class="text-sm text-slate-900 dark:text-white">${x.nome}</strong>
        ${sel ? '<span class="ml-auto text-[10px] font-bold text-indigo-600 dark:text-yellow-300">SELECIONADA</span>' : ''}
      </div>
      <p class="text-[11px] text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">${x.descricao}</p>
    </button>`;
  }).join('');

  const blocoAreas = `<div id="bloco-areas" class="space-y-3 scroll-mt-24">
      <h2 class="text-sm font-bold text-slate-900 dark:text-white">${a ? 'Trocar de área' : 'Qual é a sua área?'}</h2>
      ${foco ? cartaoFoco(foco) : ''}
      ${foco && cardsArea ? '<h3 class="text-xs font-bold uppercase tracking-wider text-slate-500 pt-3">Outras áreas</h3>' : ''}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${cardsArea}</div>
    </div>`;

  const atalho = id => {
    const m = moduloPorId(id), info = infoModulo(id);
    return `<button onclick="abrir('${m.id}')" class="${CARTAO} !p-3.5 sm:!p-4 cartao-clicavel text-left flex flex-col sm:flex-row items-start gap-2 sm:gap-3">
      <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${COR[m.cor] || COR.indigo}"><i data-lucide="${m.icone}" class="w-5 h-5"></i></span>
      <span class="min-w-0"><span class="block text-sm font-bold text-slate-900 dark:text-white">${m.nome}</span>
      ${info ? `<span class="block text-[11px] font-bold text-indigo-600 dark:text-yellow-300">${info}</span>` : ''}
      <span class="block text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1">${m.desc}</span></span>
    </button>`;
  };
  const outras = MODULOS.filter(m => m.grupo !== 'breve' && !MAIS_USADAS.includes(m.id)).map(m => m.nome);
  const breve = MODULOS.filter(m => m.grupo === 'breve').map(m => m.nome).join(' e ');

  const data = typeof hojePorExtenso === 'function' ? hojePorExtenso() : '';
  const nome = primeiroNome();

  if (!a) {
    document.getElementById('painel').innerHTML = `
      <div class="${CARTAO} !p-7 sm:!p-9 relative overflow-hidden">
        <div aria-hidden="true" class="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-yellow-400/20 blur-2xl"></div>
        <p class="relative text-xs font-semibold text-indigo-600 dark:text-yellow-300 flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-yellow-400"></span>${data}</p>
        <h1 class="relative text-2xl sm:text-4xl font-extrabold tracking-tight mt-3 leading-tight">${nome ? `${saudacao()}, ${esc(nome)}!` : 'Sua sala de estudos para concursos'}</h1>
        <p class="relative text-sm text-slate-600 dark:text-slate-400 mt-2 max-w-2xl">Escolha sua área para montar a sala de estudos com as matérias certas. Há áreas para concursos trabalhistas, administrativos, bancários, fiscais, da saúde e outros.</p>
      </div>
      ${blocoAreas}
      <div id="bloco-modulos"></div>`;
    return;
  }

  const p = resumoProgresso();
  const totalArea = materiasDaArea().reduce((t, m) => t + totalDaMateria(m), 0);

  document.getElementById('painel').innerHTML = `
    <div class="grid lg:grid-cols-2 gap-x-6 gap-y-5 items-start">
    <div class="space-y-4 min-w-0">
    ${typeof blocoTour === 'function' ? blocoTour() : ''}${blocoBuscaInicio()}
    ${semAcesso() ? blocoAcessoEncerrado() : ''}
    <div class="rounded-2xl p-5 sm:p-8 relative overflow-hidden bg-indigo-600 dark:bg-indigo-700 text-white shadow-xl shadow-indigo-600/25">
      <div aria-hidden="true" class="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-yellow-400/25 blur-2xl"></div>
      <p class="relative text-xs font-semibold text-yellow-300 flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-yellow-300"></span>${data}</p>
      <h2 class="relative text-2xl sm:text-3xl font-extrabold tracking-tight mt-3">${saudacao()}!</h2>
      <p class="relative text-sm text-indigo-100 mt-1">Área ${esc(a.nome)}</p>
      <button onclick="trocarArea()" class="md:hidden relative mt-3 inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-white/15 active:bg-white/25"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>Trocar de área<i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>
      ${blocoContinuar()}
      <div class="numeros-resumo relative grid grid-cols-4 gap-2 sm:gap-4 mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-white/20">
        ${numeroDestaque(p.total.toLocaleString('pt-BR'), 'questões respondidas', 'text-white', 'text-indigo-100')}
        ${numeroDestaque(p.pct === null ? '—' : p.pct + '%', 'de acertos', 'text-yellow-300', 'text-indigo-100')}
        ${numeroDestaque(p.dias + (p.dias === 1 ? ' dia' : ' dias'), 'seguidos estudando', 'text-white', 'text-indigo-100')}
        ${numeroDestaque(p.cards.toLocaleString('pt-BR'), 'flashcards para hoje', 'text-yellow-300', 'text-indigo-100')}
      </div>
      ${typeof fraseDoDia === 'function' ? `<p class="relative mt-5 pt-4 border-t border-white/20 text-sm italic text-indigo-100">“${esc(fraseDoDia())}”</p>` : ''}
    </div>
    ${typeof blocoMeusConcursos === 'function' ? blocoMeusConcursos() : ''}
    </div>
    ${blocoNovidades()}
    </div>
    ${baixarENovidade()}
    <div id="bloco-modulos" class="scroll-mt-24"></div>
`;
}

// ---------- QUESTÕES ----------
function questoesFiltradas() {
  const mats = materiasDaArea();
  return QUESTOES.filter(q => (estado.filtroMateria === 'todas' ? mats.includes(q.materia) : q.materia === estado.filtroMateria));
}
function respostas() { return ler().respostas || {}; }
function mudarFiltro(v) {
  estado.filtroMateria = v; estado.qIdx = 0; abrir('questoes');
  // matéria ainda pouco carregada: busca o primeiro lote dela
  if (v !== 'todas' && QUESTOES.filter(q => q.materia === v).length < Math.min(LOTE_QUESTOES, totalDaMateria(v))) carregarMaisQuestoes();
}
function totalDaMateria(m) { return (MATERIAS[m] && MATERIAS[m].total_questoes) || 0; }
function materiaPorId() { const mapa = {}; QUESTOES.forEach(q => { mapa[q.id] = q.materia; }); return mapa; }
function renderQuestoes() {
  const lista = questoesFiltradas();
  const todasDaArea = materiasDaArea();
  const filtrando = typeof temFiltroAvancado === 'function' && temFiltroAvancado();
  const totalM = m => filtrando ? totalCaderno(m) : totalDaMateria(m);
  const mats = (typeof materiasDoSite === 'function' ? materiasDoSite() : todasDaArea).filter(m => (totalM(m) > 0 && (typeof materiaNaLista !== 'function' || materiaNaLista(m))) || m === estado.filtroMateria);
  const nCarregadas = m => QUESTOES.filter(q => q.materia === m).length;
  const cargaArea = QUESTOES.filter(q => todasDaArea.includes(q.materia)).length;
  const totalArea = filtrando && totalFiltro != null ? totalFiltro : todasDaArea.reduce((t, m) => t + totalM(m), 0);
  const cargaAtual = estado.filtroMateria === 'todas' ? cargaArea : nCarregadas(estado.filtroMateria);
  const totalAtual = estado.filtroMateria === 'todas' ? totalArea : totalM(estado.filtroMateria);
  const faltam = cargaAtual < totalAtual;
  const filtro = `${typeof barraFiltros === 'function' ? barraFiltros() : ''}<div class="space-y-1.5"><label class="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2 flex-wrap">Matéria:
    <select onchange="mudarFiltro(this.value)" class="text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5">
      <option value="todas" ${estado.filtroMateria === 'todas' ? 'selected' : ''}>${filtrando ? 'Todas com estes filtros' : 'Todas da minha área'} (${cargaArea.toLocaleString('pt-BR')} de ${totalArea.toLocaleString('pt-BR')})</option>
      ${[['Minha área', mats.filter(m => todasDaArea.includes(m))], ['Outras matérias', mats.filter(m => !todasDaArea.includes(m))]].filter(g => g[1].length).map(([g, l]) => `<optgroup label="${g}">${l.map(m => `<option value="${m}" ${estado.filtroMateria === m ? 'selected' : ''}>${MATERIAS[m].nome} (${nCarregadas(m) ? nCarregadas(m).toLocaleString('pt-BR') + ' de ' : ''}${totalM(m).toLocaleString('pt-BR')})</option>`).join('')}</optgroup>`).join('')}
    </select></label>
    ${faltam || estado.carregandoQuestoes ? `<p class="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">${estado.carregandoQuestoes ? 'Carregando questões...' : `Carregadas ${cargaAtual.toLocaleString('pt-BR')} de ${totalAtual.toLocaleString('pt-BR')}. A cada visita a sala sorteia um conjunto novo.`}
      ${faltam && !estado.carregandoQuestoes ? `<button onclick="carregarMaisQuestoes()" class="toque font-bold text-indigo-600 dark:text-indigo-400 hover:underline">Carregar mais ${Math.min(LOTE_QUESTOES, totalAtual - cargaAtual)}</button>` : ''}</p>` : ''}</div>`;
  if (!lista.length) {
    document.getElementById('painel').innerHTML = `<div class="${CARTAO}">${cabecalhoModulo('Prática ativa', 'Caderno de Questões')}${filtro}<p class="text-sm text-slate-600 dark:text-slate-400 mt-4">${estado.carregandoQuestoes ? 'Carregando as questões da sua área...' : filtrando ? '' : 'Ainda não há questões cadastradas para esta matéria.'}</p>${!estado.carregandoQuestoes && filtrando ? semResultadoFiltros() : ''}</div>`;
    return;
  }
  if (estado.qIdx >= lista.length) estado.qIdx = 0;
  const q = lista[estado.qIdx];
  const resp = respostas()[q.id];
  const alternativas = Object.entries(q.alternativas).map(([letra, texto]) => {
    let cls = 'border-slate-300 dark:border-slate-700 hover:border-indigo-400';
    if (resp) {
      if (letra === resp.escolha && !resp.acertou) cls = 'border-rose-400 bg-rose-50 dark:bg-rose-950/40';
      if (letra === q.correta && (resp.acertou || resp.revelada)) cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
    } else if (estado.escolhida === letra) cls = 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 ring-1 ring-indigo-400';
    const riscada = estado.riscadas.has(letra) ? 'riscada' : '';
    return `<div class="flex items-stretch gap-2">
      <button ${resp ? 'disabled' : `onclick="marcar('${letra}')"`} class="flex-1 min-w-0 text-left p-3 rounded-xl border ${cls} text-sm flex gap-3 transition-colors">
        <span class="font-mono font-bold text-indigo-600 dark:text-indigo-400">${letra})</span><span class="min-w-0 ${riscada}">${md(texto)}</span>
      </button>
      ${resp ? '' : `<button onclick="riscar('${letra}')" title="Riscar alternativa" class="px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-rose-600"><i data-lucide="strikethrough" class="w-4 h-4"></i></button>`}
    </div>`;
  }).join('');

  let retorno = '';
  if (resp && resp.acertou) {
    retorno = `<div class="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-sm space-y-1"><strong class="text-emerald-800 dark:text-emerald-300">Resposta correta! Letra ${q.correta}.</strong>${q.comentario ? `<p class="text-slate-700 dark:text-slate-300">${md(q.comentario)}</p>` : ''}</div>`;
  } else if (resp) {
    retorno = `<div class="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-sm space-y-3">
      <strong class="text-rose-800 dark:text-rose-300">Você errou esta questão.</strong>
      <div class="flex flex-wrap gap-2">
        <button onclick="revelar()" class="${BOTAO2}" title="Mostra a letra certa em verde nas alternativas"><i data-lucide="eye" class="w-4 h-4"></i> Mostrar resposta</button>
        ${q.comentario ? `<button onclick="document.getElementById('explicacao').classList.toggle('hidden')" class="${BOTAO2}" title="Mostra a fundamentação da questão"><i data-lucide="book-open" class="w-4 h-4"></i> Mostrar explicação</button>` : ''}
        ${podePorEmAnalise(q) ? `<button onclick="abrirReporteComo('proposta')" class="${BOTAO_ANALISE}" title="Proponha a resposta que você acha certa, com a fundamentação"><i data-lucide="lightbulb" class="w-4 h-4"></i> Discordo do gabarito</button>` : ''}
      </div>
      ${q.comentario ? `<p id="explicacao" class="hidden text-slate-700 dark:text-slate-300">${md(q.comentario)}</p>` : ''}
    </div>`;
  }

  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Prática ativa', 'Caderno de Questões', 'Questões da sua área e das matérias básicas, com comentários dos alunos.')}
    ${filtro}
    <div class="flex items-center justify-between text-xs flex-wrap gap-2">
      <span class="font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Questão ${estado.qIdx + 1} de ${lista.length}</span>
      <div class="flex items-center gap-2 flex-wrap">
        ${typeof botaoFavorita === 'function' ? botaoFavorita(q) : ''}
        ${podePorEmAnalise(q) ? `<button onclick="abrirReporte()" title="Achou erro? Reclame ou proponha uma resposta melhor" class="${BOTAO_ANALISE} py-1"><i data-lucide="search-check" class="w-3.5 h-3.5"></i> Pôr em análise</button>` : ''}
        <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${MATERIAS[q.materia].nome}</span>
      </div>
    </div>
    ${origemQuestao(q)}
    ${seloAnalise(q)}
    ${textoBase(q)}
    <p class="text-base leading-relaxed text-slate-900 dark:text-white">${md(q.enunciado)}</p>
    <div class="space-y-2">${alternativas}</div>
    ${resp ? '' : `<button id="btn-confirmar" onclick="confirmar()" class="${BOTAO} w-full max-md:sticky max-md:bottom-[76px] max-md:z-20 max-md:py-3.5 max-md:text-sm max-md:shadow-xl"><i data-lucide="check" class="w-4 h-4"></i> Confirmar resposta</button>`}
    ${retorno}
    ${resp && typeof proximoPasso === 'function' ? proximoPasso() : ''}
    ${resp ? '<div id="comentarios"></div>' : ''}
    <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
      <button onclick="navegar(-1)" class="${BOTAO2}"><i data-lucide="chevron-left" class="w-4 h-4"></i> Anterior</button>
      <button onclick="salvarComoCard()" class="${BOTAO2}"><i data-lucide="layers" class="w-4 h-4"></i> Salvar como flashcard</button>
      <button onclick="navegar(1)" class="${BOTAO2}">Próxima <i data-lucide="chevron-right" class="w-4 h-4"></i></button>
    </div>
    ${caixaReporte(q)}
  </div>`;
  if (resp) mostrarComentarios(q, resp);
}
// ---------- COMENTÁRIOS DOS ALUNOS ----------
// Só aparecem depois que o aluno responde. Se ele errou e ainda não pediu a resposta, ficam fechados,
// porque um comentário pode entregar a letra certa.
const comentariosDaQuestao = {};   // id da questão -> lista recebida do servidor
const rascunhos = {};              // id da questão -> texto que o aluno está escrevendo
function donoDaSessao() { return typeof usuario !== 'undefined' && usuario ? usuario.id : null; }
function mostrarComentarios(q, resp) {
  const el = document.getElementById('comentarios');
  if (!el || !usandoAPI) return;
  const aberto = resp.acertou || resp.revelada || estado.comentariosAbertos === q.id;
  if (!aberto) {
    el.innerHTML = `<button onclick="abrirComentarios()" class="${BOTAO2} w-full"><i data-lucide="message-circle" class="w-4 h-4"></i> Ver comentários dos alunos (podem revelar a resposta)</button>`;
    icones(); return;
  }
  const guardado = comentariosDaQuestao[q.id];
  if (!guardado || guardado.dono !== donoDaSessao()) { el.innerHTML = '<p class="text-xs text-slate-500">Carregando comentários...</p>'; buscarComentarios(q.id); return; }
  desenharComentarios(q.id);
}
function abrirComentarios() { estado.comentariosAbertos = questoesFiltradas()[estado.qIdx].id; abrir('questoes'); }
// A resposta pode chegar depois que o aluno já passou para outra questão: só desenha se ainda for a da tela.
function naTela(qid) {
  const q = estado.modulo === 'questoes' && questoesFiltradas()[estado.qIdx];
  return !!(q && q.id === qid && respostas()[qid] && document.getElementById('comentarios'));
}
async function chamarComentarios(caminho, metodo, corpo) {
  let r;
  try { r = await fetch(API + caminho, { method: metodo, headers: cabecalhos(!!corpo), body: corpo ? JSON.stringify(corpo) : undefined }); }
  catch (e) { throw new Error('Sem conexão. Tente de novo.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'Não foi possível concluir agora. Tente de novo.');
  return d;
}
async function buscarComentarios(qid) {
  const dono = donoDaSessao();
  try {
    const d = await chamarComentarios(`/questoes/${encodeURIComponent(qid)}/comentarios`, 'GET');
    comentariosDaQuestao[qid] = { dono, lista: d.comentarios };
    if (naTela(qid)) desenharComentarios(qid);
  } catch (e) {
    if (naTela(qid)) document.getElementById('comentarios').innerHTML = `<p class="text-xs text-slate-500">Não foi possível carregar os comentários. <button onclick="buscarComentarios('${esc(qid)}')" class="font-bold text-indigo-600 dark:text-indigo-400 hover:underline">Tentar de novo</button></p>`;
  }
}
function desenharComentarios(qid) {
  const lista = comentariosDaQuestao[qid].lista, logado = !!donoDaSessao();
  const item = c => `<li class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
      <div class="flex items-center gap-2 text-xs text-slate-500">
        <strong class="text-slate-800 dark:text-slate-200">${esc(c.nome)}</strong><span>${new Date(c.criado_em).toLocaleDateString('pt-BR')}</span>
        <span class="ml-auto">${c.meu ? `<button onclick="apagarComentario(${c.id})" class="toque font-semibold hover:text-rose-600">Apagar</button>`
          : c.denunciado ? 'Denunciado' : logado ? `<button onclick="denunciarComentario(${c.id})" class="toque font-semibold hover:text-rose-600">Denunciar</button>` : ''}</span>
      </div>
      <p class="text-sm text-slate-700 dark:text-slate-300 break-words">${esc(c.texto).replace(/\n/g, '<br>')}</p>
    </li>`;
  document.getElementById('comentarios').innerHTML = `<section class="space-y-3">
    <h3 class="text-sm font-bold text-slate-900 dark:text-white">Comentários dos alunos${lista.length ? ` (${lista.length})` : ''}</h3>
    ${logado ? `<form onsubmit="enviarComentario(event)" class="space-y-2">
      <label for="novo-comentario" class="sr-only">Seu comentário</label>
      <textarea id="novo-comentario" required minlength="3" maxlength="1000" rows="3" placeholder="Explique a resposta ou tire uma dúvida com os colegas" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm">${esc(rascunhos[qid] || '')}</textarea>
      <div class="flex items-center justify-between gap-2 flex-wrap"><span class="text-[11px] text-slate-500">Todos veem seu primeiro nome e a inicial do sobrenome.</span>
      <button class="${BOTAO}"><i data-lucide="send" class="w-4 h-4"></i> Comentar</button></div>
    </form>` : `<button onclick="modoLogin = 'entrar'; telaLogin()" class="${BOTAO2}"><i data-lucide="log-in" class="w-4 h-4"></i> Entre para comentar</button>`}
    ${lista.length ? `<ul class="space-y-2">${lista.map(item).join('')}</ul>` : '<p class="text-xs text-slate-500">Ninguém comentou esta questão ainda.</p>'}
  </section>`;
  const campo = document.getElementById('novo-comentario');
  if (campo) campo.oninput = () => { rascunhos[qid] = campo.value; };
  icones();
}
async function enviarComentario(ev) {
  ev.preventDefault();
  const qid = questoesFiltradas()[estado.qIdx].id, dono = donoDaSessao();
  const botao = ev.target.querySelector('button'); botao.disabled = true;
  try {
    const d = await chamarComentarios(`/questoes/${encodeURIComponent(qid)}/comentarios`, 'POST', { texto: ev.target.querySelector('textarea').value });
    delete rascunhos[qid];
    comentariosDaQuestao[qid] = { dono, lista: d.comentarios };
    if (naTela(qid)) desenharComentarios(qid);
  } catch (e) { alert(e.message); botao.disabled = false; }
}
async function apagarComentario(id) {
  if (!confirm('Apagar seu comentário?')) return;
  const qid = questoesFiltradas()[estado.qIdx].id;
  try { await chamarComentarios('/comentarios/' + id, 'DELETE'); } catch (e) { alert(e.message); return; }
  const g = comentariosDaQuestao[qid]; if (g) g.lista = g.lista.filter(c => c.id !== id);
  if (naTela(qid)) desenharComentarios(qid);
}
async function denunciarComentario(id) {
  if (!confirm('Denunciar este comentário para a administração?')) return;
  const qid = questoesFiltradas()[estado.qIdx].id;
  try { await chamarComentarios(`/comentarios/${id}/denunciar`, 'POST'); } catch (e) { alert(e.message); return; }
  const g = comentariosDaQuestao[qid], c = g && g.lista.find(x => x.id === id); if (c) c.denunciado = true;
  if (naTela(qid)) desenharComentarios(qid);
}
// ---------- QUESTÃO EM ANÁLISE (reclamação ou proposta de resposta melhor) ----------
const MOTIVOS_REPORTE = [['gabarito', 'Gabarito errado'], ['enunciado', 'Erro no enunciado ou nas alternativas'], ['explicacao', 'Explicação errada ou faltando'], ['desatualizada', 'Questão desatualizada (lei mudou)'], ['outro', 'Outro problema']];
const MINHAS_ANALISES = {};   // id da questão -> último pedido do aluno (situação e resposta da administração)
async function carregarMinhasAnalises() {
  if (!usandoAPI || typeof tokenAtual === 'undefined' || !tokenAtual) return;
  try {
    const lista = await pegar('/minhas-analises');
    Object.keys(MINHAS_ANALISES).forEach(k => delete MINHAS_ANALISES[k]);
    lista.forEach(a => { MINHAS_ANALISES[a.questao] = a; });
    if (estado.modulo === 'questoes') abrir('questoes');
  } catch (e) {}
}
// Selo mostrado a todos enquanto algum aluno tiver um pedido aberto sobre a questão.
function seloAnalise(q) {
  if (!q.em_analise) return '';
  return `<div class="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
    <i data-lucide="search-check" class="w-4 h-4 shrink-0 mt-0.5"></i>
    <span><strong>Questão em análise.</strong> Um aluno questionou o gabarito ou o texto desta questão, e a equipe está revisando.</span>
  </div>`;
}
const BOTAO_ANALISE = 'toque px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50';
// Pode pôr em análise: com conta, sem o formulário aberto e sem um pedido seu ainda em análise nesta questão.
function podePorEmAnalise(q) {
  if (!usandoAPI || estado.reportando === q.id) return false;
  const minha = MINHAS_ANALISES[q.id];
  if (minha) return minha.status !== 'aberto';
  return !(ler().reportes || {})[q.id];
}
function abrirReporteComo(tipo) { estado.tipoAnalise = tipo; abrirReporte(); }
function situacaoAnalise(a) {
  const nome = { aberto: ['Em análise', 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'], resolvido: ['Analisada: questão corrigida', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'], descartado: ['Analisada: questão mantida', 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'] }[a.status] || [a.status, ''];
  const pedido = a.motivo === 'proposta' ? `Você propôs a letra <strong>${esc(a.letra_proposta || '')}</strong> como resposta.` : `Sua reclamação: ${esc(a.motivo_texto || '')}.`;
  return `<div class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5 text-left">
    <div class="flex flex-wrap items-center gap-2"><i data-lucide="search-check" class="w-3.5 h-3.5"></i><span class="px-2 py-0.5 rounded-md font-semibold ${nome[1]}">${nome[0]}</span><span class="text-slate-600 dark:text-slate-400">${pedido}</span></div>
    ${a.resposta_admin ? `<p class="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-slate-800 dark:text-slate-200"><strong>Resposta da equipe:</strong> ${esc(a.resposta_admin)}</p>` : ''}
  </div>`;
}
function caixaReporte(q) {
  if (!usandoAPI) return '';
  const minha = MINHAS_ANALISES[q.id];
  const enviados = ler().reportes || {};
  if (estado.reportando !== q.id) {
    const botao = `<div class="p-3 rounded-xl border border-dashed border-amber-400 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
      <span class="text-center sm:text-left"><strong>Achou erro nesta questão?</strong> Faça uma reclamação ou proponha uma resposta melhor.</span>
      <button onclick="abrirReporte()" class="${BOTAO_ANALISE} shrink-0"><i data-lucide="search-check" class="w-4 h-4"></i> Pôr esta questão em análise</button>
    </div>`;
    if (minha) return `<div class="space-y-2">${situacaoAnalise(minha)}${minha.status !== 'aberto' ? botao : ''}</div>`;
    return enviados[q.id]
      ? `<div class="text-center"><span class="text-xs text-slate-500 inline-flex items-center gap-1.5"><i data-lucide="search-check" class="w-3.5 h-3.5"></i> Você pôs esta questão em análise. Obrigado!</span></div>`
      : botao;
  }
  const proposta = estado.tipoAnalise === 'proposta';
  const aba = (v, t, icone) => `<button type="button" onclick="estado.tipoAnalise = '${v}'; abrir('questoes')" class="flex-1 px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 ${estado.tipoAnalise === v ? 'bg-white dark:bg-slate-900 shadow text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'}"><i data-lucide="${icone}" class="w-3.5 h-3.5"></i>${t}</button>`;
  const letras = Object.keys(q.alternativas || {});
  return `<form id="form-analise" onsubmit="enviarReporte(event)" class="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 space-y-3 text-sm">
    <strong class="block text-amber-900 dark:text-amber-200">Pôr esta questão em análise</strong>
    <div class="flex gap-1 p-1 rounded-xl bg-amber-100/70 dark:bg-slate-800">${aba('reclamacao', 'Fazer uma reclamação', 'message-square-warning')}${aba('proposta', 'Propor uma resposta melhor', 'lightbulb')}</div>
    ${proposta
      ? `<div class="space-y-1.5"><span class="block font-semibold">Qual alternativa você considera correta?</span>
          <div class="flex flex-wrap gap-2">${letras.map(l => `<label class="cursor-pointer"><input type="radio" name="letra" value="${esc(l)}" class="peer sr-only"><span class="inline-flex w-10 h-10 items-center justify-center rounded-xl border-2 border-slate-300 dark:border-slate-700 font-bold peer-checked:border-amber-500 peer-checked:bg-amber-100 dark:peer-checked:bg-amber-900/50">${esc(l)}</span></label>`).join('')}</div></div>
        <textarea name="detalhe" maxlength="1000" rows="3" required minlength="10" placeholder="Por que essa é a resposta certa? Cite a lei, súmula ou artigo. Ex.: pela Súmula 410 do TST, a ação rescisória não admite reexame de provas." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"></textarea>`
      : `<div class="space-y-1.5">${MOTIVOS_REPORTE.filter(([v]) => v !== 'explicacao' || q.comentario).map(([v, t], i) => `<label class="flex items-center gap-2 cursor-pointer"><input type="radio" name="motivo" value="${v}" ${i === 0 ? 'checked' : ''}> ${t}</label>`).join('')}</div>
        <textarea name="detalhe" maxlength="1000" rows="3" placeholder="Explique em poucas palavras (opcional). Ex.: a alternativa C tem um erro de digitação." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"></textarea>`}
    <p class="text-[11px] text-slate-500">Enquanto a análise estiver aberta, a questão aparece com o selo "Em análise". A resposta da equipe aparece aqui, nesta questão.</p>
    <div class="flex justify-end gap-2">
      <button type="button" onclick="estado.reportando = null; abrir('questoes')" class="${BOTAO2}">Cancelar</button>
      <button class="${BOTAO}"><i data-lucide="send" class="w-4 h-4"></i> Enviar para análise</button>
    </div>
  </form>`;
}
function abrirReporte() {
  estado.reportando = questoesFiltradas()[estado.qIdx].id; estado.tipoAnalise = estado.tipoAnalise || 'reclamacao'; abrir('questoes');
  setTimeout(() => document.getElementById('form-analise')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
}
async function enviarReporte(ev) {
  ev.preventDefault();
  const f = ev.target; const qid = estado.reportando;
  const proposta = estado.tipoAnalise === 'proposta';
  const letra = proposta ? (f.querySelector('input[name="letra"]:checked') || {}).value : '';
  if (proposta && !letra) { alert('Escolha a alternativa que você considera correta.'); return; }
  const botao = f.querySelector('button:not([type])'); botao.disabled = true;
  const motivo = proposta ? 'proposta' : f.motivo.value;
  try {
    const r = await fetch(`${API}/questoes/${encodeURIComponent(qid)}/reportar`, {
      method: 'POST', headers: cabecalhos(true), body: JSON.stringify({ motivo, detalhe: f.detalhe.value, letra: letra || '' })
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof corpo.detail === 'string' ? corpo.detail : 'Não foi possível enviar agora. Tente de novo.');
    const d = ler(); d.reportes = d.reportes || {}; d.reportes[qid] = hoje(); salvar(d);
    const q = QUESTOES.find(x => x.id === qid); if (q) q.em_analise = true;
    if (typeof tokenAtual !== 'undefined' && tokenAtual) MINHAS_ANALISES[qid] = { questao: qid, motivo, letra_proposta: letra || null, status: 'aberto', motivo_texto: proposta ? 'Proposta de resposta melhor' : (MOTIVOS_REPORTE.find(m => m[0] === motivo) || [, ''])[1] };
    estado.reportando = null; abrir('questoes');
  } catch (e) { alert(e.message === 'Failed to fetch' ? 'Sem conexão. Tente de novo.' : e.message); botao.disabled = false; }
}
// Banca, órgão, ano e cargo da prova (questões reais importadas da QAPI).
function origemQuestao(q) {
  const o = q.origem || {};
  const partes = [o.banca, o.orgao, o.ano].filter(Boolean).map(esc);
  const topico = q.topico === 'Temas variados' ? '' : q.topico;   // rótulo genérico não ajuda o aluno
  if (!partes.length && q.fonte !== 'QAPI' && !topico) return '';
  return `<div class="text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
    ${partes.length ? `<p><strong class="text-slate-800 dark:text-slate-200">${partes.join(' • ')}</strong>${o.cargo ? ` — ${esc(o.cargo)}` : ''}</p>` : ''}
    ${topico ? `<p>Tópico: ${esc(topico)}</p>` : o.assunto ? `<p>Assunto: ${esc(o.assunto)}</p>` : ''}
    ${q.fonte === 'QAPI' ? `<p class="text-[11px] text-slate-500">Questões fornecidas por QAPI</p>` : ''}
  </div>`;
}
// Texto de apoio que algumas questões usam (fica recolhido para não ocupar a tela).
function textoBase(q) {
  if (!q.texto_base) return '';
  return `<details open class="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3 text-sm">
    <summary class="cursor-pointer font-bold text-slate-800 dark:text-slate-200">${q.texto_titulo ? esc(q.texto_titulo) : 'Texto de apoio'}</summary>
    <div class="mt-2 leading-relaxed text-slate-700 dark:text-slate-300">${md(q.texto_base)}</div>
    ${q.texto_fonte ? `<p class="mt-2 text-[11px] text-slate-500">Fonte: ${esc(q.texto_fonte)}</p>` : ''}
  </details>`;
}
function marcar(l) { estado.escolhida = l; abrir('questoes'); }
function riscar(l) { estado.riscadas.has(l) ? estado.riscadas.delete(l) : estado.riscadas.add(l); abrir('questoes'); }
function navegar(passo) {
  const n = questoesFiltradas().length;
  estado.qIdx = (estado.qIdx + passo + n) % n;
  estado.escolhida = null; estado.riscadas = new Set();
  abrir('questoes');
  rolarParaQuestao();
}
function irParaQuestao(i) { estado.qIdx = i; estado.escolhida = null; estado.riscadas = new Set(); abrir('questoes'); rolarParaQuestao(); }
const conferindo = new Set();   // questões com a resposta a caminho
async function confirmar() {
  if (!estado.escolhida) { alert('Selecione uma alternativa antes de confirmar.'); return; }
  const q = questoesFiltradas()[estado.qIdx];
  const escolha = estado.escolhida;   // o aluno pode mudar de questão enquanto a resposta não chega
  if (conferindo.has(q.id)) return;
  if (usandoAPI && !q.correta) {
    conferindo.add(q.id);
    const botao = document.getElementById('btn-confirmar'), antes = botao ? botao.innerHTML : '';
    if (botao) { botao.disabled = true; botao.classList.add('opacity-70'); botao.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Conferindo...'; icones(); }
    try {
      const r = await fetch(`${API}/questoes/${encodeURIComponent(q.id)}/responder`, {
        method: 'POST', headers: cabecalhos(true), body: JSON.stringify({ resposta: escolha })
      });
      if (r.status === 402) { acessoEncerrado(); return; }
      if (!r.ok) throw new Error(r.status);
      const g = await r.json();
      q.correta = g.correta; q.comentario = g.comentario || '';
      const dg = ler(); dg.gabaritos = dg.gabaritos || {}; dg.gabaritos[q.id] = { correta: q.correta, comentario: q.comentario }; salvar(dg);
    } catch (e) {
      if (botao) { botao.disabled = false; botao.classList.remove('opacity-70'); botao.innerHTML = antes; }
      alert('Não foi possível corrigir agora. Verifique sua conexão e tente de novo.'); return;
    } finally { conferindo.delete(q.id); }
  }
  const d = ler();
  d.respostas = d.respostas || {};
  if (!d.respostas[q.id]) {
    d.respostas[q.id] = { escolha, acertou: escolha === q.correta, data: hoje(), materia: q.materia };
    d.dias = d.dias || [];
    if (!d.dias.includes(hoje())) d.dias.push(hoje());
    salvar(d);
  }
  const atual = estado.modulo === 'questoes' && questoesFiltradas()[estado.qIdx];
  if (!atual || atual.id !== q.id) return;   // já está em outra questão: não mexe na tela dela
  estado.escolhida = null;
  abrir('questoes');
}
function revelar() {
  const q = questoesFiltradas()[estado.qIdx];
  const d = ler();
  if (d.respostas && d.respostas[q.id]) { d.respostas[q.id].revelada = true; salvar(d); }
  abrir('questoes');
}
function refazerQuestoes() {
  if (!confirm('Apagar suas respostas e refazer as questões da sua área? Seus flashcards e o edital não são afetados.')) return;
  const d = ler(); const mats = materiasDaArea(); const mapa = materiaPorId();
  Object.keys(d.respostas || {}).forEach(id => { if (mats.includes(d.respostas[id].materia || mapa[id])) delete d.respostas[id]; });
  salvar(d); estado.qIdx = 0; abrir('questoes');
}

// ---------- FLASHCARDS (repetição espaçada simples) ----------
const DIAS_REVISAO = { errei: 1, medio: 3, facil: 7 };
function baralho() {
  const mats = materiasDaArea();
  const criados = (ler().cardsCriados || []).filter(c => mats.includes(c.materia));
  return [...FLASHCARDS.filter(c => mats.includes(c.materia)), ...criados];
}
function chaveCard(c) { return c.materia + '|' + c.frente.slice(0, 80); }
function pendentes() {
  const srs = ler().srs || {};
  return baralho().filter(c => !srs[chaveCard(c)] || srs[chaveCard(c)] <= hoje());
}
function renderFlashcards() {
  const pend = pendentes();
  const total = baralho().length;
  if (!estado.cardAtual || !pend.some(c => chaveCard(c) === estado.cardAtual)) { estado.cardAtual = pend[0] ? chaveCard(pend[0]) : null; estado.cardVirado = false; }
  const c = baralho().find(x => chaveCard(x) === estado.cardAtual);
  const corpo = !c ? `<div class="p-8 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-center space-y-2">
      <i data-lucide="party-popper" class="w-8 h-8 mx-auto text-emerald-600"></i>
      <strong class="block text-emerald-800 dark:text-emerald-300">Revisão de hoje concluída!</strong>
      <p class="text-xs text-slate-600 dark:text-slate-400">${total ? `Os ${total.toLocaleString('pt-BR')} cartões do seu baralho voltam nas datas definidas pela sua avaliação.` : 'Seu baralho ainda está vazio. Ao errar uma questão, toque em "Salvar como flashcard" para ela voltar aqui na hora certa.'}</p>${(() => { const prox = typeof tarefaPendenteTrilha === 'function' ? tarefaPendenteTrilha() : null; return prox ? `<button onclick="proximaTarefaTrilha()" class="${BOTAO} mt-2"><i data-lucide="arrow-right" class="w-4 h-4"></i> Próximo da trilha: ${esc(prox.titulo)}</button>` : `<button onclick="abrir('questoes')" class="${BOTAO} mt-2"><i data-lucide="check-square" class="w-4 h-4"></i> Resolver questões</button>`; })()}</div>` : `
    <div class="flex items-center justify-between text-xs">
      <span class="font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">${pend.length.toLocaleString('pt-BR')} para revisar hoje • ${total.toLocaleString('pt-BR')} no baralho</span>
      <span class="font-semibold text-slate-600 dark:text-slate-400">${MATERIAS[c.materia].nome}</span>
    </div>
    <button onclick="virarCard()" class="w-full min-h-[220px] p-6 rounded-2xl border-2 border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-600 bg-slate-50 dark:bg-slate-900 flex flex-col items-center justify-center gap-4 text-center">
      <span class="text-[10px] uppercase font-bold text-indigo-700 dark:text-indigo-400">${estado.cardVirado ? 'Verso • resposta' : 'Frente • clique para ver a resposta'}</span>
      <span class="text-base sm:text-lg font-bold text-slate-900 dark:text-white">${esc(c.frente)}</span>
      ${estado.cardVirado ? `<span class="text-sm text-emerald-800 dark:text-emerald-300 border-t border-slate-200 dark:border-slate-700 pt-4">${c.verso}</span>` : ''}
    </button>
    ${estado.cardVirado ? `<div class="space-y-2 text-center"><span class="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Como foi sua lembrança?</span>
      <div class="grid grid-cols-3 gap-2">
        <button onclick="avaliarCard('errei')" class="py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-300 font-bold text-xs">Errei / Difícil<span class="block text-[10px] font-normal">volta amanhã</span></button>
        <button onclick="avaliarCard('medio')" class="py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-900 text-amber-700 dark:text-amber-300 font-bold text-xs">Médio<span class="block text-[10px] font-normal">em 3 dias</span></button>
        <button onclick="avaliarCard('facil')" class="py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-bold text-xs">Acertei / Fácil<span class="block text-[10px] font-normal">em 7 dias</span></button>
      </div></div>` : '<p class="text-center text-[11px] text-slate-500">Tente lembrar a resposta antes de virar o cartão.</p>'}`;
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5 max-w-2xl">${cabecalhoModulo('Memorização ativa', 'Flashcards de Revisão')}${corpo}</div>`;
}
function virarCard() { estado.cardVirado = !estado.cardVirado; abrir('flashcards'); }
function avaliarCard(nivel) {
  const d = ler(); d.srs = d.srs || {};
  const prox = new Date(); prox.setDate(prox.getDate() + DIAS_REVISAO[nivel]);
  d.srs[estado.cardAtual] = dataISO(prox);
  if (typeof contarCardRevisado === 'function') contarCardRevisado(d);
  salvar(d);
  const resto = pendentes().filter(c => chaveCard(c) !== estado.cardAtual);
  estado.cardAtual = resto[0] ? chaveCard(resto[0]) : null;
  estado.cardVirado = false;
  abrir('flashcards');
}
function salvarComoCard() {
  const q = questoesFiltradas()[estado.qIdx];
  if (!q.correta) { alert('Responda a questão primeiro para salvá-la como flashcard com a resposta.'); return; }
  const card = { materia: q.materia, frente: q.enunciado, verso: `<strong>Letra ${q.correta}:</strong> ${md(q.alternativas[q.correta])}${q.comentario ? `<br><br>${md(q.comentario)}` : ''}` };
  const d = ler(); d.cardsCriados = d.cardsCriados || [];
  if (d.cardsCriados.some(c => chaveCard(c) === chaveCard(card))) { alert('Esta questão já está no seu baralho de flashcards.'); return; }
  d.cardsCriados.push(card); salvar(d);
  alert('Questão salva no seu baralho de flashcards. Ela já aparece na revisão de hoje.');
}

// ---------- EDITAL VERTICALIZADO ----------
function marcasEdital() { return ((ler().edital || {})[estado.areaId]) || {}; }
function renderEdital() {
  const marcas = marcasEdital();
  const mats = materiasDaArea();
  let feitos = 0, total = 0;
  const blocos = mats.map(m => {
    const tops = MATERIAS[m].topicos;
    const f = tops.filter((_, i) => marcas[m + ':' + i]).length;
    feitos += f; total += tops.length;
    const abertos = (ler().editalAbertos || {})[m] !== false;
    return `<div class="rounded-xl border border-slate-300 dark:border-slate-800 overflow-hidden">
      <button onclick="alternarMateriaEdital('${m}')" class="w-full p-3.5 bg-slate-100 dark:bg-slate-800 flex items-center justify-between text-left">
        <strong class="text-xs text-slate-900 dark:text-white">${MATERIAS[m].nome}${MATERIAS[m].comum ? ' <span class="font-normal text-slate-500">• básica</span>' : ''}</strong>
        <span class="text-xs text-slate-500 font-mono font-bold">${f} / ${tops.length} ${abertos ? '▴' : '▾'}</span>
      </button>
      ${abertos ? `<div class="p-4 space-y-2.5 text-xs">${tops.map((t, i) => `<label class="flex items-center gap-2.5 cursor-pointer"><input type="checkbox" ${marcas[m + ':' + i] ? 'checked' : ''} onchange="marcarTopico('${m}', ${i}, this.checked)" class="w-4 h-4 rounded"><span class="text-slate-800 dark:text-slate-200">${esc(t)}</span></label>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
  const pct = total ? Math.round(feitos / total * 100) : 0;
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Organização', `Matérias do edital • ${area().nome}`, 'Marque os tópicos que você já estudou. Use o edital oficial do seu concurso para conferir os tópicos exatos.')}
    <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
      <div class="flex justify-between text-xs font-bold"><span>Cobertura do conteúdo</span><span class="text-indigo-600 dark:text-indigo-400 font-mono">${feitos} de ${total} tópicos • ${pct}%</span></div>
      <div class="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden"><div class="bg-gradient-to-r from-indigo-600 to-yellow-400 h-full rounded-full transition-all" style="width:${pct}%"></div></div>
    </div>
    <div class="space-y-3">${blocos}</div>
  </div>`;
}
function marcarTopico(m, i, v) {
  const d = ler(); d.edital = d.edital || {}; d.edital[estado.areaId] = d.edital[estado.areaId] || {};
  d.edital[estado.areaId][m + ':' + i] = v; salvar(d); abrir('edital');
}
function alternarMateriaEdital(m) {
  const d = ler(); d.editalAbertos = d.editalAbertos || {};
  d.editalAbertos[m] = d.editalAbertos[m] === false; salvar(d); abrir('edital');
}

// ---------- DESEMPENHO POR MATÉRIA ----------
function estatisticas() {
  const r = respostas(); const mats = materiasDaArea(); const porMateria = {}; const mapa = materiaPorId();
  Object.entries(r).forEach(([id, x]) => {
    const m = x.materia || mapa[id];   // respostas antigas não têm a matéria: valem só se a questão estiver carregada
    if (!m || !mats.includes(m)) return;
    const s = porMateria[m] = porMateria[m] || { acertos: 0, total: 0 };
    s.total++; if (x.acertou) s.acertos++;
  });
  return porMateria;
}
function renderSimulado() {
  const st = estatisticas();
  const lista = Object.entries(st).map(([m, s]) => ({ m, pct: Math.round(s.acertos / s.total * 100), total: s.total })).sort((a, b) => a.pct - b.pct);
  const barras = !lista.length ? '<p class="text-sm text-slate-600 dark:text-slate-400">Você ainda não respondeu questões da sua área. Resolva algumas no Caderno de Questões e o diagnóstico aparece aqui.</p><button onclick="abrir(\'questoes\')" class="' + BOTAO + ' mt-3"><i data-lucide="check-square" class="w-4 h-4"></i> Resolver questões</button>' :
    lista.map(x => {
      const [cor, rot] = x.pct >= 75 ? ['emerald', 'Forte'] : x.pct >= 50 ? ['amber', 'Médio'] : ['rose', 'Ponto fraco'];
      const barra = { emerald: 'bg-emerald-500', amber: 'bg-amber-500', rose: 'bg-rose-500' }[cor];
      const txt = { emerald: 'text-emerald-600', amber: 'text-amber-600', rose: 'text-rose-600' }[cor];
      return `<div><div class="flex justify-between text-xs font-bold mb-1"><span>${MATERIAS[x.m].nome} <span class="font-normal text-slate-500">(${x.total} ${x.total === 1 ? 'questão' : 'questões'})</span></span><span class="${txt}">${x.pct}% • ${rot}</span></div>
        <div class="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden"><div class="${barra} h-full rounded-full" style="width:${x.pct}%"></div></div></div>`;
    }).join('');
  const fraca = lista[0];
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Diagnóstico individual', 'Diagnóstico de Pontos Fracos', 'Calculado com as questões que você respondeu nesta área.')}
    <div class="space-y-4">${barras}</div>
    <button onclick="${fraca ? `treinarMateria('${fraca.m}')` : "abrir('questoes')"}" class="${BOTAO} w-full"><i data-lucide="zap" class="w-4 h-4"></i> ${fraca ? `Treinar ${MATERIAS[fraca.m].nome}` : 'Ir para o Caderno de Questões'}</button>
  </div>`;
}
function treinarMateria(m) {
  estado.filtroMateria = m;
  const lista = questoesFiltradas(); const r = respostas();
  const i = lista.findIndex(q => !r[q.id]);
  estado.qIdx = i >= 0 ? i : 0;
  abrir('questoes');
  if (i < 0) {
    // as questões carregadas já foram respondidas: busca um lote novo antes de dizer que acabou
    if (lista.length < (typeof totalCaderno === 'function' ? totalCaderno(m) : totalDaMateria(m))) carregarMaisQuestoes();
    else alert(`Você já respondeu todas as questões de ${MATERIAS[m].nome}. Novas questões entram conforme o banco cresce.`);
  }
}
function sequenciaDias() {
  const set = new Set(ler().dias || []); const d = new Date(); let n = 0;
  if (!set.has(hoje())) d.setDate(d.getDate() - 1);
  while (set.has(dataISO(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderDesempenho() {
  const r = Object.values(respostas());
  const acertos = r.filter(x => x.acertou).length;
  const seq = sequenciaDias();
  const dias = (ler().dias || []).length;
  const item = (rot, val, ic) => `<div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-3"><i data-lucide="${ic}" class="w-5 h-5 text-indigo-600 dark:text-indigo-400"></i><div><span class="block text-[11px] text-slate-500 font-semibold">${rot}</span><strong class="text-lg font-mono">${val}</strong></div></div>`;
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Acompanhamento', 'Meu Desempenho', 'Todos os números vêm das suas respostas e dos dias em que você estudou.')}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      ${item('Questões respondidas', r.length, 'check-square')}
      ${item('Aproveitamento geral', r.length ? Math.round(acertos / r.length * 100) + '%' : '—', 'target')}
      ${item('Sequência de dias estudando', seq + (seq === 1 ? ' dia' : ' dias') + (seq ? ' 🔥' : ''), 'flame')}
      ${item('Dias estudados no total', dias, 'calendar-check')}
    </div>
    <p class="text-[11px] text-slate-500">Seus números ficam salvos ${typeof usuario !== 'undefined' && usuario ? 'na sua conta' : 'neste navegador'}.</p>
    <button onclick="refazerQuestoes()" class="${BOTAO2}"><i data-lucide="rotate-ccw" class="w-4 h-4"></i> Refazer as questões da minha área</button>
  </div>`;
}

// ---------- REDAÇÃO ----------
const CRITERIOS_REDACAO = [
  'Respondi exatamente ao que o tema pediu, sem fugir do assunto.',
  'O texto tem introdução, desenvolvimento e conclusão claros.',
  'Cada parágrafo traz um argumento com explicação ou exemplo.',
  'Usei conectivos para ligar as ideias (além disso, portanto, entretanto...).',
  'Revisei ortografia, acentuação, crase e concordância.',
  'Fiquei dentro do limite de linhas pedido pela banca.'
];
function renderRedacao() {
  const d = ler(); const rascunho = d.redacao || { tema: '', texto: '', checks: {} };
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Prática escrita', 'Redação e Discursiva', 'Escreva, acompanhe o tamanho do texto e faça a autoavaliação pelos critérios que as bancas usam. Seu rascunho fica salvo.')}
    <input id="red-tema" value="${esc(rascunho.tema)}" oninput="salvarRedacao()" placeholder="Tema proposto (ex.: Os desafios da saúde pública no Brasil)" class="w-full text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5">
    <textarea id="red-texto" oninput="salvarRedacao()" rows="14" placeholder="Escreva aqui sua redação ou resposta discursiva..." class="folha-pautada w-full text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-1">${esc(rascunho.texto)}</textarea>
    <div id="red-contador" class="text-xs font-mono font-bold text-slate-600 dark:text-slate-400"></div>
    <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
      <strong class="text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">Autoavaliação</strong>
      ${CRITERIOS_REDACAO.map((c, i) => `<label class="flex items-start gap-2.5 text-xs cursor-pointer"><input type="checkbox" ${rascunho.checks[i] ? 'checked' : ''} onchange="salvarRedacao()" data-crit="${i}" class="w-4 h-4 mt-0.5 rounded"><span>${c}</span></label>`).join('')}
      <p id="red-resultado" class="text-xs font-bold pt-1"></p>
    </div>
    <p class="text-[11px] text-slate-500">A correção automática com nota por IA está em desenvolvimento.</p>
  </div>`;
  atualizarContadorRedacao();
}
function salvarRedacao() {
  const checks = {}; document.querySelectorAll('[data-crit]').forEach(c => { checks[c.dataset.crit] = c.checked; });
  const d = ler(); d.redacao = { tema: document.getElementById('red-tema').value, texto: document.getElementById('red-texto').value, checks }; salvar(d);
  atualizarContadorRedacao();
}
function atualizarContadorRedacao() {
  const t = document.getElementById('red-texto').value;
  const palavras = (t.trim().match(/\S+/g) || []).length;
  const linhasAprox = Math.ceil(t.length / 70) + (t.match(/\n/g) || []).length;
  document.getElementById('red-contador').textContent = `${palavras} ${palavras === 1 ? 'palavra' : 'palavras'} • cerca de ${linhasAprox} ${linhasAprox === 1 ? 'linha' : 'linhas'} de folha de prova (≈70 caracteres por linha)`;
  const marcados = document.querySelectorAll('[data-crit]:checked').length;
  const res = document.getElementById('red-resultado');
  if (!palavras && !marcados) { res.textContent = 'Escreva seu texto e, ao terminar, marque os critérios acima.'; res.className = 'text-xs font-bold pt-1 text-slate-500'; return; }
  res.textContent = marcados === CRITERIOS_REDACAO.length ? 'Todos os critérios conferidos. Bom trabalho!' : `${marcados} de ${CRITERIOS_REDACAO.length} critérios conferidos. Revise os itens desmarcados.`;
  res.className = 'text-xs font-bold pt-1 ' + (marcados === CRITERIOS_REDACAO.length ? 'text-emerald-600' : 'text-amber-600');
}

// ---------- MARCADOR DE PEGADINHAS ----------
function renderPegadinhas() {
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Leitura atenta', 'Marcador de Pegadinhas', 'Cole um artigo de lei, um trecho de apostila ou o enunciado de uma questão. As palavras que mais derrubam candidatos ficam destacadas.')}
    <textarea id="peg-texto" rows="7" placeholder="Cole aqui o texto que você está estudando..." class="w-full text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5"></textarea>
    <button onclick="marcarPegadinhas()" class="${BOTAO}"><i data-lucide="search-check" class="w-4 h-4"></i> Marcar pegadinhas</button>
    <div class="flex flex-wrap gap-3 text-[11px]"><span class="marca-alerta">sempre, nunca, somente, vedado</span><span class="marca-excecao">salvo, exceto, ressalvado</span><span class="marca-numero">prazos e números</span></div>
    <div id="peg-resultado" class="hidden p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm leading-relaxed"></div>
  </div>`;
}
const PEGADINHAS = {"alerta": ["sempre", "nunca", "jamais", "somente", "apenas", "exclusivamente", "privativ[oa]s?", "vedad[oa]s?", "proibid[oa]s?", "obrigatóri[oa]s?", "obrigatoriamente", "todos", "todas", "nenhum", "nenhuma", "deverá", "deverão", "poderá", "poderão", "independentemente", "necessariamente"], "excecao": ["salvo", "exceto", "ressalvad[oa]s?", "ressalva", "desde que", "a não ser", "com exceção", "em regra", "via de regra"]};
function marcarPegadinhas() {
  const t = document.getElementById('peg-texto').value.trim();
  if (!t) { alert('Cole um texto para analisar.'); return; }
  let h = esc(t);
  // Limites de palavra que entendem acentos (o \b do JavaScript não reconhece "á", "ê" etc.)
  const palavras = lista => new RegExp('(^|[^\\wÀ-ÿ])(' + lista + ')(?=[^\\wÀ-ÿ]|$)', 'gi');
  const alerta = palavras(PEGADINHAS.alerta.join('|'));
  const excecao = palavras(PEGADINHAS.excecao.join('|'));
  const numero = palavras('\\d+(?:[.,]\\d+)?(?:\\s*(?:dias?|horas?|meses|mês|anos?|%|por cento))?');
  h = h.replace(numero, '$1<span class="marca-numero">$2</span>')
       .replace(alerta, '$1<span class="marca-alerta">$2</span>')
       .replace(excecao, '$1<span class="marca-excecao">$2</span>');
  const qtd = (h.match(/class="marca-/g) || []).length;
  const box = document.getElementById('peg-resultado');
  box.innerHTML = `<p class="text-xs font-bold mb-3 text-slate-600 dark:text-slate-400">${qtd === 1 ? '1 ponto de atenção encontrado' : qtd + ' pontos de atenção encontrados'}:</p>` + h.replace(/\n/g, '<br>');
  box.classList.remove('hidden');
}

// ---------- MODELO DE RECURSO ----------
function renderRecursos() {
  const campo = (id, rot, ph, tipo) => `<label class="block text-xs font-bold text-slate-700 dark:text-slate-300 space-y-1"><span>${rot}</span>${tipo === 'area' ? `<textarea id="${id}" rows="4" placeholder="${ph}" class="w-full text-sm font-normal rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5"></textarea>` : `<input id="${id}" placeholder="${ph}" class="w-full text-sm font-normal rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5">`}</label>`;
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Pós-prova', 'Modelo de Recurso contra Gabarito', 'Preencha os campos e gere o texto do recurso. Confira sempre as regras e o prazo do edital do seu concurso.')}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      ${campo('rc-concurso', 'Concurso e cargo', 'Ex.: Prefeitura de X • Assistente Administrativo')}
      ${campo('rc-questao', 'Número da questão', 'Ex.: 27')}
      ${campo('rc-gabarito', 'Gabarito preliminar', 'Ex.: Letra B')}
      ${campo('rc-pedido', 'O que você pede', 'Ex.: alteração para a letra D ou anulação')}
    </div>
    ${campo('rc-argumento', 'Seus argumentos', 'Explique por que o gabarito está errado ou a questão tem mais de uma resposta.', 'area')}
    ${campo('rc-fonte', 'Fundamento (lei, artigo, doutrina ou jurisprudência)', 'Ex.: art. 37 da Constituição Federal; autor e obra; súmula...', 'area')}
    <button onclick="gerarRecurso()" class="${BOTAO}"><i data-lucide="file-text" class="w-4 h-4"></i> Gerar texto do recurso</button>
    <div id="rc-saida" class="hidden space-y-2">
      <textarea id="rc-texto" rows="12" class="w-full text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5"></textarea>
      <button onclick="copiarRecurso()" class="${BOTAO2}"><i data-lucide="copy" class="w-4 h-4"></i> Copiar texto</button>
    </div>
  </div>`;
}
function gerarRecurso() {
  const v = id => document.getElementById(id).value.trim();
  if (!v('rc-questao') || !v('rc-argumento')) { alert('Preencha pelo menos o número da questão e os seus argumentos.'); return; }
  const texto = `À Banca Examinadora${v('rc-concurso') ? ' do concurso ' + v('rc-concurso') : ''},

Venho, respeitosamente, interpor recurso contra o gabarito preliminar da questão ${v('rc-questao')}${v('rc-gabarito') ? ', divulgado como ' + v('rc-gabarito') : ''}.

DOS FUNDAMENTOS
${v('rc-argumento')}
${v('rc-fonte') ? '\nO entendimento acima encontra amparo em: ' + v('rc-fonte') + '.\n' : ''}
DO PEDIDO
Diante do exposto, requer-se ${v('rc-pedido') || 'a revisão do gabarito da questão'}, por ser medida de justiça e de respeito aos princípios da legalidade e da isonomia entre os candidatos.

Nestes termos, pede deferimento.`;
  document.getElementById('rc-texto').value = texto;
  document.getElementById('rc-saida').classList.remove('hidden');
}
function copiarRecurso() {
  const t = document.getElementById('rc-texto');
  t.select();
  (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(() => alert('Texto copiado.')).catch(() => { document.execCommand('copy'); alert('Texto copiado.'); });
}

// ---------- LATERAL (GUIA E CARTÃO DE RESPOSTAS) ----------
const GUIAS = {
  planos: ['Compare o plano mensal e o anual.', 'O anual sai mais barato por mês.', 'No mensal, cancele a renovação quando quiser.'],
  inicio: ['Escolha a sua área (por exemplo, Trabalhista).', 'A sala separa suas matérias: as básicas + as da área.', 'Abra um módulo e comece pelo Caderno de Questões.'],
  questoes: ['Escolha a matéria no filtro (ou deixe "Todas da minha área").', 'Marque uma alternativa e clique em Confirmar.', 'Errou? Use "Mostrar resposta" para ver a letra certa.', 'Depois de responder, leia os comentários dos alunos e deixe o seu.', 'Use o ícone de risco para eliminar alternativas.', '"Salvar como flashcard" leva a questão para sua revisão.'],
  flashcards: ['Leia a frente e tente lembrar a resposta.', 'Clique no cartão para virar.', 'Avalie sua lembrança: o cartão volta amanhã, em 3 ou em 7 dias.'],
  redacao: ['Digite o tema e escreva seu texto.', 'Acompanhe palavras e linhas no contador.', 'Marque a autoavaliação antes de dar o texto por terminado.'],
  edital: ['Abra cada matéria e marque os tópicos que já estudou.', 'A barra mostra quanto do conteúdo você já cobriu.', 'Confira sempre o edital oficial do seu concurso.'],
  simulado: ['Responda questões no Caderno.', 'Volte aqui para ver o aproveitamento por matéria.', 'Use o botão para treinar a matéria mais fraca.'],
  cronograma: ['Informe a data da prova, as horas por dia e os dias de estudo.', 'Cada dia de estudo tem uma matéria; a cada 6 dias, uma revisão geral.', 'As tarefas de cada dia aparecem aqui, em "Estudo de hoje", no topo da página.'],
  desempenho: ['Seus números vêm das questões respondidas.', 'Estude um pouco todo dia para manter a sequência.'],
  pegadinhas: ['Cole um trecho de lei, apostila ou questão.', 'Vermelho: palavras absolutas (sempre, nunca, somente).', 'Amarelo: exceções (salvo, exceto).', 'Azul: prazos e números, que as bancas adoram trocar.'],
  mapa: ['Quanto mais forte a cor, mais aquela matéria pesa nas provas da banca.', 'Toque no nome da matéria para ver os tópicos.', 'Toque numa cor para treinar as questões daquela banca.', 'Escolha as bancas e o período para comparar.'],
  apostilas: ['Toque em "Gerar PDF" na matéria que quiser.', 'Confira o caderno e toque em "Salvar em PDF".', 'O material é para o seu estudo: não compartilhe.'],
  baixadas: ['Com internet, toque em "Baixar questões" e escolha as matérias.', 'Resolva o pacote mesmo sem conexão.', 'Quando a internet voltar, as respostas entram no seu desempenho.'],
  concursos: ['Pesquise pelo órgão, cargo, banca, cidade ou estado, ou use os filtros.', 'Toque num concurso para ver datas, cargos e vagas.', 'Toque em "Acompanhar concurso" para deixá-lo na tela inicial.', 'Confira sempre o edital oficial antes de se inscrever.'],
  perfil: ['Mantenha seus dados atualizados.', 'Seus dados ficam visíveis só para você e para a equipe Ensino Plus.'],
  recursos: ['Preencha os dados da questão e seus argumentos.', 'Cite a lei ou a fonte que sustenta o pedido.', 'Gere, revise e copie o texto para o sistema da banca.']
};
function renderLateral() {
  const passos = GUIAS[estado.modulo] || GUIAS.inicio;
  let html = '';
  if (estado.modulo === 'questoes') {
    const lista = questoesFiltradas(); const r = respostas();
    html += `<div class="${CARTAO} !p-5 space-y-3">
      <h3 class="font-bold text-xs uppercase tracking-wider flex items-center gap-1.5"><i data-lucide="layout-grid" class="w-4 h-4 text-indigo-600"></i> Cartão de respostas</h3>
      <div class="grid grid-cols-8 gap-1.5 max-h-72 overflow-y-auto pr-1">${lista.map((q, i) => {
        let c = 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400';
        if (r[q.id]) c = r[q.id].acertou ? 'bg-emerald-100 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300' : 'bg-rose-100 dark:bg-rose-950 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300';
        if (i === estado.qIdx) c = 'bg-yellow-400 border-yellow-500 text-indigo-950 ring-2 ring-indigo-500';
        return `<button onclick="irParaQuestao(${i})" class="aspect-square rounded-md border text-[11px] font-mono font-bold ${c}">${i + 1}</button>`;
      }).join('')}</div>
      <div class="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800"><span>🟩 acerto</span><span>🟥 erro</span><span>🟨 atual</span><span>⬜ pendente</span></div>
    </div>`;
  }
  if (estado.modulo === 'inicio' && typeof fraseDoDia === 'function') {
    html += `<div class="${CARTAO} !p-5 relative overflow-hidden">
      <div aria-hidden="true" class="absolute -right-10 -bottom-10 w-40 h-40 rounded-full bg-yellow-400/20 blur-2xl"></div>
      <p class="relative text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300">Frase do dia</p>
      <p class="relative text-lg font-extrabold leading-snug mt-2"><span class="text-yellow-500">“</span>${esc(fraseDoDia())}<span class="text-yellow-500">”</span></p>
    </div>`;
  }
  if (estado.modulo === 'inicio' && typeof cartaoClaude === 'function') html += cartaoClaude();
  html += `<div class="${CARTAO} !p-5 space-y-3">
    <h3 class="font-bold text-xs uppercase tracking-wider flex items-center gap-1.5"><i data-lucide="compass" class="w-4 h-4 text-indigo-600"></i> Guia rápido</h3>
    <ol class="space-y-2.5">${passos.map((p, i) => `<li class="flex gap-2.5 text-xs text-slate-700 dark:text-slate-300"><span class="w-5 h-5 shrink-0 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[10px]">${i + 1}</span><span>${p}</span></li>`).join('')}</ol>
  </div>`;
  const a = area();
  if (a) {
    html += `<div class="${CARTAO} !p-5 space-y-2">
      <h3 class="font-bold text-xs uppercase tracking-wider">Suas matérias • ${a.nome}</h3>
      <p class="text-[11px] text-slate-600 dark:text-slate-400">Cargos comuns: ${a.cargos.join('; ')}.</p>
      <div class="flex flex-wrap gap-1.5 pt-1">${materiasDaArea().map(m => `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-md ${MATERIAS[m].comum ? 'bg-slate-100 dark:bg-slate-800' : COR[a.cor]}">${MATERIAS[m].nome}</span>`).join('')}</div>
    </div>`;
  }
  document.getElementById('lateral').innerHTML = html;
}

// ---------- TEMA E CRONÔMETRO ----------
function corDaBarra() { const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = document.documentElement.classList.contains('dark') ? '#020617' : '#1d3fd6'; }
function alternarTema() {
  const escuro = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('theme', escuro ? 'dark' : 'light'); } catch (e) {}
  atualizarIconeTema();
  corDaBarra();
}
function atualizarIconeTema() {
  const i = document.getElementById('icone-tema');
  const escuro = document.documentElement.classList.contains('dark');
  if (i) { i.setAttribute('data-lucide', escuro ? 'sun' : 'moon'); }
  icones();
}
let segundos = 0, cronometroAtivo = true;
// O cronômetro só aparece e só conta dentro dos módulos de estudo (não na tela inicial, em Planos ou no Perfil).
function emAreaDeEstudo() { return MODULOS.some(m => m.id === estado.modulo && m.grupo !== 'breve' && m.id !== 'cronograma'); }
function mostrarCronometro() { const cx = document.getElementById('caixa-cronometro'); if (cx) cx.style.display = emAreaDeEstudo() ? '' : 'none'; }
setInterval(() => {
  if (!cronometroAtivo || !emAreaDeEstudo()) return;
  segundos++;
  const h = String(Math.floor(segundos / 3600)).padStart(2, '0');
  const m = String(Math.floor(segundos % 3600 / 60)).padStart(2, '0');
  const s = String(segundos % 60).padStart(2, '0');
  const el = document.getElementById('cronometro'); if (el) el.textContent = `${h}:${m}:${s}`;
}, 1000);
function alternarCronometro() {
  cronometroAtivo = !cronometroAtivo;
  document.getElementById('btn-cronometro').textContent = cronometroAtivo ? 'Pausar' : 'Retomar';
}

// ---------- CONEXÃO COM A API ----------
// Endereço da API: no PC é a porta 8765; publicado, a própria página serve a API em /api.
// Para trocar, defina window.API_CONCURSOS antes de app.js.
const API = window.API_CONCURSOS || (['127.0.0.1', 'localhost'].includes(location.hostname) ? 'http://127.0.0.1:8765/api' : '/api');
let usandoAPI = false;
// Cabeçalho com o login do aluno (questões e flashcards só são entregues a quem entrou).
function cabecalhos(json) {
  const h = json ? { 'Content-Type': 'application/json' } : {};
  if (typeof tokenAtual !== 'undefined' && tokenAtual) h.Authorization = 'Bearer ' + tokenAtual;
  return h;
}
async function pegar(caminho) {
  const r = await fetch(API + caminho, { headers: cabecalhos(false) });
  if (r.status === 402 && !semAcesso()) definirAcesso({ liberado: false, motivo: 'encerrado', teste_ate: null });
  if (!r.ok) { const e = new Error(caminho + ' ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
// Gabaritos que o aluno já recebeu ao responder (a API só entrega depois da resposta).
function aplicarGabaritos() {
  const g = ler().gabaritos || {};
  QUESTOES.forEach(q => { if (g[q.id]) { q.correta = g[q.id].correta; q.comentario = q.fonte === 'QAPI' ? '' : g[q.id].comentario || ''; } });   // aparelhos antigos ainda guardam o comentário da QAPI
}
// Respostas dadas sem o gabarito guardado neste aparelho: busca o gabarito uma vez.
async function completarGabaritos() {
  if (!usandoAPI || semAcesso()) return;
  const r = respostas(); const dg = ler(); dg.gabaritos = dg.gabaritos || {};
  for (const q of QUESTOES.filter(q => r[q.id] && !q.correta)) {
    try {
      const g = await fetch(`${API}/questoes/${encodeURIComponent(q.id)}/responder`, {
        method: 'POST', headers: cabecalhos(true), body: JSON.stringify({ resposta: r[q.id].escolha })
      }).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
      q.correta = g.correta; q.comentario = g.comentario || '';
      dg.gabaritos[q.id] = { correta: q.correta, comentario: q.comentario };
    } catch (e) {}
  }
  salvar(dg);
}
async function carregarDaAPI() {
  try {
    const [areas, materias, cards] = await Promise.all([pegar('/areas'), pegar('/materias'), pegar('/flashcards').catch(e => { if (e.status === 402) return []; throw e; })]);
    Object.keys(MATERIAS).forEach(k => delete MATERIAS[k]);
    materias.forEach(m => { MATERIAS[m.id] = { nome: m.nome, comum: m.comum, topicos: m.topicos, total_questoes: m.total_questoes }; });
    AREAS.splice(0, AREAS.length, ...areas);
    MATERIAS_COMUNS.splice(0, MATERIAS_COMUNS.length, ...materias.filter(m => m.comum).map(m => m.id));
    QUESTOES.splice(0, QUESTOES.length);
    FLASHCARDS.splice(0, FLASHCARDS.length, ...cards);
    usandoAPI = true;
    estadoConteudo = 'ok';
  } catch (e) {
    console.warn('Não foi possível carregar o conteúdo da API:', e.message);
    estadoConteudo = 'erro';
  }
  abrir(estado.modulo);
  if (estadoConteudo === 'ok') carregarQuestoesArea();   // só as questões da área do aluno, não o banco todo
  if (estadoConteudo === 'ok') carregarMinhasAnalises();
  if (estadoConteudo === 'ok' && typeof iniciarAcompanhar === 'function') iniciarAcompanhar();
}

// ---------- CARGA DAS QUESTÕES (limite estável) ----------
// A página nunca baixa o banco inteiro: só a área do aluno, em lotes de 100, até TETO_QUESTOES de uma vez.
// O servidor alterna entre as matérias e sorteia um conjunto novo a cada visita (semente). O aluno pode pedir
// mais lotes no Caderno. Assim o tamanho do download não cresce quando entram mais questões no banco.
const TETO_QUESTOES = 500, LOTE_QUESTOES = 100;
let cargaId = 0, inicioArea = 0;
function filtrandoCaderno() { return typeof temFiltroAvancado === 'function' && temFiltroAvancado(); }
function acrescentarQuestoes(lista) {
  const ja = new Set(QUESTOES.map(q => q.id));
  lista.filter(q => !ja.has(q.id)).forEach(q => QUESTOES.push({ ...q, correta: null, comentario: '' }));
}
async function carregarQuestoesArea() {
  const id = ++cargaId;
  QUESTOES.splice(0, QUESTOES.length);
  inicioArea = 0;
  if (!estado.areaId || !usandoAPI || semAcesso()) return;
  estado.carregandoQuestoes = true; estado.semente = Math.random().toString(36).slice(2, 10);
  if (estado.modulo === 'questoes') abrir('questoes');
  try {
    while (QUESTOES.length < TETO_QUESTOES) {
      // Matéria escolhida que não é da área do aluno: carrega essa matéria (o filtro mostra todas as do site).
      const fora = estado.filtroMateria !== 'todas' && !materiasDaArea().includes(estado.filtroMateria) ? estado.filtroMateria : null;
      const lote = filtrandoCaderno() ? await loteFiltrado(inicioArea, fora) : await pegar(fora ? `/questoes?materia=${encodeURIComponent(fora)}&limite=${LOTE_QUESTOES}&inicio=${inicioArea}&semente=${estado.semente}` : `/questoes?area=${encodeURIComponent(estado.areaId)}&limite=${LOTE_QUESTOES}&inicio=${inicioArea}&semente=${estado.semente}`);
      if (id !== cargaId) return;   // o aluno trocou de área no meio da carga
      if (!lote.questoes.length) break;
      acrescentarQuestoes(lote.questoes); inicioArea += lote.questoes.length;
      if (inicioArea >= (filtrandoCaderno() && !fora ? totalFiltro : lote.total)) break;
    }
    aplicarGabaritos();
    await completarGabaritos();
  } catch (e) {
    console.warn('Não foi possível carregar as questões:', e.message);
  }
  if (id !== cargaId) return;
  estado.carregandoQuestoes = false;
  if (['questoes', 'simulado'].includes(estado.modulo)) abrir(estado.modulo);
}
// Botão "Carregar mais" do Caderno: mais um lote do filtro atual (da matéria escolhida ou da área).
async function carregarMaisQuestoes() {
  if (estado.carregandoQuestoes) return;
  const id = cargaId, m = estado.filtroMateria;
  estado.carregandoQuestoes = true; abrir('questoes');
  try {
    const inicio = m === 'todas' ? inicioArea : QUESTOES.filter(q => q.materia === m).length;
    const alvo = m === 'todas' ? `area=${encodeURIComponent(estado.areaId)}` : `materia=${encodeURIComponent(m)}`;
    const lote = filtrandoCaderno() ? await loteFiltrado(inicio, m === 'todas' ? null : m) : await pegar(`/questoes?${alvo}&limite=${LOTE_QUESTOES}&inicio=${inicio}&semente=${estado.semente}`);
    if (id !== cargaId) return;
    acrescentarQuestoes(lote.questoes);
    if (m === 'todas') inicioArea += lote.questoes.length;
    aplicarGabaritos();
    await completarGabaritos();
    // se o aluno está numa questão já respondida, leva para a primeira que ainda não respondeu
    const lista = questoesFiltradas(), r = respostas(), prox = lista.findIndex(q => !r[q.id]);
    if (prox >= 0 && lista[estado.qIdx] && r[lista[estado.qIdx].id]) estado.qIdx = prox;
  } catch (e) {
    alert('Não foi possível carregar mais questões agora. Verifique sua conexão e tente de novo.');
  }
  if (id !== cargaId) return;
  estado.carregandoQuestoes = false;
  if (estado.modulo === 'questoes') abrir('questoes');
}

// Tela mostrada enquanto o conteúdo carrega ou quando a API não responde.
function telaConteudo() {
  const erro = estadoConteudo === 'erro';
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} text-center space-y-3 max-w-lg mx-auto">
    <i data-lucide="${erro ? 'wifi-off' : 'loader'}" class="w-8 h-8 mx-auto ${erro ? 'text-rose-500' : 'text-indigo-500 animate-spin'}"></i>
    <strong class="block">${erro ? 'Não foi possível carregar o conteúdo' : 'Carregando o conteúdo...'}</strong>
    ${erro ? `<p class="text-xs text-slate-600 dark:text-slate-400">Verifique sua conexão e tente de novo.</p><button onclick="recarregarConteudo()" class="${BOTAO}">Tentar de novo</button>` : ''}
  </div>`;
  document.getElementById('lateral').innerHTML = '';
  icones();
}
// O conteúdo só carrega depois do login (chamado por auth.js).
let conteudoIniciado = false;
function iniciarConteudo() { if (conteudoIniciado) return; conteudoIniciado = true; carregarDaAPI(); }
function recarregarConteudo() { estadoConteudo = 'carregando'; telaConteudo(); carregarDaAPI(); carregarConteudo(); }

// Planos e preços (editados na administração; estes são os valores de partida).
let PLANOS = {"mensal": {"preco": 19.9}, "anual": {"preco": 179.9, "parcelas": 12}, "beneficios": ["Questões de todas as áreas, com comentários dos alunos", "Flashcards com revisão espaçada", "Edital verticalizado da sua área", "Diagnóstico de pontos fracos e desempenho por matéria", "Redação com autoavaliação pelos critérios das bancas", "Marcador de pegadinhas e modelo de recurso", "Seu progresso salvo na conta, em qualquer aparelho"]};

// Textos editados na administração (módulos, guias, rodapé, critérios da redação e pegadinhas).
async function carregarConteudo() {
  try {
    const c = await pegar('/conteudo');
    if (c.modulos) MODULOS.forEach(m => { const x = c.modulos[m.id]; if (x) { m.nome = esc(x.nome); m.desc = esc(x.desc); } });
    if (c.guias) Object.keys(c.guias).forEach(k => { GUIAS[k] = c.guias[k].map(esc); });
    if (c.criterios_redacao) CRITERIOS_REDACAO.splice(0, CRITERIOS_REDACAO.length, ...c.criterios_redacao.map(esc));
    if (c.pegadinhas) { PEGADINHAS.alerta = c.pegadinhas.alerta; PEGADINHAS.excecao = c.pegadinhas.excecao; }
    if (c.planos) PLANOS = c.planos;
    cobrancaAtiva = !!(c.acesso && c.acesso.cobranca_ativa); diasDeTeste = (c.acesso && c.acesso.teste_dias) ?? 2;
    diasNoCartaoDoSite = (c.acesso && c.acesso.teste_cartao_dias) ?? 30;
    loginObrigatorio = c.acesso ? cobrancaAtiva || c.acesso.login_obrigatorio !== false : true;
    aplicarRegraDeLogin();
    const rodape = document.getElementById('rodape');
    if (c.rodape && rodape) rodape.textContent = c.rodape;
    abrir(estado.modulo);
  } catch (e) {
    console.warn('Textos da administração indisponíveis, usando os padrões:', e.message);
    loginObrigatorio = true;   // sem saber a regra, exige login (mais seguro)
    if (typeof aplicarRegraDeLogin === 'function') aplicarRegraDeLogin();
  }
}

// ---------- INÍCIO ----------
abrir('inicio');
atualizarIconeTema();
carregarConteudo();
