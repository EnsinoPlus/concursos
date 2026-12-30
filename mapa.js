// =====================================================================
// MAPA DE CALOR — quanto cada matéria (e cada tópico) pesa nas provas de cada banca.
// Os números vêm de /api/questoes/mapa (questões do nosso banco com banca informada).
// A cor mostra a porcentagem dentro da banca, para uma banca com muitas questões não enganar.
// Tocar numa cor abre o Caderno já filtrado (filtros.js). Carregue depois de app.js e filtros.js.
// =====================================================================
const PERIODOS_MAPA = [[null, 'Todos os anos'], [2022, 'Desde 2022'], [2018, 'Desde 2018']];
const mapa = { area: null, desde: null, dados: null, carregando: false, erro: false, materia: 'todas', bancas: null };

async function carregarMapa() {
  mapa.carregando = true; mapa.erro = false; mapa.area = estado.areaId;
  if (estado.modulo === 'mapa') renderMapa();
  try {
    const d = await pegar('/questoes/mapa?area=' + encodeURIComponent(estado.areaId) + (mapa.desde ? '&desde=' + mapa.desde : ''));
    mapa.dados = d.celulas || [];
  } catch (e) { mapa.erro = true; mapa.dados = null; }
  mapa.carregando = false;
  if (estado.modulo === 'mapa') renderMapa();
}
function trocarPeriodoMapa(v) { mapa.desde = v; mapa.dados = null; carregarMapa(); }
function abrirMateriaMapa(m) { mapa.materia = m; mapa.bancas = null; renderMapa(); scrollTo({ top: 0, behavior: 'smooth' }); }
function alternarBancaMapa(b) {
  const s = new Set(mapa.bancas || bancasDoMapa().slice(0, 3));
  if (s.has(b)) { if (s.size > 1) s.delete(b); } else s.add(b);
  mapa.bancas = [...s]; renderMapa();
}
// Abre o Caderno com a matéria, o tópico e a banca do quadradinho tocado.
function treinarDoMapa(m, t, b) {
  const f = { ...filtroVazio(), bancas: b ? [b] : [], topicos: t ? [t] : [], anoDe: mapa.desde || null };
  aplicarFiltrosCaderno(f, m || 'todas');
}

// Células da visão atual: na área inteira, por matéria; dentro de uma matéria, por tópico.
function celulasDoMapa() {
  const todas = mapa.dados || [], mats = materiasDaArea();
  if (mapa.materia === 'todas') return todas.filter(c => mats.includes(c.m)).map(c => ({ linha: c.m, b: c.b, n: c.n }));
  return todas.filter(c => c.m === mapa.materia).map(c => ({ linha: c.t || '', b: c.b, n: c.n }));
}
function bancasDoMapa() {
  const tot = {};
  celulasDoMapa().forEach(c => { tot[c.b] = (tot[c.b] || 0) + c.n; });
  return Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
}

