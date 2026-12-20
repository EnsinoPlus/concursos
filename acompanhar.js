// =====================================================================
// ACOMPANHAR CONCURSO — o aluno toca no botão e recebe por e-mail os prazos e as mudanças do edital
// (servidor: api/acompanhar.py). "Meus concursos" aparece na tela inicial. Carregue depois de concursos.js.
// =====================================================================
const acomp = { ids: null, emails: false, salvando: 0, falha: '' };
// Link do e-mail (?concurso=12): guarda o número, limpa o endereço e abre o concurso assim que der (conteúdo carregado
// e área conhecida, que pode chegar só depois do login). Sem número válido, ou concurso que saiu do site: abre a lista.
let concursoDoLink = (() => {
  const u = new URL(location.href), id = u.searchParams.has('concurso') ? +u.searchParams.get('concurso') || 0 : null;
  if (u.searchParams.has('concurso')) { u.searchParams.delete('concurso'); history.replaceState(null, '', u.pathname + u.search + u.hash); }
  return id;
})();

function destinoDoLink(modulo) {   // chamada por abrir(), em app.js
  if (concursoDoLink === null || !area()) return modulo;
  conc.aberto = concursoDoLink || null; conc.filtro = 'todos'; concursoDoLink = null;
  return 'concursos';
}

async function iniciarAcompanhar() {
  if (!tokenAtual) return;   // quem está com o teste encerrado também carrega: continua recebendo avisos e precisa poder parar
  const dono = tokenAtual;
  try {
    const r = await pegar('/acompanhar');
    if (tokenAtual !== dono) return;   // trocou de conta enquanto carregava
    acomp.ids = r.ids; acomp.emails = r.emails;
    if (acomp.ids.length && !conc.lista && !conc.carregando) await carregarConcursos();
  } catch (e) { return; }
  atualizarAcompanhar();
}
function atualizarAcompanhar() {
  if (estado.modulo === 'concursos' && conc.lista) renderConcursos();
  const el = document.getElementById('meus-concursos'); if (el) { el.innerHTML = htmlMeusConcursos(); icones(); }
}

function botaoAcompanhar(c) {
  if (!tokenAtual || !acomp.ids) return '';
  const segue = acomp.ids.includes(c.id), esperando = acomp.salvando === c.id;
  if (!segue && ['realizado', 'cancelado'].includes(c.situacao)) return '';
  const texto = segue
    ? (acomp.emails ? 'Você recebe os avisos por e-mail. Toque de novo para parar de acompanhar.' : 'Ele está em Meus concursos, na tela inicial. Toque de novo para parar de acompanhar.')
    : (acomp.emails ? 'Avisamos por e-mail sobre inscrição, prova e mudanças no edital.' : 'Ele fica na tela inicial, com os prazos de inscrição e prova.');
  return `<div><button onclick="alternarAcompanhar(${c.id})" aria-pressed="${segue}" ${esperando ? 'disabled' : ''} class="toque w-full px-4 py-3 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 ${segue ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}"><i data-lucide="${segue ? 'check' : 'bell'}" class="w-4 h-4"></i>${esperando ? 'Salvando...' : segue ? 'Acompanhando' : 'Acompanhar concurso'}</button>
    <p class="mt-1.5 text-xs ${acomp.falha ? 'text-rose-700 dark:text-rose-300 font-bold' : 'text-slate-600 dark:text-slate-400'}" role="status">${esc(acomp.falha || texto)}</p></div>`;
}
async function alternarAcompanhar(id) {
  if (acomp.salvando) return;
  acomp.salvando = id; acomp.falha = ''; renderConcursos();
  try {
    const r = await fetch(API + '/acompanhar/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenAtual }, body: JSON.stringify({ seguir: !acomp.ids.includes(id) }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : '');
    acomp.ids = d.ids; acomp.emails = d.emails;
  } catch (e) { acomp.falha = (e instanceof TypeError ? '' : e.message) || 'Não foi possível salvar agora. Confira a internet e tente de novo.'; }
  acomp.salvando = 0; atualizarAcompanhar();
}

// O que mais importa agora em cada concurso: [texto, é urgente?, dias para ordenar]
function prazoConcurso(c) {
  const fim = diasAte(c.inscricoes_fim), ini = diasAte(c.inscricoes_inicio), prova = diasAte(c.prova_data);
  const em = n => n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`;
  if (c.situacao === 'suspenso') return ['Suspenso', true, -2];
  if (c.situacao === 'cancelado') return ['Cancelado', true, -1];
  if (ini !== null && ini > 0) return [`Inscrição abre ${em(ini)}`, false, ini];
  if (fim !== null && fim >= 0) return [`Inscrição acaba ${em(fim)}`, fim <= 3, fim];
  if (prova !== null && prova >= 0) return [prova === 0 ? 'A prova é hoje' : `Prova ${em(prova)}`, prova <= 7, prova];
  return [prova !== null ? 'Prova realizada' : 'Sem data de prova', false, 9999];
}
function htmlMeusConcursos() {
  const lista = (acomp.ids || []).map(id => (conc.lista || []).find(c => c.id === id)).filter(Boolean)
    .map(c => ({ c, p: prazoConcurso(c) })).sort((a, b) => a.p[2] - b.p[2]);
  if (!lista.length) return '';
  return `<div class="${CARTAO} !p-4 sm:!p-5">
    <h2 class="text-sm font-bold flex items-center gap-2"><i data-lucide="bell" class="w-4 h-4 text-indigo-600 dark:text-yellow-300"></i>Meus concursos</h2>
    <div class="mt-1 divide-y divide-slate-200 dark:divide-slate-800">${lista.slice(0, 5).map(({ c, p }) => `<button onclick="conc.aberto = ${c.id}; abrir('concursos')" class="toque w-full py-2.5 flex items-start justify-between gap-3 text-left text-sm"><span class="min-w-0 break-words font-semibold">${esc(c.orgao)}</span><span class="shrink-0 max-w-[50%] text-right text-xs font-bold ${p[1] ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-400'}">${p[0]}</span></button>`).join('')}</div>
    ${lista.length > 5 ? `<button onclick="conc.aberto = null; abrir('concursos')" class="text-xs font-bold text-indigo-600 dark:text-yellow-300 mt-2">Você acompanha ${lista.length} concursos. Ver a lista</button>` : ''}
  </div>`;
}
function blocoMeusConcursos() { return `<div id="meus-concursos" class="empty:hidden">${htmlMeusConcursos()}</div>`; }