function renderMapa() {
  if (mapa.area !== estado.areaId) { mapa.dados = null; mapa.materia = 'todas'; mapa.bancas = null; }
  if (!mapa.dados && !mapa.carregando && !mapa.erro) { carregarMapa(); return; }
  if (mapa.materia !== 'todas' && !materiasDaArea().includes(mapa.materia)) mapa.materia = 'todas';
  const naMateria = mapa.materia !== 'todas';
  const pn = document.getElementById('painel');
  const chip = (sel, texto, acao) => `<button onclick="${acao}" class="toque px-3 py-1.5 rounded-full text-xs font-bold border ${sel ? 'border-indigo-600 bg-indigo-600 text-white dark:border-yellow-300 dark:bg-yellow-300 dark:text-indigo-950' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}">${texto}</button>`;
  const mats = materiasDaArea().filter(m => MATERIAS[m]);
  const topo = `${cabecalhoModulo('Acompanhamento', naMateria ? MATERIAS[mapa.materia].nome : 'O que mais cai na prova', naMateria ? 'Os tópicos que mais caem em cada banca.' : 'Quanto cada matéria pesa nas provas de cada banca.')}
    ${naMateria ? `<button onclick="abrirMateriaMapa('todas')" class="${BOTAO2}"><i data-lucide="arrow-left" class="w-4 h-4"></i> Todas as matérias</button>` : ''}
    <div class="grid sm:grid-cols-2 gap-3">
      <label class="text-xs font-bold text-slate-500">Matéria
        <select onchange="abrirMateriaMapa(this.value)" class="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white">
          <option value="todas">Todas da minha área</option>${mats.map(m => `<option value="${m}" ${m === mapa.materia ? 'selected' : ''}>${esc(MATERIAS[m].nome)}</option>`).join('')}
        </select></label>
      <div class="text-xs font-bold text-slate-500">Período<div class="mt-1 flex flex-wrap gap-2">${PERIODOS_MAPA.map(([v, t]) => chip(mapa.desde === v, t, `trocarPeriodoMapa(${v})`)).join('')}</div></div>
    </div>`;
  let corpo;
  if (mapa.carregando || (!mapa.dados && !mapa.erro)) corpo = '<p class="text-sm text-slate-500 flex items-center gap-2"><i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Montando o mapa...</p>';
  else if (mapa.erro) corpo = `<p class="text-sm text-rose-600">Não foi possível carregar o mapa. Verifique a conexão.</p><button onclick="carregarMapa()" class="${BOTAO2}">Tentar de novo</button>`;
  else corpo = tabelaMapa(chip);
  pn.innerHTML = `<div class="${CARTAO} space-y-5">${topo}${corpo}</div>`;
  icones();
}

function tabelaMapa(chip) {
  const naMateria = mapa.materia !== 'todas';
  const cel = celulasDoMapa(), todasBancas = bancasDoMapa();
  if (!cel.length) return `<p class="text-sm text-slate-600 dark:text-slate-400">Ainda não há questões com banca informada ${naMateria ? 'nesta matéria' : 'na sua área'}${mapa.desde ? ' neste período' : ''}.</p>`;
  let bancas = (mapa.bancas || todasBancas.slice(0, 3)).filter(b => todasBancas.includes(b));
  if (!bancas.length) bancas = todasBancas.slice(0, 3);
  const totB = {}, n = {}, totL = {};
  cel.forEach(c => {
    totB[c.b] = (totB[c.b] || 0) + c.n;
    n[c.linha + '|' + c.b] = (n[c.linha + '|' + c.b] || 0) + c.n;
    if (bancas.includes(c.b)) totL[c.linha] = (totL[c.linha] || 0) + c.n;
  });
  // Linhas: matérias na ordem da área; tópicos do que mais cai para o que menos cai ("Sem tópico" por último).
  let linhas = naMateria ? Object.keys(totL).sort((a, b) => (a === '') - (b === '') || totL[b] - totL[a])
    : materiasDaArea().filter(m => totL[m]);
  const pct = (l, b) => totB[b] ? (n[l + '|' + b] || 0) / totB[b] * 100 : 0;
  let maior = 0, topo = null;
  linhas.forEach(l => bancas.forEach(b => { const p = pct(l, b); if (p > maior && l) { maior = p; topo = [l, b]; } }));
  const cor = p => {
    const r = maior ? p / maior : 0;
    if (!p) return 'bg-slate-100 dark:bg-slate-800/70 text-slate-400';
    if (r >= 0.66) return 'bg-amber-600 text-white';
    if (r >= 0.4) return 'bg-amber-400 text-amber-950';
    if (r >= 0.2) return 'bg-amber-200 text-amber-900 dark:bg-amber-300';
    return 'bg-amber-50 text-amber-800 dark:bg-amber-100';
  };
  const nomeLinha = l => naMateria ? (l ? esc(l) : '<span class="italic text-slate-500">Sem tópico</span>') : esc(MATERIAS[l].nome);
  const celula = (l, b) => {
    const p = pct(l, b), q = n[l + '|' + b] || 0;
    const acao = naMateria ? `treinarDoMapa('${mapa.materia}', ${l ? arg(l) : 'null'}, ${arg(b)})` : `treinarDoMapa('${l}', null, ${arg(b)})`;
    return `<td class="p-0.5"><button ${q ? `onclick="${acao}"` : 'disabled'} title="${q} ${q === 1 ? 'questão' : 'questões'}" class="w-full rounded-md py-2 text-xs font-bold ${cor(p)} ${q ? 'toque hover:ring-2 hover:ring-indigo-500' : 'cursor-default'}">${q && p < 0.5 ? '&lt;1' : Math.round(p)}%</button></td>`;
  };
  const poucas = bancas.filter(b => totB[b] < 15);
  return `<div class="space-y-2"><p class="text-xs font-bold text-slate-500">Bancas</p><div class="flex flex-wrap gap-2">${todasBancas.slice(0, 12).map(b => chip(bancas.includes(b), `${esc(b)} <span class="opacity-70 font-semibold">${totB[b].toLocaleString('pt-BR')}</span>`, `alternarBancaMapa(${arg(b)})`)).join('')}</div></div>
    <div class="overflow-x-auto -mx-2 px-2"><table class="w-full table-fixed border-separate border-spacing-0" style="min-width:${bancas.length > 3 ? 300 + bancas.length * 64 : 0}px">
      <thead><tr><th class="w-[42%] sm:w-[46%] text-left text-[11px] font-bold text-slate-500 pb-1">${naMateria ? 'Tópico' : 'Matéria'}</th>${bancas.map(b => `<th class="text-[11px] font-bold text-slate-500 pb-1 truncate px-0.5" title="${attr(b)}">${esc(b)}${totB[b] < 15 ? '*' : ''}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map(l => `<tr><td class="pr-2 py-0.5 text-xs leading-tight">${naMateria ? nomeLinha(l) : `<button onclick="abrirMateriaMapa('${l}')" class="toque text-left font-semibold text-indigo-700 dark:text-indigo-300 underline decoration-dotted underline-offset-2">${nomeLinha(l)}</button>`}</td>${bancas.map(b => celula(l, b)).join('')}</tr>`).join('')}</tbody>
    </table></div>
    <div class="flex items-center gap-1.5 text-[11px] text-slate-500">Cai pouco <span class="w-6 h-3 rounded bg-amber-50 dark:bg-amber-100"></span><span class="w-6 h-3 rounded bg-amber-200 dark:bg-amber-300"></span><span class="w-6 h-3 rounded bg-amber-400"></span><span class="w-6 h-3 rounded bg-amber-600"></span> Cai muito</div>
    ${topo ? `<button onclick="${naMateria ? `treinarDoMapa('${mapa.materia}', ${arg(topo[0])}, ${arg(topo[1])})` : `treinarDoMapa('${topo[0]}', null, ${arg(topo[1])})`}" class="${BOTAO} w-full sm:w-auto py-3 text-sm"><i data-lucide="target" class="w-4 h-4"></i> Treinar: ${naMateria ? esc(topo[0]) : esc(MATERIAS[topo[0]].nome)} + ${esc(topo[1])}</button>` : ''}
    <div class="text-[11px] text-slate-500 space-y-1">
      <p>${naMateria ? 'Toque numa cor para treinar aquele tópico daquela banca.' : 'Toque no nome da matéria para ver os tópicos, ou numa cor para treinar.'} A porcentagem mostra quanto aquilo pesa entre as questões da banca.</p>
      <p>Base: as questões do nosso banco com banca informada, não todas as provas do país.${poucas.length ? ` * Poucas questões desta banca: use com cuidado.` : ''}</p>
    </div>`;
}
