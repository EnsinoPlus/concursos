// =====================================================================
// ÁREA ADMINISTRATIVA — só entra quem está na tabela admins do banco.
// =====================================================================
const API = window.API_CONCURSOS || (['127.0.0.1', 'localhost'].includes(location.hostname) ? 'http://127.0.0.1:8765/api' : '/api');
// Mesma sessão da página dos alunos (guardada neste navegador): quem já entrou lá, entra aqui direto.
const CHAVE_SESSAO = 'concursos-sessao';
let token = null;
try { token = localStorage.getItem(CHAVE_SESSAO); } catch (e) {}
let MATERIAS = [];
let aba = 'resumo';
const filtros = { alunos: { busca: '', pagina: 0 }, questoes: { materia: '', busca: '', revisada: '', pagina: 0 }, cards: { materia: '' }, reportes: { status: 'aberto', pagina: 0 }, comentarios: { status: 'todos', pagina: 0 } };

const CARTAO = 'bg-white/90 dark:bg-slate-900/90 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm dark:shadow-none';
const BOTAO = 'px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center gap-1.5';
const BOTAO2 = 'px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold text-xs inline-flex items-center gap-1.5';
const BOTAO_PERIGO = 'px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900 font-bold text-xs inline-flex items-center gap-1.5';
const CAMPO = 'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';

function esc(t) { const d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
function attr(t) { return esc(t).replace(/"/g, '&quot;'); }
function icones() { if (window.lucide) lucide.createIcons(); }
function data(d) { return d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '—'; }
function nomeMateria(id) { const m = MATERIAS.find(x => x.id === id); return m ? m.nome : id; }
function opcoesMateria(sel, comTodas) {
  return (comTodas ? `<option value="">Todas as matérias</option>` : '') + MATERIAS.map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${esc(m.nome)}</option>`).join('');
}

async function api(caminho, opcoes = {}) {
  const r = await fetch(API + caminho, { ...opcoes, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(opcoes.headers || {}) } });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corpo.detail ? (typeof corpo.detail === 'string' ? corpo.detail : 'Dados inválidos') : 'Erro ' + r.status);
  return corpo;
}
async function acao(fn, msgOk) {
  try { await fn(); if (msgOk) aviso(msgOk); } catch (e) { aviso(e.message, true); }
}
function aviso(msg, erro) {
  const el = document.createElement('div');
  el.className = `fixed bottom-4 right-4 z-[60] px-4 py-3 rounded-xl text-sm font-semibold shadow-lg ${erro ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`;
  el.textContent = msg; document.body.appendChild(el); setTimeout(() => el.remove(), 3500);
}

// ---------- LOGIN ----------
function telaEntrar(msg) {
  document.getElementById('abas').innerHTML = '';
  document.getElementById('conteudo').innerHTML = `<form onsubmit="entrar(event)" class="${CARTAO} max-w-sm mx-auto mt-10 space-y-3">
    <h1 class="text-lg font-extrabold">Entrar na administração</h1>
    <p class="text-xs text-slate-600 dark:text-slate-400">Use sua conta do Ensino Plus Concursos. Só administradores têm acesso.</p>
    ${msg ? `<p class="text-xs p-3 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">${esc(msg)}</p>` : ''}
    <input id="e-email" type="email" required placeholder="E-mail" class="${CAMPO}" autocomplete="email">
    <input id="e-senha" type="password" required placeholder="Senha" class="${CAMPO}" autocomplete="current-password">
    <button class="${BOTAO} w-full justify-center">Entrar</button>
  </form>`;
  icones();
}
async function entrar(ev) {
  ev.preventDefault();
  try {
    const r = await fetch(API + '/conta/entrar', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: document.getElementById('e-email').value.trim(), senha: document.getElementById('e-senha').value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { telaEntrar(typeof d.detail === 'string' ? d.detail : 'Não foi possível entrar.'); return; }
    token = d.token;
    try { localStorage.setItem(CHAVE_SESSAO, token); } catch (e) {}
    iniciarAdmin();
  } catch (e) { telaEntrar('Sem conexão. Tente de novo.'); }
}
async function sair() {
  try { await api('/conta/sair', { method: 'POST' }); } catch (e) {}
  token = null;
  try { localStorage.removeItem(CHAVE_SESSAO); } catch (e) {}
  iniciarAdmin();
}

async function iniciarAdmin() {
  if (!token) {
    // Se o servidor estiver com ADMIN_SEM_LOGIN ligado, a administração abre sem entrar.
    try { const eu = await api('/admin/eu'); if (eu.sem_login) { abrirSemLogin(eu); return; } } catch (e) {}
    telaEntrar(); return;
  }
  try {
    const eu = await api('/admin/eu');
    document.getElementById('adm-email').textContent = eu.email;
    MATERIAS = await fetch(API + '/materias').then(r => r.json());
    mostrar(aba);
  } catch (e) {
    if (/Login expirado|Faça login/.test(e.message)) {   // sessão vencida: pede para entrar de novo
      token = null; try { localStorage.removeItem(CHAVE_SESSAO); } catch (x) {}
      telaEntrar('Sua sessão venceu. Entre de novo.'); return;
    }
    document.getElementById('abas').innerHTML = '';
    document.getElementById('conteudo').innerHTML = `<div class="${CARTAO} max-w-md mx-auto mt-10 space-y-3 text-sm">
      <strong class="block">Sem acesso à administração</strong>
      <p class="text-slate-600 dark:text-slate-400">${esc(e.message)}. Peça para um administrador liberar sua conta.</p>
      <div class="flex gap-2"><a href="index.html" class="${BOTAO2}">Voltar para a página</a><button onclick="sair()" class="${BOTAO2}">Entrar com outra conta</button></div></div>`;
  }
}
iniciarAdmin();

async function abrirSemLogin(eu) {
  document.getElementById('adm-email').textContent = eu.email;
  if (!document.getElementById('aviso-sem-login')) {
    const faixa = document.createElement('div');
    faixa.id = 'aviso-sem-login';
    faixa.className = 'px-4 py-2 text-xs font-bold text-center bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200';
    faixa.textContent = 'Administração aberta SEM login (ADMIN_SEM_LOGIN ligado no servidor). Qualquer pessoa com este endereço vê os alunos e pode alterar o conteúdo.';
    document.body.insertBefore(faixa, document.body.firstChild);
  }
  MATERIAS = await fetch(API + '/materias').then(r => r.json());
  mostrar(aba);
}

// ---------- ABAS ----------
const ABAS = [['resumo', 'Resumo', 'layout-dashboard'], ['alunos', 'Alunos', 'users'], ['questoes', 'Questões', 'check-square'], ['reportes', 'Em análise', 'search-check'], ['comentarios', 'Comentários', 'message-circle'], ['assinaturas', 'Assinaturas', 'credit-card'], ['cards', 'Flashcards', 'layers'], ['concursos', 'Concursos', 'megaphone'], ['areas', 'Áreas', 'compass'], ['materias', 'Matérias e edital', 'list-checks'], ['textos', 'Textos da página', 'type'], ['admins', 'Administradores', 'shield'], ['historico', 'Histórico', 'history']];
function mostrar(a) {
  aba = a;
  document.getElementById('abas').innerHTML = ABAS.map(([id, nome, ic]) => `<button onclick="mostrar('${id}')" class="px-3 py-2.5 border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 ${id === aba ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900'}"><i data-lucide="${ic}" class="w-4 h-4"></i>${nome}</button>`).join('');
  document.getElementById('conteudo').innerHTML = '<p class="text-sm text-slate-500">Carregando...</p>';
  ({ resumo: abaResumo, alunos: abaAlunos, questoes: abaQuestoes, reportes: abaReportes, comentarios: abaComentarios, assinaturas: abaAssinaturas, cards: abaCards, concursos: abaConcursos, areas: abaAreas, materias: abaMaterias, textos: abaTextos, admins: abaAdmins, historico: abaHistorico })[a]().then(icones).catch(e => {
    document.getElementById('conteudo').innerHTML = `<p class="text-sm text-rose-600">${esc(e.message)}</p>`;
  });
}
function conteudo(html) { document.getElementById('conteudo').innerHTML = html; icones(); }

// ---------- RESUMO ----------
async function abaResumo() {
  const r = await api('/admin/resumo');
  const bloco = (rotulo, valor, dica) => `<div class="${CARTAO}"><span class="text-xs font-bold text-slate-500 uppercase">${rotulo}</span><strong class="block text-3xl mt-1">${valor}</strong>${dica ? `<span class="text-xs text-slate-500">${dica}</span>` : ''}</div>`;
  conteudo(`<div class="grid grid-cols-2 lg:grid-cols-3 gap-4">
    ${bloco('Alunos', r.alunos, `${r.ativos_7d} ativos nos últimos 7 dias`)}
    ${bloco('Questões', r.questoes, `${r.questoes_nao_revisadas} aguardando revisão`)}
    ${bloco('Flashcards', r.flashcards)}
    ${bloco('Questões em análise', r.reportes_abertos, 'pedidos abertos, enviados pelos alunos')}
    ${bloco('Comentários', r.comentarios, 'denunciados: ' + r.comentarios_denunciados)}
    ${bloco('Matérias', MATERIAS.length)}
    ${bloco('Alunos com progresso', r.alunos_com_progresso, 'têm o progresso guardado na conta')}
    ${bloco('Respostas registradas', r.respostas_total, 'em questões respondidas pelos alunos')}
  </div>
  <div id="bloco-poucas" class="mt-4"></div>
  <div id="bloco-lembretes" class="mt-4"></div>
  <div id="bloco-funil" class="mt-4"></div>`);
  mostrarPoucas();
  mostrarLembretes();
  mostrarFunil(30);
}

// Aviso: matérias com poucas questões (o mínimo fica guardado neste navegador).
async function mostrarPoucas(minimo) {
  const el = document.getElementById('bloco-poucas'); if (!el) return;
  minimo = minimo || Number(localStorage.getItem('admin-minimo-questoes')) || 100;
  localStorage.setItem('admin-minimo-questoes', minimo);
  let r;
  try { r = await api('/admin/questoes-poucas?minimo=' + minimo); } catch (e) { el.innerHTML = `<p class="text-xs text-rose-600">Aviso de matérias com poucas questões: ${esc(e.message)}</p>`; return; }
  const mats = r.materias;
  const linhas = mats.map((m, i) => {
    const pct = Math.min(100, Math.round(m.total / minimo * 100));
    return `<div class="${i >= 6 ? 'poucas-extra hidden ' : ''}grid sm:grid-cols-[1fr_auto] gap-2 items-center py-2.5 border-t border-slate-200 dark:border-slate-800">
      <div class="min-w-0">
        <div class="flex flex-wrap items-baseline gap-x-2"><strong class="text-sm">${esc(m.nome)}</strong>
          <span class="text-xs font-bold ${m.total < minimo / 2 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}">${m.total} de ${minimo}</span></div>
        <div class="w-full max-w-md h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mt-1.5 overflow-hidden"><div class="h-full rounded-full ${m.total < minimo / 2 ? 'bg-rose-500' : 'bg-amber-500'}" style="width:${pct}%"></div></div>
        <p class="text-[11px] text-slate-500 mt-1">${m.comum ? 'Básica: vale para todas as áreas' : 'Usada em: ' + esc((m.areas || []).join(', '))}</p>
      </div>
      <button data-n="${esc(m.nome).replace(/"/g, '&quot;')}" data-id="${m.id}" onclick="formQAPI({ materia: this.dataset.n, destino: this.dataset.id, paginas: ${Math.min(60, Math.max(1, Math.ceil((minimo - m.total) / 10)))} })" class="${BOTAO2} justify-self-start sm:justify-self-end"><i data-lucide="cloud-download" class="w-4 h-4"></i>Importar da QAPI</button>
    </div>`;
  }).join('');
  const areas = r.areas.map(a => `<span class="text-[11px] px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800" title="${a.proprias} próprias + ${a.basicas} básicas"><strong>${esc(a.nome)}</strong> ${a.proprias} próprias</span>`).join(' ');
  el.innerHTML = `<div class="${CARTAO} space-y-3">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="font-extrabold flex items-center gap-2"><i data-lucide="alert-triangle" class="w-5 h-5 ${mats.length ? 'text-amber-500' : 'text-emerald-500'}"></i>Matérias com poucas questões
        <span class="text-[10px] px-2 py-0.5 rounded-full font-bold ${mats.length ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'}">${mats.length || 'NENHUMA'}</span></h2>
        <p class="text-xs text-slate-500 mt-1">Matérias das áreas (e as básicas) abaixo do mínimo. O botão abre a importação da QAPI já com a matéria e as páginas que faltam; confira o nome antes de importar.</p></div>
      <label class="text-xs font-bold">Mínimo <select onchange="mostrarPoucas(+this.value)" class="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5">${[50, 100, 200, 300, 500].map(n => `<option ${n === minimo ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>
    ${mats.length ? `<div>${linhas}</div>${mats.length > 6 ? `<button onclick="document.querySelectorAll('.poucas-extra').forEach(x => x.classList.toggle('hidden')); this.textContent = this.textContent.startsWith('Ver') ? 'Mostrar só as 6 mais fracas' : 'Ver todas (${mats.length})'" class="text-xs font-bold text-indigo-600 dark:text-indigo-400">Ver todas (${mats.length})</button>` : ''}` : `<p class="text-sm text-emerald-700 dark:text-emerald-400">Todas as matérias têm ${minimo} questões ou mais.</p>`}
    <div class="pt-2 border-t border-slate-200 dark:border-slate-800"><p class="text-[11px] font-bold uppercase text-slate-500 mb-1.5">Questões próprias de cada área (fora as básicas)</p><div class="flex flex-wrap gap-1.5">${areas}</div></div>
  </div>`;
  icones();
}

// Lembrete por e-mail para quem ainda não estudou no dia.
async function mostrarLembretes() {
  const el = document.getElementById('bloco-lembretes'); if (!el) return;
  const c = await api('/admin/lembretes');
  const dias = (c.ultimos_dias || []).map(x => `${String(x.dia).slice(8, 10)}/${String(x.dia).slice(5, 7)}: ${x.n}`).join(' · ') || 'nenhum envio ainda';
  el.innerHTML = `<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="font-extrabold flex items-center gap-2"><i data-lucide="bell" class="w-5 h-5"></i> Lembrete de estudo por e-mail
        <span class="text-[10px] px-2 py-0.5 rounded-full font-bold ${c.ativo ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}">${c.ativo ? 'LIGADO' : 'DESLIGADO'}</span></h2>
        <p class="text-xs text-slate-500 mt-1 max-w-2xl">Um e-mail por dia, a partir da hora escolhida, para quem ainda não estudou hoje: conta confirmada, com acesso liberado e que estudou nos últimos 14 dias (ou criou a conta há até 7 dias). Administradores não recebem. Todo e-mail tem o link para parar de receber.</p></div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="text-xs font-bold">Hora <select id="lembrete-hora" class="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5">${Array.from({ length: 17 }, (_, i) => i + 6).map(h => `<option value="${h}" ${h === c.hora ? 'selected' : ''}>${h}h</option>`).join('')}</select></label>
        <button onclick="salvarLembretes(${!c.ativo})" class="${c.ativo ? BOTAO2 : BOTAO}"><i data-lucide="${c.ativo ? 'bell-off' : 'bell-ring'}" class="w-4 h-4"></i>${c.ativo ? 'Desligar' : 'Ligar'}</button>
        <button onclick="salvarLembretes(${c.ativo})" class="${BOTAO2}"><i data-lucide="save" class="w-4 h-4"></i>Salvar hora</button>
        <button onclick="testarLembrete(this)" class="${BOTAO2}"><i data-lucide="send" class="w-4 h-4"></i>Enviar um teste para mim</button>
      </div>
    </div>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
      <div><span class="text-slate-500 block">Enviados hoje</span><strong class="text-lg">${c.enviados_hoje}</strong></div>
      <div><span class="text-slate-500 block">Ainda receberiam hoje</span><strong class="text-lg">${c.faltam_hoje}</strong></div>
      <div><span class="text-slate-500 block">Pediram para parar</span><strong class="text-lg">${c.pararam}</strong></div>
      <div><span class="text-slate-500 block">Últimos dias</span><span>${dias}</span></div>
    </div>
    ${c.pode_enviar ? '' : '<p class="text-xs p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">Este servidor não envia e-mails (falta a chave do Brevo ou o endereço do site). Aqui nada é enviado; no servidor publicado, sim.</p>'}
  </div>`;
  icones();
}
async function salvarLembretes(ativo) {
  const hora = +document.getElementById('lembrete-hora').value;
  if (ativo && !confirm(`Ligar o lembrete? A partir das ${hora}h, os alunos que ainda não estudaram hoje recebem um e-mail.`)) return;
  try { await api('/admin/lembretes', { method: 'PUT', body: JSON.stringify({ ativo, hora }) }); } catch (e) { alert(e.message); }
  mostrarLembretes();
}
async function testarLembrete(botao) {
  botao.disabled = true;
  try { const r = await api('/admin/lembretes/teste', { method: 'POST' }); alert('Lembrete de teste enviado para ' + r.para + '.'); }
  catch (e) { alert(e.message); }
  botao.disabled = false;
}

// Funil: em que passo da jornada os alunos novos param.
const PASSOS_FUNIL = [['criaram_conta', 'Criaram a conta'], ['confirmaram_email', 'Confirmaram o e-mail'], ['entraram', 'Entraram no site'], ['escolheram_area', 'Escolheram a área'], ['montaram_cronograma', 'Montaram o cronograma'], ['responderam_questao', 'Responderam 1 questão ou mais'], ['voltaram_outro_dia', 'Voltaram em outro dia'], ['assinaram', 'Assinaram um plano']];
async function mostrarFunil(dias) {
  const el = document.getElementById('bloco-funil'); if (!el) return;
  const f = await api('/admin/funil?dias=' + dias);
  const topo = f.criaram_conta || 0;
  let maiorQueda = -1, qualQueda = null;
  PASSOS_FUNIL.forEach(([k], i) => { if (i && k !== 'montaram_cronograma') { const antes = f[PASSOS_FUNIL[i - 1][0]] || 0, q = antes - (f[k] || 0); if (q > maiorQueda) { maiorQueda = q; qualQueda = k; } } });
  const linhas = PASSOS_FUNIL.map(([k, nome], i) => {
    const n = f[k] || 0, pct = topo ? Math.round(n / topo * 100) : 0;
    const antes = i ? (f[PASSOS_FUNIL[i - 1][0]] || 0) : n, doAnterior = antes ? Math.round(n / antes * 100) : 0;
    const alerta = k === qualQueda && maiorQueda > 0;
    return `<div class="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-3 text-xs">
      <span class="font-semibold ${alerta ? 'text-rose-600 dark:text-rose-400' : ''}">${i + 1}. ${nome}</span>
      <div class="h-6 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden"><div class="h-full rounded-lg ${alerta ? 'bg-rose-500' : 'bg-indigo-600'}" style="width:${Math.max(pct, n ? 2 : 0)}%"></div></div>
      <span class="text-right whitespace-nowrap"><strong>${n}</strong> <span class="text-slate-500">· ${pct}%${i ? ` · ${doAnterior}% do anterior` : ''}</span></span>
    </div>`;
  }).join('');
  el.innerHTML = `<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div><h2 class="font-extrabold">Jornada dos alunos novos</h2><p class="text-xs text-slate-500">Quem criou conta no período e até onde chegou. Administradores não entram na conta.</p></div>
      <select onchange="mostrarFunil(+this.value)" class="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5">
        ${[[7, 'Últimos 7 dias'], [30, 'Últimos 30 dias'], [90, 'Últimos 90 dias'], [0, 'Desde o começo']].map(([v, t]) => `<option value="${v}" ${v === dias ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
    </div>
    ${topo ? linhas : '<p class="text-sm text-slate-500">Nenhuma conta criada neste período.</p>'}
    ${topo && maiorQueda > 0 ? `<p class="text-xs p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300">Maior perda: <strong>${maiorQueda}</strong> ${maiorQueda === 1 ? 'aluno parou' : 'alunos pararam'} antes de "${PASSOS_FUNIL.find(p => p[0] === qualQueda)[1].toLowerCase()}".</p>` : ''}
    <p class="text-[11px] text-slate-500">"Montaram o cronograma" é opcional: o estudo de hoje funciona sem ele, por isso não entra no cálculo da maior perda.</p>
  </div>`;
  icones();
}

// ---------- ALUNOS ----------
async function abaAlunos() {
  const f = filtros.alunos;
  const r = await api(`/admin/alunos?busca=${encodeURIComponent(f.busca)}&pagina=${f.pagina}`);
  ALUNOS_TELA = r.alunos;
  PRE_TELA = r.pre || [];
  const linhas = r.alunos.map(a => `<tr class="border-t border-slate-200 dark:border-slate-800">
      <td class="py-2 pr-3"><strong>${esc(a.nome || '—')}</strong><span class="block text-xs text-slate-500">${esc(a.email)}</span></td>
      <td class="py-2 pr-3"><select onchange="editarAluno('${a.id}', { plano: this.value })" class="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1">
        ${['gratuito', 'mensal', 'anual', 'bloqueado'].map(p => `<option ${p === a.plano ? 'selected' : ''}>${p}</option>`).join('')}</select></td>
      <td class="py-2 pr-3 text-xs">${validadeTexto(a)}</td>
      <td class="py-2 pr-3 text-xs capitalize">${esc(a.origem || 'manual')}${a.observacao ? ` <span title="${esc(a.observacao)}" class="cursor-help">📝</span>` : ''}</td>
      <td class="py-2 pr-3 text-xs">${data(a.primeiro_acesso)}</td>
      <td class="py-2 pr-3 text-xs">${data(a.ultimo_acesso)}</td>
      <td class="py-2 pr-3 text-xs text-center">${a.acessos}</td>
      <td class="py-2 pr-3 text-xs"><label class="inline-flex items-center gap-1"><input type="checkbox" ${a.admin ? 'checked' : ''} onchange="editarAluno('${a.id}', { admin: this.checked }, this)"> admin</label></td>
      <td class="py-2 text-right"><button onclick="formEditarAluno('${a.id}')" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Editar</button> <button onclick="verDesempenho('${a.id}')" title="Ver desempenho" class="${BOTAO2}"><i data-lucide="activity" class="w-3.5 h-3.5"></i>Desempenho</button>${a.admin ? '' : ` <button onclick="apagarAluno('${a.id}')" title="Apagar aluno" class="${BOTAO_PERIGO}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`}</td>
    </tr>`).join('');
  conteudo(`<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap gap-2 items-center justify-between">
      <h2 class="font-extrabold">Alunos <span class="text-slate-500 font-semibold">(${r.total})</span></h2>
      <button onclick="formAluno()" class="${BOTAO}"><i data-lucide="user-plus" class="w-4 h-4"></i>Adicionar aluno</button>
      <form onsubmit="event.preventDefault(); filtros.alunos.busca = this.b.value; filtros.alunos.pagina = 0; mostrar('alunos')" class="flex gap-2">
        <input name="b" value="${esc(f.busca)}" placeholder="Buscar por nome ou e-mail" class="${CAMPO} !w-64"><button class="${BOTAO2}">Buscar</button></form>
    </div>
    <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-xs text-slate-500 uppercase"><th class="pb-2">Aluno</th><th>Plano</th><th>Validade</th><th>Origem</th><th>1º acesso</th><th>Último acesso</th><th>Acessos</th><th>Admin</th><th></th></tr></thead>
      <tbody>${linhas || '<tr><td colspan="9" class="py-4 text-slate-500">Nenhum aluno encontrado.</td></tr>'}</tbody></table></div>
    ${paginacao('alunos', r.total, 50)}
    ${PRE_TELA.length ? `<div class="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
      <h3 class="font-bold text-sm">Cadastrados, aguardando o primeiro login <span class="text-slate-500 font-semibold">(${PRE_TELA.length})</span></h3>
      <table class="w-full text-sm"><tbody>${PRE_TELA.map(p => `<tr class="border-t border-slate-200 dark:border-slate-800">
        <td class="py-2 pr-3"><strong>${esc(p.nome || '—')}</strong><span class="block text-xs text-slate-500">${esc(p.email)}</span></td>
        <td class="pr-3 text-xs">${esc(p.plano)}${p.plano_validade ? ' até ' + dia(p.plano_validade) : ''}</td><td class="pr-3 text-xs capitalize">${esc(p.origem || 'manual')}</td><td class="pr-3 text-xs">${data(p.criado_em)}</td>
        <td class="text-right"><button onclick="cancelarPre('${esc(p.email)}')" class="${BOTAO2}">Cancelar</button></td></tr>`).join('')}</tbody></table>
    </div>` : ''}
  </div>`);
}
const ORIGENS = [['manual', 'Manual'], ['cortesia', 'Cortesia'], ['hotmart', 'Hotmart'], ['asaas', 'Asaas'], ['outro', 'Outro']];
const UFS_ADM = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
function dia(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—'; }
function validadeTexto(a) {
  if (a.plano !== 'mensal' && a.plano !== 'anual') return '<span class="text-slate-400">—</span>';
  if (!a.plano_validade) return '<span class="text-amber-600 dark:text-amber-400 font-semibold" title="Plano pago sem data de vencimento">sem validade</span>';
  return dia(a.plano_validade);
}
function camposAluno(a, novo) {
  a = a || {};
  return `<div class="grid sm:grid-cols-2 gap-3">
    ${novo ? `<label class="text-xs font-bold block sm:col-span-2">E-mail do aluno<input name="email" type="email" required class="${CAMPO} mt-1" placeholder="aluno@exemplo.com"></label>` : `<p class="sm:col-span-2 text-xs text-slate-500">${esc(a.email)}</p>`}
    <label class="text-xs font-bold block sm:col-span-2">Nome ${novo ? '<span class="font-normal text-slate-500">(opcional)</span>' : ''}<input name="nome" maxlength="120" value="${esc(a.nome || '')}" class="${CAMPO} mt-1"></label>
    <label class="text-xs font-bold block">Plano<select name="plano" class="${CAMPO} mt-1">${['gratuito', 'mensal', 'anual', 'bloqueado'].filter(p => !novo || p !== 'bloqueado').map(p => `<option ${p === (a.plano || 'gratuito') ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
    <label class="text-xs font-bold block">Validade do plano<input name="plano_validade" type="date" value="${esc(a.plano_validade ? String(a.plano_validade).slice(0, 10) : '')}" class="${CAMPO} mt-1"><span class="font-normal text-[11px] text-slate-500">Só para mensal e anual. Vencido, volta para gratuito.</span></label>
    <label class="text-xs font-bold block">Origem<select name="origem" class="${CAMPO} mt-1">${ORIGENS.map(([v, n]) => `<option value="${v}" ${v === (a.origem || 'manual') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="text-xs font-bold block">WhatsApp<input name="whatsapp" value="${esc(a.whatsapp || '')}" placeholder="(85) 99999-9999" inputmode="tel" class="${CAMPO} mt-1"></label>
    <label class="text-xs font-bold block">Cidade<input name="cidade" maxlength="80" value="${esc(a.cidade || '')}" class="${CAMPO} mt-1"></label>
    <label class="text-xs font-bold block">Estado<select name="uf" class="${CAMPO} mt-1"><option value="">—</option>${UFS_ADM.map(u => `<option ${u === a.uf ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
    <label class="text-xs font-bold block sm:col-span-2">Concurso que está estudando<input name="concurso_alvo" maxlength="120" value="${esc(a.concurso_alvo || '')}" class="${CAMPO} mt-1"></label>
    <label class="text-xs font-bold block sm:col-span-2">Observação interna <span class="font-normal text-slate-500">(só a equipe vê)</span><textarea name="observacao" rows="2" maxlength="500" class="${CAMPO} mt-1" placeholder="Ex.: pagou por PIX em 18/11">${esc(a.observacao || '')}</textarea></label>
    ${novo ? `<label class="sm:col-span-2 flex items-start gap-2 text-xs p-3 rounded-xl border border-slate-300 dark:border-slate-700"><input name="tornar_admin" type="checkbox" class="mt-0.5"><span><strong>Dar acesso de administrador</strong><br><span class="text-slate-500">Deixe desmarcado para cadastrar só como aluno. Marcado, a pessoa também poderá editar questões, alunos e outros administradores.</span></span></label>` : ''}
  </div>`;
}
function dadosDoForm(f) {
  return { nome: f.nome.value, plano: f.plano.value, plano_validade: f.plano_validade.value, origem: f.origem.value, whatsapp: f.whatsapp.value, cidade: f.cidade.value, uf: f.uf.value, concurso_alvo: f.concurso_alvo.value, observacao: f.observacao.value };
}
function formAluno() {
  abrirModal(`<form onsubmit="salvarNovoAluno(event)" class="${CARTAO} w-full max-w-xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">Adicionar aluno</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    ${camposAluno(null, true)}
    <p class="text-[11px] text-slate-500">A pessoa entra na página com este mesmo e-mail (criando a conta ou usando a que já tem). No primeiro login, os dados definidos aqui passam a valer.</p>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Adicionar</button></div>
  </form>`);
}
function formEditarAluno(id) {
  const a = ALUNOS_TELA.find(x => x.id === id);
  if (!a) return;
  abrirModal(`<form onsubmit="salvarEdicaoAluno(event, '${id}')" class="${CARTAO} w-full max-w-xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">Editar aluno</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    ${camposAluno(a, false)}
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Salvar</button></div>
  </form>`);
}
async function salvarEdicaoAluno(ev, id) {
  ev.preventDefault();
  try {
    await api('/admin/alunos/' + id, { method: 'PATCH', body: JSON.stringify(dadosDoForm(ev.target)) });
    fecharModal(); aviso('Aluno atualizado.'); mostrar('alunos');
  } catch (e) { aviso(e.message, true); }
}
async function salvarNovoAluno(ev) {
  ev.preventDefault();
  const f = ev.target;
  const email = f.email.value.trim();
  const comoAdmin = f.tornar_admin && f.tornar_admin.checked;
  if (comoAdmin && !confirm(`Cadastrar ${email} e dar acesso de administrador? A pessoa poderá editar questões, alunos e outros administradores.`)) return;
  try {
    await api('/admin/alunos', { method: 'POST', body: JSON.stringify({ email, ...dadosDoForm(f) }) });
    let msg = 'Aluno cadastrado. Os dados valem no primeiro login dele.';
    if (comoAdmin) {
      try {
        const r = await api('/admin/admins', { method: 'POST', body: JSON.stringify({ email }) });
        msg += r.email_enviado ? ' Também virou administrador; enviamos um e-mail avisando.' : ' Também virou administrador (o e-mail de aviso não saiu: avise a pessoa).';
      } catch (e) { msg += ' Mas não foi possível dar o acesso de administrador: ' + e.message; }
    }
    fecharModal(); aviso(msg); mostrar('alunos');
  } catch (e) { aviso(e.message, true); }
}
async function cancelarPre(email) {
  if (!confirm(`Cancelar o cadastro de ${email}?`)) return;
  await acao(() => api('/admin/alunos/pre/' + encodeURIComponent(email), { method: 'DELETE' }), 'Cadastro cancelado.');
  mostrar('alunos');
}
async function editarAluno(id, dados, caixa) {
  if (dados.admin !== undefined && !confirm(dados.admin ? 'Dar acesso de administrador a este aluno?' : 'Tirar o acesso de administrador deste aluno?')) { if (caixa) caixa.checked = !caixa.checked; return; }
  await acao(() => api('/admin/alunos/' + id, { method: 'PATCH', body: JSON.stringify(dados) }), 'Aluno atualizado.');
  mostrar('alunos');
}
async function apagarAluno(id) {
  const a = ALUNOS_TELA.find(x => x.id === id);
  if (!a) return;
  if (!confirm(`Apagar o aluno ${a.nome || a.email} (${a.email})?\n\nIsso remove o cadastro dele deste projeto (plano, perfil, foto e progresso de estudo). A conta de login continua existindo: se ele entrar de novo na página, volta como aluno novo, gratuito.\n\nPara impedir o acesso, mude o plano para "bloqueado" em vez de apagar.`)) return;
  await acao(() => api('/admin/alunos/' + id, { method: 'DELETE' }), 'Aluno apagado.');
  mostrar('alunos');
}
function renomearAluno(id) {
  const a = ALUNOS_TELA.find(x => x.id === id);
  const nome = prompt('Nome do aluno:', (a && a.nome) || '');
  if (nome !== null) editarAluno(id, { nome });
}
function paginacao(alvo, total, porPagina) {
  const f = filtros[alvo]; const paginas = Math.ceil(total / porPagina);
  if (paginas <= 1) return '';
  return `<div class="flex items-center gap-2 text-xs">
    <button ${f.pagina === 0 ? 'disabled' : ''} onclick="filtros.${alvo}.pagina--; mostrar('${alvo}')" class="${BOTAO2}">Anterior</button>
    <span>Página ${f.pagina + 1} de ${paginas}</span>
    <button ${f.pagina + 1 >= paginas ? 'disabled' : ''} onclick="filtros.${alvo}.pagina++; mostrar('${alvo}')" class="${BOTAO2}">Próxima</button></div>`;
}

// ---------- QUESTÕES ----------
let QUESTOES_TELA = [];
let VOLTAR_PARA = null;
let ALUNOS_TELA = [];
let PRE_TELA = [];
async function abaQuestoes() {
  VOLTAR_PARA = null;
  const f = filtros.questoes;
  const r = await api(`/admin/questoes?materia=${f.materia}&busca=${encodeURIComponent(f.busca)}&revisada=${f.revisada}&pagina=${f.pagina}`);
  QUESTOES_TELA = r.questoes;
  const lista = r.questoes.map((q, i) => `<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span class="font-mono font-bold">${esc(q.id)}</span>
        <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${esc(nomeMateria(q.materia))}</span>
        <span class="px-2 py-0.5 rounded-md ${q.revisada ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'} font-semibold">${q.revisada ? 'Revisada' : 'Não revisada'}</span>
        <span class="text-slate-500">${esc(q.fonte)}</span>
        ${q.reportes ? `<button onclick="filtros.reportes.status = 'aberto'; filtros.reportes.pagina = 0; mostrar('reportes')" class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 font-semibold inline-flex items-center gap-1"><i data-lucide="flag" class="w-3 h-3"></i>${q.reportes} reporte${q.reportes > 1 ? 's' : ''}</button>` : ''}
        <span class="ml-auto font-bold text-emerald-700 dark:text-emerald-400">Gabarito: ${esc(q.correta)}</span>
      </div>
      <p class="text-sm">${esc(q.enunciado)}</p>
      <div class="flex gap-2"><button onclick="formQuestao(${i})" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Editar</button>
        <button onclick="apagarQuestao('${esc(q.id)}')" class="${BOTAO_PERIGO}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Apagar</button></div>
    </div>`).join('');
  conteudo(`<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap gap-2 items-center justify-between">
      <h2 class="font-extrabold">Questões <span class="text-slate-500 font-semibold">(${r.total})</span></h2>
      <div class="flex gap-2"><button onclick="formQAPI()" class="${BOTAO2}"><i data-lucide="cloud-download" class="w-4 h-4"></i>Importar da QAPI</button>
      <button onclick="formImportar()" class="${BOTAO2}"><i data-lucide="upload" class="w-4 h-4"></i>Importar em lote</button>
      <button onclick="formQuestao(-1)" class="${BOTAO}"><i data-lucide="plus" class="w-4 h-4"></i>Nova questão</button></div>
    </div>
    <form onsubmit="event.preventDefault(); Object.assign(filtros.questoes, { materia: this.m.value, revisada: this.r.value, busca: this.b.value, pagina: 0 }); mostrar('questoes')" class="flex flex-wrap gap-2">
      <select name="m" class="${CAMPO} !w-auto">${opcoesMateria(f.materia, true)}</select>
      <select name="r" class="${CAMPO} !w-auto"><option value="">Revisadas e não revisadas</option><option value="nao" ${f.revisada === 'nao' ? 'selected' : ''}>Só não revisadas</option><option value="sim" ${f.revisada === 'sim' ? 'selected' : ''}>Só revisadas</option></select>
      <input name="b" value="${esc(f.busca)}" placeholder="Buscar no enunciado ou código" class="${CAMPO} !w-64"><button class="${BOTAO2}">Filtrar</button>
    </form>
    <div class="space-y-3">${lista || '<p class="text-sm text-slate-500">Nenhuma questão encontrada.</p>'}</div>
    ${paginacao('questoes', r.total, 50)}
  </div>`);
}
function abrirModal(html) { const m = document.getElementById('modal'); m.innerHTML = html; m.classList.remove('hidden'); icones(); }
function fecharModal() { const m = document.getElementById('modal'); m.classList.add('hidden'); m.innerHTML = ''; }
function formQuestao(i) {
  const q = i >= 0 ? QUESTOES_TELA[i] : { id: '', materia: filtros.questoes.materia || MATERIAS[0].id, enunciado: '', alternativas: { A: '', B: '', C: '', D: '' }, correta: 'A', comentario: '', fonte: 'Ensino Plus (autoral)', revisada: false };
  const letras = ['A', 'B', 'C', 'D', 'E'];
  abrirModal(`<form onsubmit="salvarQuestao(event, ${i >= 0 ? `'${esc(q.id)}'` : 'null'})" class="${CARTAO} w-full max-w-2xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">${i >= 0 ? 'Editar questão ' + esc(q.id) : 'Nova questão'}</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    <div class="grid sm:grid-cols-2 gap-3">
      <label class="text-xs font-bold">Matéria<select name="materia" class="${CAMPO} mt-1">${opcoesMateria(q.materia)}</select></label>
      <label class="text-xs font-bold">Código ${i >= 0 ? '' : '<span class="font-normal text-slate-500">(opcional)</span>'}<input name="codigo" value="${esc(q.id)}" ${i >= 0 ? 'disabled' : ''} class="${CAMPO} mt-1"></label>
    </div>
    <label class="text-xs font-bold block">Enunciado<textarea name="enunciado" required rows="4" class="${CAMPO} mt-1">${esc(q.enunciado)}</textarea></label>
    ${letras.map(l => `<label class="text-xs font-bold flex items-center gap-2"><input type="radio" name="correta" value="${l}" ${q.correta === l ? 'checked' : ''} title="Marcar como correta"><span class="w-4">${l})</span><input name="alt${l}" value="${esc((q.alternativas || {})[l] || '')}" placeholder="${l === 'E' ? 'Alternativa E (opcional)' : 'Alternativa ' + l}" class="${CAMPO}"></label>`).join('')}
    <p class="text-[11px] text-slate-500">Marque o círculo da alternativa correta.</p>
    <label class="text-xs font-bold block">Comentário / explicação (nas questões da QAPI, não aparece para o aluno)<textarea name="comentario" rows="3" class="${CAMPO} mt-1">${esc(q.comentario)}</textarea></label>
    <div class="grid sm:grid-cols-2 gap-3 items-end">
      <label class="text-xs font-bold">Fonte<input name="fonte" value="${esc(q.fonte)}" class="${CAMPO} mt-1"></label>
      <label class="text-xs font-bold inline-flex items-center gap-2 pb-2"><input type="checkbox" name="revisada" ${q.revisada ? 'checked' : ''}> Revisada por professor</label>
    </div>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Salvar</button></div>
  </form>`);
}
async function salvarQuestao(ev, id) {
  ev.preventDefault();
  const f = ev.target;
  const alternativas = {};
  ['A', 'B', 'C', 'D', 'E'].forEach(l => { if (f['alt' + l].value.trim()) alternativas[l] = f['alt' + l].value; });
  const dados = { id: id || f.codigo.value || null, materia: f.materia.value, enunciado: f.enunciado.value, alternativas, correta: (f.correta.value || ''), comentario: f.comentario.value, fonte: f.fonte.value, revisada: f.revisada.checked };
  try {
    await api(id ? '/admin/questoes/' + encodeURIComponent(id) : '/admin/questoes', { method: id ? 'PUT' : 'POST', body: JSON.stringify(dados) });
    fecharModal(); aviso('Questão salva.'); mostrar(VOLTAR_PARA || 'questoes'); VOLTAR_PARA = null;
  } catch (e) { aviso(e.message, true); }
}
async function apagarQuestao(id) {
  if (!confirm(`Apagar a questão ${id}? Ela some para todos os alunos. Uma cópia fica guardada no histórico.`)) return;
  await acao(() => api('/admin/questoes/' + encodeURIComponent(id), { method: 'DELETE' }), 'Questão apagada.');
  mostrar('questoes');
}

// ---------- REPORTES DE ERRO (enviados pelos alunos) ----------
async function abaReportes() {
  const f = filtros.reportes;
  const r = await api(`/admin/reportes?status=${f.status}&pagina=${f.pagina}`);
  const cor = { aberto: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300', resolvido: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300', descartado: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
  const lista = r.reportes.map(x => `<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span class="px-2 py-0.5 rounded-md font-semibold ${cor[x.status] || ''}">${esc(x.status)}</span>
        <strong>${esc(x.motivo_texto)}</strong>
        <span class="font-mono">${esc(x.questao)}</span>
        ${x.materia ? `<span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${esc(nomeMateria(x.materia))}</span>` : '<span class="text-rose-600">questão apagada</span>'}
        ${x.abertos_da_questao > 1 ? `<span class="text-rose-600 font-bold">${x.abertos_da_questao} reportes abertos nesta questão</span>` : ''}
        <span class="ml-auto text-slate-500">${data(x.criado_em)} · ${esc(x.email || 'sem login')}</span>
      </div>
      ${x.letra_proposta ? `<p class="text-sm"><strong>Resposta proposta pelo aluno: letra ${esc(x.letra_proposta)}</strong> (gabarito atual: ${esc(x.correta || '?')})</p>` : ''}
      ${x.detalhe ? `<p class="text-sm p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">${esc(x.detalhe)}</p>` : '<p class="text-xs text-slate-500">O aluno não escreveu detalhes.</p>'}
      ${x.enunciado ? `<p class="text-sm text-slate-600 dark:text-slate-400 line-clamp-3">${esc(x.enunciado)} <strong class="text-emerald-700 dark:text-emerald-400">(Gabarito: ${esc(x.correta)})</strong></p>` : ''}
      <textarea id="resp-${x.id}" maxlength="2000" rows="2" placeholder="Resposta para o aluno (opcional). Ele vê este texto na própria questão." class="${CAMPO} text-sm">${esc(x.resposta_admin || '')}</textarea>
      <div class="flex flex-wrap gap-2">
        ${x.materia ? `<button onclick="abrirQuestaoReportada('${esc(x.questao)}')" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Abrir e corrigir a questão</button>` : ''}
        ${x.status === 'aberto' ? `<button onclick="mudarReporte(${x.id}, 'resolvido', ${x.abertos_da_questao > 1})" class="${BOTAO2}"><i data-lucide="check" class="w-3.5 h-3.5"></i>Marcar resolvido</button>
          <button onclick="mudarReporte(${x.id}, 'descartado', ${x.abertos_da_questao > 1})" class="${BOTAO2}"><i data-lucide="x" class="w-3.5 h-3.5"></i>Descartar (não há erro)</button>`
          : `<button onclick="mudarReporte(${x.id}, 'aberto', false)" class="${BOTAO2}"><i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>Reabrir</button>`}
      </div>
    </div>`).join('');
  const op = (v, t) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${t}</option>`;
  conteudo(`<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap gap-2 items-center justify-between">
      <h2 class="font-extrabold">Questões em análise <span class="text-slate-500 font-semibold">(${r.abertos} ${r.abertos === 1 ? 'aberto' : 'abertos'})</span></h2>
      <select onchange="filtros.reportes.status = this.value; filtros.reportes.pagina = 0; mostrar('reportes')" class="${CAMPO} !w-auto">
        ${op('aberto', 'Abertos')}${op('resolvido', 'Resolvidos')}${op('descartado', 'Descartados')}${op('todos', 'Todos')}</select>
    </div>
    <p class="text-xs text-slate-500">Os alunos põem questões em análise com uma reclamação ou propondo outra resposta. Enquanto houver pedido aberto, a questão aparece para todos com o selo "Em análise". Corrija a questão, escreva uma resposta (opcional) e marque como resolvido; ou descarte se não houver erro.</p>
    <div class="space-y-3">${lista || '<p class="text-sm text-slate-500">Nenhum reporte aqui.</p>'}</div>
    ${paginacao('reportes', r.total, 50)}
  </div>`);
}
async function abrirQuestaoReportada(qid) {
  try {
    const r = await api(`/admin/questoes?busca=${encodeURIComponent(qid)}&limite=200`);
    const i = r.questoes.findIndex(q => q.id === qid);
    if (i < 0) { aviso('Questão não encontrada.', true); return; }
    QUESTOES_TELA = r.questoes; VOLTAR_PARA = aba; formQuestao(i);
  } catch (e) { aviso(e.message, true); }
}
async function mudarReporte(id, status, varios) {
  const todos = varios && status !== 'aberto' && confirm('Esta questão tem outros pedidos abertos. Aplicar a todos eles (com a mesma resposta)?');
  const campo = document.getElementById('resp-' + id);
  const resposta = campo ? campo.value : null;
  await acao(() => api('/admin/reportes/' + id, { method: 'PATCH', body: JSON.stringify({ status, todos_da_questao: todos, resposta }) }),
    { resolvido: 'Reporte marcado como resolvido.', descartado: 'Reporte descartado.', aberto: 'Reporte reaberto.' }[status]);
  mostrar('reportes');
}

// ---------- COMENTÁRIOS DOS ALUNOS ----------
async function abaComentarios() {
  const f = filtros.comentarios;
  const r = await api(`/admin/comentarios?status=${f.status}&pagina=${f.pagina}`);
  const lista = r.comentarios.map(x => `<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <strong>${esc(x.nome || 'Sem nome')}</strong><span class="text-slate-500">${esc(x.email)}</span>
        <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${esc(nomeMateria(x.materia))}</span>
        <span class="font-mono">${esc(x.questao)}</span>
        ${x.status === 'oculto' ? '<span class="px-2 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">oculto</span>' : ''}
        ${x.denuncias ? `<span class="text-rose-600 font-bold">${x.denuncias} denúncia${x.denuncias > 1 ? 's' : ''}</span>` : ''}
        <span class="ml-auto text-slate-500">${data(x.criado_em)}</span>
      </div>
      <p class="text-sm break-words whitespace-pre-line">${esc(x.texto)}</p>
      <p class="text-xs text-slate-600 dark:text-slate-400 line-clamp-3">${esc(x.enunciado)} <strong class="text-emerald-700 dark:text-emerald-400">(Gabarito: ${esc(x.correta)})</strong></p>
      <div class="flex flex-wrap gap-2">
        ${x.status === 'visivel' ? `<button onclick="mudarComentario(${x.id}, 'oculto')" class="${BOTAO2}"><i data-lucide="eye-off" class="w-3.5 h-3.5"></i>Ocultar</button>` : ''}
        ${x.status === 'oculto' || x.denuncias ? `<button onclick="mudarComentario(${x.id}, 'visivel')" class="${BOTAO2}"><i data-lucide="check" class="w-3.5 h-3.5"></i>${x.status === 'oculto' ? 'Voltar a mostrar' : 'Manter (não há problema)'}</button>` : ''}
        <button onclick="abrirQuestaoReportada('${esc(x.questao)}')" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Abrir a questão</button>
      </div>
    </div>`).join('');
  const op = (v, t) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${t}</option>`;
  conteudo(`<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap gap-2 items-center justify-between">
      <h2 class="font-extrabold">Comentários dos alunos <span class="text-slate-500 font-semibold">(denunciados: ${r.denunciados})</span></h2>
      <select onchange="filtros.comentarios.status = this.value; filtros.comentarios.pagina = 0; mostrar('comentarios')" class="${CAMPO} !w-auto">
        ${op('todos', 'Todos')}${op('denunciados', 'Denunciados')}${op('visiveis', 'Visíveis')}${op('ocultos', 'Ocultos')}</select>
    </div>
    <div class="space-y-3">${lista || '<p class="text-sm text-slate-500">Nenhum comentário aqui.</p>'}</div>
    ${paginacao('comentarios', r.total, 50)}
  </div>`);
}
async function mudarComentario(id, status) {
  await acao(() => api('/admin/comentarios/' + id, { method: 'PATCH', body: JSON.stringify({ status }) }),
    status === 'oculto' ? 'Comentário ocultado.' : 'Comentário visível para os alunos.');
  mostrar('comentarios');
}

// ---------- ASSINATURAS ----------
async function abaAssinaturas() {
  const r = await api('/admin/assinaturas');
  const dia = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—';
  const FORMA = { pix: 'Pix', pix_auto: 'Pix automático', cartao: 'Cartão' };
  const SITUACAO = { pendente: 'aguardando pagamento', ativa: 'ativa', cancelada: 'não renova mais', reembolsada: 'devolvida' };
  const situacao = !r.configurado ? 'Pagamento desligado: falta cadastrar a chave do Asaas no servidor.'
    : !r.cobranca_ativa ? 'A chave do Asaas está cadastrada, mas a cobrança está desligada em Textos da página > Acesso.'
    : r.teste ? 'Cobrança ligada em AMBIENTE DE TESTE do Asaas: nenhum pagamento é de verdade.' : 'Cobrança ligada.';
  conteudo(`<div class="${CARTAO} space-y-4">
    <div><h2 class="font-extrabold">Assinaturas</h2><p class="text-xs text-slate-500">${situacao}</p></div>
    <div class="space-y-3">${r.assinaturas.map(x => `<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1 text-sm">
      <div class="flex flex-wrap items-center gap-2"><strong>${esc(x.nome || 'Aluno apagado')}</strong><span class="text-xs text-slate-500">${esc(x.email || '')}</span>
        <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-semibold">${esc(SITUACAO[x.status] || x.status)}</span>
        <span class="ml-auto text-xs text-slate-500">${data(x.criada_em)}</span></div>
      <p class="text-xs text-slate-600 dark:text-slate-400">${x.plano === 'anual' ? 'Anual' : 'Mensal'} • ${FORMA[x.forma] || esc(x.forma)}${x.parcelas > 1 ? ` em ${x.parcelas}x` : ''} • R$ ${x.valor.toFixed(2).replace('.', ',')} • acesso até ${dia(x.plano_validade)} • código no Asaas: <span class="font-mono">${esc(x.asaas_pagamento || '—')}</span></p>
      ${x.reembolso_pedido_em && x.status !== 'reembolsada' ? `<p class="text-xs font-bold text-rose-600">Pediu o dinheiro de volta em ${data(x.reembolso_pedido_em)}. ${String(x.asaas_pagamento || '').startsWith('pay_') ? 'Faça o estorno no painel do Asaas; o acesso termina sozinho depois.' : 'No Asaas, ache o Pix pelo nome, dia e valor e faça o estorno. Depois mude o plano para gratuito na aba Alunos.'}</p>` : ''}
      ${x.renova && x.status === 'ativa' ? `<button onclick="cancelarAssinatura(${x.id})" class="${BOTAO2}">Cancelar renovação</button>` : ''}
    </div>`).join('') || '<p class="text-sm text-slate-500">Nenhuma assinatura ainda.</p>'}</div>
  </div>`);
}
async function cancelarAssinatura(id) {
  if (!confirm('Cancelar a renovação automática deste aluno? Ele continua com acesso até o fim do período pago.')) return;
  await acao(() => api(`/admin/assinaturas/${id}/cancelar`, { method: 'POST' }), 'Renovação cancelada.');
  mostrar('assinaturas');
}

// ---------- FLASHCARDS ----------
let CARDS_TELA = [];
async function abaCards() {
  const f = filtros.cards;
  CARDS_TELA = await api('/admin/flashcards?materia=' + f.materia);
  const lista = CARDS_TELA.map((c, i) => `<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
      <span class="text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${esc(nomeMateria(c.materia))}</span>
      <p class="text-sm font-bold">${esc(c.frente)}</p>
      <p class="text-sm text-slate-600 dark:text-slate-400">${c.verso}</p>
      <div class="flex gap-2"><button onclick="formCard(${i})" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Editar</button>
        <button onclick="apagarCard(${c.id})" class="${BOTAO_PERIGO}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Apagar</button></div>
    </div>`).join('');
  conteudo(`<div class="${CARTAO} space-y-4">
    <div class="flex flex-wrap gap-2 items-center justify-between">
      <h2 class="font-extrabold">Flashcards <span class="text-slate-500 font-semibold">(${CARDS_TELA.length})</span></h2>
      <div class="flex gap-2"><select onchange="filtros.cards.materia = this.value; mostrar('cards')" class="${CAMPO} !w-auto">${opcoesMateria(f.materia, true)}</select>
      <button onclick="formCard(-1)" class="${BOTAO}"><i data-lucide="plus" class="w-4 h-4"></i>Novo flashcard</button></div>
    </div>
    <div class="grid md:grid-cols-2 gap-3">${lista || '<p class="text-sm text-slate-500">Nenhum flashcard.</p>'}</div>
  </div>`);
}
function formCard(i) {
  const c = i >= 0 ? CARDS_TELA[i] : { materia: filtros.cards.materia || MATERIAS[0].id, frente: '', verso: '' };
  abrirModal(`<form onsubmit="salvarCard(event, ${i >= 0 ? c.id : 'null'})" class="${CARTAO} w-full max-w-xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">${i >= 0 ? 'Editar flashcard' : 'Novo flashcard'}</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    <label class="text-xs font-bold block">Matéria<select name="materia" class="${CAMPO} mt-1">${opcoesMateria(c.materia)}</select></label>
    <label class="text-xs font-bold block">Frente (pergunta)<textarea name="frente" required rows="2" class="${CAMPO} mt-1">${esc(c.frente)}</textarea></label>
    <label class="text-xs font-bold block">Verso (resposta) <span class="font-normal text-slate-500">aceita &lt;strong&gt; para negrito</span><textarea name="verso" required rows="4" class="${CAMPO} mt-1">${esc(c.verso)}</textarea></label>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Salvar</button></div>
  </form>`);
}
async function salvarCard(ev, id) {
  ev.preventDefault();
  const f = ev.target;
  try {
    await api(id ? '/admin/flashcards/' + id : '/admin/flashcards', { method: id ? 'PUT' : 'POST', body: JSON.stringify({ materia: f.materia.value, frente: f.frente.value, verso: f.verso.value }) });
    fecharModal(); aviso('Flashcard salvo.'); mostrar('cards');
  } catch (e) { aviso(e.message, true); }
}
async function apagarCard(id) {
  if (!confirm('Apagar este flashcard? Uma cópia fica guardada no histórico.')) return;
  await acao(() => api('/admin/flashcards/' + id, { method: 'DELETE' }), 'Flashcard apagado.');
  mostrar('cards');
}

// ---------- MATÉRIAS ----------
async function abaMaterias() {
  MATERIAS = await fetch(API + '/materias').then(r => r.json());
  conteudo(`<div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-slate-600 dark:text-slate-400">Edite o nome e os tópicos do edital verticalizado. Um tópico por linha. Matéria básica aparece em todas as áreas.</p>
      <button onclick="formNovaMateria()" class="${BOTAO}"><i data-lucide="plus" class="w-4 h-4"></i>Nova matéria</button>
    </div>
    <div class="grid md:grid-cols-2 gap-4">${MATERIAS.map(m => `<form onsubmit="salvarMateria(event, '${m.id}')" class="${CARTAO} space-y-2">
      <input name="nome" required value="${esc(m.nome)}" class="${CAMPO} font-bold">
      <label class="inline-flex items-center gap-2 text-xs font-semibold"><input type="checkbox" name="comum" ${m.comum ? 'checked' : ''}> Matéria básica (aparece em todas as áreas)</label>
      <textarea name="topicos" rows="6" class="${CAMPO} text-xs">${esc(m.topicos.join('\n'))}</textarea>
      <div class="flex gap-2"><button class="${BOTAO2}"><i data-lucide="save" class="w-3.5 h-3.5"></i>Salvar</button>
        <button type="button" onclick="apagarMateria('${m.id}')" class="${BOTAO_PERIGO}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Apagar</button></div>
    </form>`).join('')}</div></div>`);
}
async function salvarMateria(ev, id) {
  ev.preventDefault();
  const f = ev.target;
  await acao(() => api('/admin/materias/' + id, { method: 'PUT', body: JSON.stringify({ nome: f.nome.value, comum: f.comum.checked, topicos: f.topicos.value.split('\n') }) }), 'Matéria salva.');
}
function formNovaMateria() {
  abrirModal(`<form onsubmit="salvarNovaMateria(event)" class="${CARTAO} w-full max-w-lg space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">Nova matéria</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    <label class="text-xs font-bold block">Nome<input name="nome" required maxlength="80" class="${CAMPO} mt-1" placeholder="Ex.: Direito Eleitoral"></label>
    <label class="inline-flex items-center gap-2 text-xs font-semibold"><input type="checkbox" name="comum"> Matéria básica (aparece em todas as áreas)</label>
    <label class="text-xs font-bold block">Tópicos do edital <span class="font-normal text-slate-500">(um por linha)</span><textarea name="topicos" rows="6" class="${CAMPO} mt-1"></textarea></label>
    <p class="text-[11px] text-slate-500">Depois de criar, inclua a matéria nas áreas desejadas na aba Áreas.</p>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Criar</button></div>
  </form>`);
}
async function salvarNovaMateria(ev) {
  ev.preventDefault();
  const f = ev.target;
  try {
    await api('/admin/materias', { method: 'POST', body: JSON.stringify({ nome: f.nome.value, comum: f.comum.checked, topicos: f.topicos.value.split('\n') }) });
    fecharModal(); aviso('Matéria criada.'); mostrar('materias');
  } catch (e) { aviso(e.message, true); }
}
async function apagarMateria(id) {
  const m = MATERIAS.find(x => x.id === id);
  if (!confirm(`Apagar a matéria "${m ? m.nome : id}"? Ela sai também das áreas. Só é possível se não tiver questões nem flashcards.`)) return;
  await acao(() => api('/admin/materias/' + id, { method: 'DELETE' }), 'Matéria apagada.');
  mostrar('materias');
}

// ---------- ÁREAS ----------
const ICONES_AREA = ['briefcase', 'scale', 'gavel', 'shield', 'siren', 'landmark', 'piggy-bank', 'banknote', 'calculator', 'heart-pulse', 'stethoscope', 'graduation-cap', 'book-open', 'cpu', 'laptop', 'building-2', 'users', 'wrench', 'globe'];
const CORES_AREA = [['blue', 'Azul'], ['indigo', 'Índigo'], ['slate', 'Cinza'], ['emerald', 'Verde'], ['amber', 'Âmbar'], ['rose', 'Rosa'], ['violet', 'Violeta'], ['cyan', 'Ciano'], ['orange', 'Laranja']];
const COR_CLASSE = { blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300', indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300', slate: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300', amber: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', rose: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300', violet: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300', cyan: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950 dark:text-cyan-300', orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' };
let AREAS_TELA = [];
async function abaAreas() {
  MATERIAS = await fetch(API + '/materias').then(r => r.json());
  AREAS_TELA = await fetch(API + '/areas').then(r => r.json());
  conteudo(`<div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-slate-600 dark:text-slate-400">As áreas são as opções que o aluno escolhe na página inicial. Cada área tem seus cargos e suas matérias (as básicas entram em todas).</p>
      <button onclick="formArea(-1)" class="${BOTAO}"><i data-lucide="plus" class="w-4 h-4"></i>Nova área</button>
    </div>
    <div class="grid md:grid-cols-2 gap-4">${AREAS_TELA.map((a, i) => `<div class="${CARTAO} space-y-3">
      <div class="flex items-start gap-3">
        <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${COR_CLASSE[a.cor] || COR_CLASSE.blue}"><i data-lucide="${esc(a.icone)}" class="w-5 h-5"></i></span>
        <div class="min-w-0"><strong class="block">${esc(a.nome)}</strong><span class="text-xs text-slate-600 dark:text-slate-400">${esc(a.descricao || '')}</span></div>
      </div>
      <p class="text-xs"><strong>Cargos:</strong> ${a.cargos.length ? esc(a.cargos.join(' • ')) : '—'}</p>
      <p class="text-xs"><strong>Matérias:</strong> ${a.materias.length ? a.materias.map(nomeMateria).map(esc).join(', ') : '—'}</p>
      <div class="flex gap-2"><button onclick="formArea(${i})" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Editar</button>
        <button onclick="apagarArea('${a.id}')" class="${BOTAO_PERIGO}"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i>Apagar</button></div>
    </div>`).join('')}</div></div>`);
}
function formArea(i) {
  const a = i >= 0 ? AREAS_TELA[i] : { nome: '', descricao: '', icone: 'briefcase', cor: 'blue', cargos: [], materias: [] };
  const icones = ICONES_AREA.includes(a.icone) ? ICONES_AREA : [a.icone, ...ICONES_AREA];
  abrirModal(`<form onsubmit="salvarArea(event, ${i >= 0 ? `'${a.id}'` : 'null'})" class="${CARTAO} w-full max-w-xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">${i >= 0 ? 'Editar área' : 'Nova área'}</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    <label class="text-xs font-bold block">Nome<input name="nome" required maxlength="60" value="${esc(a.nome)}" class="${CAMPO} mt-1"></label>
    <label class="text-xs font-bold block">Descrição<textarea name="descricao" rows="2" maxlength="200" class="${CAMPO} mt-1">${esc(a.descricao || '')}</textarea></label>
    <div class="grid sm:grid-cols-2 gap-3">
      <label class="text-xs font-bold block">Ícone<select name="icone" class="${CAMPO} mt-1">${icones.map(x => `<option ${x === a.icone ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="text-xs font-bold block">Cor<select name="cor" class="${CAMPO} mt-1">${CORES_AREA.map(([v, n]) => `<option value="${v}" ${v === a.cor ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>
    <label class="text-xs font-bold block">Cargos <span class="font-normal text-slate-500">(um por linha)</span><textarea name="cargos" rows="3" class="${CAMPO} mt-1">${esc(a.cargos.join('\n'))}</textarea></label>
    <fieldset class="space-y-1"><legend class="text-xs font-bold mb-1">Matérias desta área</legend>
      <div class="grid sm:grid-cols-2 gap-1 max-h-56 overflow-y-auto p-2 rounded-xl border border-slate-300 dark:border-slate-700">${MATERIAS.map(m => `<label class="text-xs inline-flex items-center gap-2"><input type="checkbox" name="mat" value="${m.id}" ${a.materias.includes(m.id) ? 'checked' : ''}>${esc(m.nome)}${m.comum ? ' <span class="text-slate-500">(básica)</span>' : ''}</label>`).join('')}</div>
    </fieldset>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button class="${BOTAO}">Salvar</button></div>
  </form>`);
}
async function salvarArea(ev, id) {
  ev.preventDefault();
  const f = ev.target;
  const dados = { nome: f.nome.value, descricao: f.descricao.value, icone: f.icone.value, cor: f.cor.value, cargos: f.cargos.value.split('\n'), materias: [...f.querySelectorAll('input[name=mat]:checked')].map(x => x.value) };
  try {
    await api(id ? '/admin/areas/' + id : '/admin/areas', { method: id ? 'PUT' : 'POST', body: JSON.stringify(dados) });
    fecharModal(); aviso('Área salva.'); mostrar('areas');
  } catch (e) { aviso(e.message, true); }
}
async function apagarArea(id) {
  const a = AREAS_TELA.find(x => x.id === id);
  if (!confirm(`Apagar a área "${a ? a.nome : id}"? Ela some da página inicial. As matérias, questões e flashcards não são apagados.`)) return;
  await acao(() => api('/admin/areas/' + id, { method: 'DELETE' }), 'Área apagada.');
  mostrar('areas');
}

// ---------- IMPORTAR QUESTÕES (CSV ou JSON) ----------
let LOTE = [];
function parseCSV(texto) {
  texto = texto.replace(/^\uFEFF/, '');
  const primeira = texto.split(/\r?\n/)[0] || '';
  const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ';' : ',';
  const linhas = []; let campo = '', linha = [], aspas = false;
  const fechar = () => { linha.push(campo); campo = ''; if (linha.some(x => x.trim() !== '')) linhas.push(linha); linha = []; };
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; }
    else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; fechar(); }
    else campo += ch;
  }
  if (campo !== '' || linha.length) fechar();
  if (!linhas.length) return [];
  const cab = linhas.shift().map(h => h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  return linhas.map(l => {
    const o = Object.fromEntries(cab.map((h, i) => [h, (l[i] || '').trim()]));
    if (!o.correta && o.gabarito) o.correta = o.gabarito;
    if (!o.comentario && o.explicacao) o.comentario = o.explicacao;
    if (!o.enunciado && o.questao) o.enunciado = o.questao;
    return o;
  });
}
function baixarModelo() {
  const csv = '\uFEFFid;materia;enunciado;a;b;c;d;e;correta;comentario;fonte;revisada\n;Língua Portuguesa;"Exemplo de enunciado, com vírgula?";Alternativa A;Alternativa B;Alternativa C;Alternativa D;;B;Explicação da resposta;QAPI;nao\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'modelo-questoes.csv'; a.click(); URL.revokeObjectURL(a.href);
}
function formImportar() {
  LOTE = [];
  abrirModal(`<div class="${CARTAO} w-full max-w-2xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">Importar questões em lote</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    <p class="text-xs text-slate-600 dark:text-slate-400">Envie um arquivo <strong>CSV</strong> (separado por vírgula ou ponto e vírgula, como o Excel salva) ou <strong>JSON</strong>. Colunas: <span class="font-mono">materia, enunciado, a, b, c, d, e, correta, comentario</span> e, se quiser, <span class="font-mono">id, fonte, revisada</span>. A matéria pode ser o nome ou o código de uma matéria já cadastrada. Máximo de 2000 questões por arquivo.</p>
    <button type="button" onclick="baixarModelo()" class="${BOTAO2}"><i data-lucide="download" class="w-4 h-4"></i>Baixar modelo CSV</button>
    <label class="text-xs font-bold block">Fonte das questões <span class="font-normal text-slate-500">(usada quando o arquivo não traz a coluna fonte)</span><input id="imp-fonte" value="Importada" maxlength="120" class="${CAMPO} mt-1" placeholder="Ex.: QAPI"></label>
    <input id="imp-arquivo" type="file" accept=".csv,.json,text/csv,application/json" onchange="lerArquivoImport(this.files[0])" class="text-xs">
    <div id="imp-resultado" class="text-sm"></div>
    <p class="text-[11px] text-slate-500">As questões importadas entram como <strong>não revisadas</strong>. Se usar questões da QAPI, lembre de manter a atribuição visível na página.</p>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Cancelar</button><button id="imp-botao" disabled onclick="importarAgora()" class="${BOTAO} disabled:opacity-40">Importar</button></div>
  </div>`);
}
async function lerArquivoImport(arquivo) {
  const res = document.getElementById('imp-resultado'), botao = document.getElementById('imp-botao');
  botao.disabled = true; LOTE = [];
  if (!arquivo) return;
  try {
    const texto = await arquivo.text();
    if (/\.json$/i.test(arquivo.name)) { const j = JSON.parse(texto); LOTE = Array.isArray(j) ? j : (j.questoes || []); }
    else LOTE = parseCSV(texto);
    if (!LOTE.length) throw new Error('O arquivo não tem questões.');
    if (LOTE.length > 2000) throw new Error(`O arquivo tem ${LOTE.length} questões. Divida em arquivos de até 2000.`);
    res.innerHTML = '<span class="text-slate-500">Conferindo...</span>';
    const r = await api('/admin/questoes/importar', { method: 'POST', body: JSON.stringify({ questoes: LOTE, fonte: document.getElementById('imp-fonte').value, aplicar: false }) });
    res.innerHTML = `<p class="font-semibold"><span class="text-emerald-600">${r.validas} prontas para importar</span>${r.total_erros ? ` • <span class="text-rose-600">${r.total_erros} com problema (serão ignoradas)</span>` : ''}</p>
      ${r.total_erros ? `<ul class="mt-2 max-h-40 overflow-y-auto text-xs space-y-0.5">${r.erros.slice(0, 50).map(e => `<li>Linha ${e.linha}: ${esc(e.erro)}</li>`).join('')}${r.total_erros > 50 ? `<li>... e mais ${r.total_erros - 50}</li>` : ''}</ul>` : ''}`;
    botao.textContent = `Importar ${r.validas} questões`; botao.disabled = r.validas === 0;
  } catch (e) { res.innerHTML = `<p class="text-rose-600 font-semibold">${esc(e.message)}</p>`; }
}
async function importarAgora() {
  const botao = document.getElementById('imp-botao');
  botao.disabled = true; botao.textContent = 'Importando...';
  try {
    const r = await api('/admin/questoes/importar', { method: 'POST', body: JSON.stringify({ questoes: LOTE, fonte: document.getElementById('imp-fonte').value, aplicar: true }) });
    fecharModal(); aviso(`${r.gravadas} questões importadas.`); mostrar('questoes');
  } catch (e) { aviso(e.message, true); botao.disabled = false; botao.textContent = 'Tentar de novo'; }
}

// ---------- IMPORTAÇÃO DA QAPI ----------
// O servidor busca as questões na QAPI (com a chave guardada lá) e grava no banco.
// Cada página = 1 cota (R$ 0,01) e traz até 10 questões; textos de apoio custam 1 cota cada, uma vez só.
// Importar de novo a mesma matéria continua de onde parou e não repete questões.
async function formQAPI(pre) {
  let s = { materias: [], configurada: true }, feitas = [];
  try { [s, feitas] = await Promise.all([api('/admin/qapi/sugestoes'), api('/admin/qapi/importacoes')]); } catch (e) { aviso(e.message, true); return; }
  const progresso = {};
  feitas.forEach(f => { try { const k = JSON.parse(f.chave); if (!k.banca && !k.ano) progresso[k.materia] = f; } catch (e) {} });
  const linha = n => { const f = progresso[n]; return f ? ` — ${Math.min(f.total || 0, (f.proxima_pagina - 1) * 10)} de ${f.total} já buscadas` : ''; };
  abrirModal(`<div class="${CARTAO} w-full max-w-2xl space-y-3 my-8">
    <div class="flex justify-between items-center"><h2 class="font-extrabold">Importar questões da QAPI</h2><button type="button" onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>
    ${s.configurada ? '' : `<p class="text-xs p-3 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">A chave da QAPI não está configurada no servidor. Cadastre a variável <span class="font-mono">QAPI_KEY</span> no Easypanel.</p>`}
    <p class="text-xs text-slate-600 dark:text-slate-400">Questões reais de concursos, com gabarito oficial e comentário. Cada página custa <strong>1 cota (R$ 0,01)</strong> e traz até 10 questões. Importar de novo continua de onde parou.</p>
    <div class="space-y-1"><p class="text-xs font-bold">Matérias trabalhistas</p>
      ${s.materias.map(n => `<button type="button" onclick="document.getElementById('qp-materia').value=this.dataset.n" data-n="${esc(n)}" class="block w-full text-left text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-indigo-400"><strong>${esc(n)}</strong><span class="text-slate-500">${esc(linha(n))}</span></button>`).join('')}
    </div>
    <label class="text-xs font-bold block">Matéria na QAPI (nome exato)<input id="qp-materia" class="${CAMPO} mt-1" placeholder="Ex.: Direito do Trabalho"></label>
    <label class="text-xs font-bold block">Guardar na matéria<select id="qp-destino" class="${CAMPO} mt-1"><option value="">Criar ou usar matéria com o mesmo nome</option>${opcoesMateria('')}</select></label>
    <div class="grid grid-cols-3 gap-2">
      <label class="text-xs font-bold block">Banca (opcional)<input id="qp-banca" class="${CAMPO} mt-1" placeholder="Ex.: FCC"></label>
      <label class="text-xs font-bold block">Ano (opcional)<input id="qp-ano" inputmode="numeric" maxlength="4" class="${CAMPO} mt-1" placeholder="Ex.: 2024"></label>
      <label class="text-xs font-bold block">Páginas (máx. 60)<input id="qp-paginas" type="number" min="1" max="60" value="10" oninput="document.getElementById('qp-custo').textContent = 'até ' + (this.value * 10) + ' questões • cerca de R$ ' + (this.value * 0.01).toFixed(2).replace('.', ',')" class="${CAMPO} mt-1"></label>
    </div>
    <p id="qp-custo" class="text-xs text-slate-600 dark:text-slate-400">até 100 questões • cerca de R$ 0,10</p>
    <div id="qp-resultado" class="text-sm"></div>
    <p class="text-[11px] text-slate-500">As questões entram como <strong>não revisadas</strong> e mostram "Questões fornecidas por QAPI" para o aluno, como pedem os termos da QAPI. Depois, inclua a matéria nas áreas certas (aba Áreas).</p>
    <div class="flex justify-end gap-2"><button type="button" onclick="fecharModal()" class="${BOTAO2}">Fechar</button><button id="qp-botao" onclick="importarQAPI()" class="${BOTAO}" ${s.configurada ? '' : 'disabled'}>Importar</button></div>
  </div>`);
  if (pre) {   // veio do aviso de matérias com poucas questões
    document.getElementById('qp-materia').value = pre.materia || '';
    document.getElementById('qp-destino').value = pre.destino || '';
    const pg = document.getElementById('qp-paginas'); pg.value = pre.paginas || 10; pg.dispatchEvent(new Event('input'));
  }
}
async function importarQAPI() {
  const v = id => document.getElementById(id).value.trim();
  const corpo = { materia_qapi: v('qp-materia'), materia: v('qp-destino'), banca: v('qp-banca'), ano: v('qp-ano'), paginas: Number(v('qp-paginas')) || 1 };
  if (!corpo.materia_qapi) { aviso('Informe a matéria da QAPI.', true); return; }
  const botao = document.getElementById('qp-botao'), res = document.getElementById('qp-resultado');
  botao.disabled = true; botao.textContent = 'Importando...';
  res.innerHTML = '<p class="text-slate-500">Buscando na QAPI. Pode levar alguns segundos por página.</p>';
  try {
    const r = await api('/admin/qapi/importar', { method: 'POST', body: JSON.stringify(corpo) });
    res.innerHTML = `<div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs space-y-1">
      <p><strong>${r.gravadas} questões novas</strong> gravadas em <strong>${esc(nomeMateria(r.materia) || r.materia)}</strong>.</p>
      <p>${r.repetidas} já existiam • ${r.ignoradas} ignoradas (incompletas) • ${r.cotas} cotas usadas (R$ ${(r.cotas * 0.01).toFixed(2).replace('.', ',')})</p>
      <p>A QAPI tem ${r.total_na_qapi ?? '?'} questões com esse filtro. ${r.paginas_restantes ? `Faltam ${r.paginas_restantes} páginas: clique em Importar de novo para continuar.` : 'Todas já foram buscadas.'}</p></div>`;
    MATERIAS = await fetch(API + '/materias').then(x => x.json());
    if (document.getElementById('bloco-poucas')) mostrarPoucas();   // atualiza o aviso do Resumo
  } catch (e) { res.innerHTML = ''; aviso(e.message, true); }
  botao.disabled = false; botao.textContent = 'Importar';
}

// ---------- HISTÓRICO ----------
const NOMES_ACAO = { editar_texto: 'Editou texto da página', criar_materia: 'Criou matéria', apagar_materia: 'Apagou matéria', criar_area: 'Criou área', editar_area: 'Editou área', apagar_area: 'Apagou área', apagar_aluno: 'Apagou aluno', importar_questoes: 'Importou questões', importar_qapi: 'Importou questões da QAPI', cancelar_assinatura: 'Cancelou renovação de assinatura', pre_cadastrar_aluno: 'Cadastrou aluno', cancelar_pre_cadastro: 'Cancelou cadastro de aluno', adicionar_admin: 'Deu acesso de admin', convidar_admin: 'Convidou admin', cancelar_convite: 'Cancelou convite de admin', remover_admin: 'Removeu admin', editar_aluno: 'Editou aluno', criar_questao: 'Criou questão', editar_questao: 'Editou questão', apagar_questao: 'Apagou questão', criar_flashcard: 'Criou flashcard', editar_flashcard: 'Editou flashcard', apagar_flashcard: 'Apagou flashcard', editar_materia: 'Editou matéria' };
async function abaHistorico() {
  const h = await api('/admin/historico');
  conteudo(`<div class="${CARTAO} space-y-3"><h2 class="font-extrabold">Histórico de alterações</h2>
    <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-xs text-slate-500 uppercase"><th class="pb-2">Quando</th><th>Quem</th><th>O quê</th><th>Item</th></tr></thead><tbody>
    ${h.map(l => `<tr class="border-t border-slate-200 dark:border-slate-800"><td class="py-2 pr-3 text-xs">${data(l.criado_em)}</td><td class="pr-3 text-xs">${esc(l.admin || '—')}</td><td class="pr-3">${esc(NOMES_ACAO[l.acao] || l.acao)}</td><td class="font-mono text-xs">${esc(l.alvo)}</td></tr>`).join('') || '<tr><td colspan="4" class="py-4 text-slate-500">Nenhuma alteração ainda.</td></tr>'}
    </tbody></table></div></div>`);
}

// ---------- ADMINISTRADORES ----------
async function abaAdmins() {
  const r = await api('/admin/admins');
  const linhas = r.admins.map(a => `<tr class="border-t border-slate-200 dark:border-slate-800">
      <td class="py-2 pr-3"><strong>${esc(a.nome || '—')}</strong><span class="block text-xs text-slate-500">${esc(a.email)}</span></td>
      <td class="pr-3 text-xs">${a.principal ? '<span class="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-bold">Principal</span>' : 'Administrador'}</td>
      <td class="pr-3 text-xs">${data(a.criado_em)}</td>
      <td class="text-right">${a.principal ? '' : `<button onclick="removerAdmin('${a.id}', '${esc(a.email)}')" class="${BOTAO_PERIGO}"><i data-lucide="user-minus" class="w-3.5 h-3.5"></i>Remover</button>`}</td>
    </tr>`).join('');
  const convites = r.convites.map(c => `<tr class="border-t border-slate-200 dark:border-slate-800">
      <td class="py-2 pr-3">${esc(c.email)}</td><td class="pr-3 text-xs">Convidado por ${esc(c.convidado_por || '—')}</td><td class="pr-3 text-xs">${data(c.criado_em)}</td>
      <td class="text-right"><button onclick="cancelarConvite('${esc(c.email)}')" class="${BOTAO2}">Cancelar convite</button></td></tr>`).join('');
  conteudo(`<div class="space-y-4">
    <form onsubmit="adicionarAdmin(event)" class="${CARTAO} space-y-3">
      <h2 class="font-extrabold">Adicionar administrador</h2>
      <p class="text-xs text-slate-600 dark:text-slate-400">Digite o e-mail com que a pessoa entra na página. Se ela já entrou na página, vira administradora na hora. Se ainda não entrou, fica como convite e vira administradora no primeiro login. Para cadastrar alguém <strong>sem</strong> acesso de administrador, use <strong>Alunos &gt; Adicionar aluno</strong>.</p>
      <div class="flex flex-wrap gap-2"><input name="email" type="email" required placeholder="email@exemplo.com" class="${CAMPO} !w-72"><button class="${BOTAO}"><i data-lucide="user-plus" class="w-4 h-4"></i>Adicionar</button></div>
    </form>
    <div class="${CARTAO} space-y-3"><h2 class="font-extrabold">Administradores <span class="text-slate-500 font-semibold">(${r.admins.length})</span></h2>
      <div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-left text-xs text-slate-500 uppercase"><th class="pb-2">Pessoa</th><th>Tipo</th><th>Desde</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div></div>
    ${r.convites.length ? `<div class="${CARTAO} space-y-3"><h2 class="font-extrabold">Convites pendentes <span class="text-slate-500 font-semibold">(${r.convites.length})</span></h2>
      <div class="overflow-x-auto"><table class="w-full text-sm"><tbody>${convites}</tbody></table></div></div>` : ''}
  </div>`);
}
async function adicionarAdmin(ev) {
  ev.preventDefault();
  const email = ev.target.email.value.trim();
  if (!confirm(`Dar acesso de administrador para ${email}? A pessoa poderá editar questões, alunos e outros administradores.`)) return;
  try {
    const r = await api('/admin/admins', { method: 'POST', body: JSON.stringify({ email }) });
    const sobreEmail = r.ja_estava ? ' (Já estava na lista; nenhum e-mail novo foi enviado.)'
      : r.email_enviado ? ' Enviamos um e-mail avisando a pessoa.' : ' Não foi possível mandar o e-mail de aviso: avise a pessoa você mesmo.';
    aviso((r.situacao === 'admin' ? 'Administrador adicionado.' : 'Convite criado. A pessoa vira administradora no primeiro login.') + sobreEmail);
    mostrar('admins');
  } catch (e) { aviso(e.message, true); }
}
async function removerAdmin(id, email) {
  if (!confirm(`Tirar o acesso de administrador de ${email}?`)) return;
  await acao(() => api('/admin/admins/' + id, { method: 'DELETE' }), 'Acesso removido.');
  mostrar('admins');
}
async function cancelarConvite(email) {
  if (!confirm(`Cancelar o convite de ${email}?`)) return;
  await acao(() => api('/admin/admins/convites/' + encodeURIComponent(email), { method: 'DELETE' }), 'Convite cancelado.');
  mostrar('admins');
}

// ---------- DESEMPENHO DE UM ALUNO ----------
async function verDesempenho(id) {
  abrirModal(`<div class="${CARTAO} w-full max-w-2xl my-8 text-sm">Carregando...</div>`);
  try {
    const d = await api(`/admin/alunos/${id}/desempenho`);
    const a = d.aluno;
    const topo = `<div class="flex justify-between items-start gap-3"><div><h2 class="font-extrabold">Desempenho</h2><p class="text-xs text-slate-500">${esc(a.nome || '—')} • ${esc(a.email)}</p></div><button onclick="fecharModal()"><i data-lucide="x" class="w-5 h-5"></i></button></div>`;
    if (d.sem_progresso) {
      abrirModal(`<div class="${CARTAO} w-full max-w-2xl my-8 space-y-3">${topo}<p class="text-sm text-slate-600 dark:text-slate-400">Este aluno ainda não tem progresso guardado. Ele aparece aqui depois de responder questões ou usar a página logado.</p></div>`);
      return;
    }
    const pct = d.respondidas ? Math.round(d.acertos / d.respondidas * 100) : 0;
    const caixa = (r, v, sub) => `<div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"><span class="text-[10px] font-bold uppercase text-slate-500">${r}</span><strong class="block text-xl">${v}</strong>${sub ? `<span class="text-[11px] text-slate-500">${sub}</span>` : ''}</div>`;
    const barra = m => {
      const p = Math.round(m.acertos / m.total * 100);
      const cor = p >= 75 ? 'bg-emerald-500' : p >= 50 ? 'bg-amber-500' : 'bg-rose-500';
      return `<div><div class="flex justify-between text-xs font-bold mb-1"><span>${esc(m.materia)} <span class="font-normal text-slate-500">(${m.total})</span></span><span>${p}%</span></div><div class="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="${cor} h-full rounded-full" style="width:${p}%"></div></div></div>`;
    };
    const edital = Object.entries(d.edital_topicos || {});
    abrirModal(`<div class="${CARTAO} w-full max-w-2xl my-8 space-y-4">${topo}
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        ${caixa('Questões respondidas', d.respondidas)}
        ${caixa('Aproveitamento', d.respondidas ? pct + '%' : '—', d.respondidas ? d.acertos + ' acertos' : '')}
        ${caixa('Dias estudados', d.dias_estudados, d.ultimo_dia ? 'último: ' + dia(d.ultimo_dia) : '')}
        ${caixa('Sequência', d.sequencia + (d.sequencia === 1 ? ' dia' : ' dias'))}
        ${caixa('Flashcards revisados', d.flashcards_revisados, d.flashcards_criados + ' criados por ele')}
        ${caixa('Redação', d.redacao_palavras + ' palavras', 'no rascunho atual')}
      </div>
      <div class="space-y-3"><h3 class="font-bold text-sm">Aproveitamento por matéria</h3>${d.por_materia.length ? d.por_materia.map(barra).join('') : '<p class="text-xs text-slate-500">Nenhuma questão respondida.</p>'}</div>
      ${edital.length ? `<div class="space-y-1"><h3 class="font-bold text-sm">Edital verticalizado</h3>${edital.map(([n, q]) => `<p class="text-xs">${esc(n)}: <strong>${q}</strong> tópicos marcados como estudados</p>`).join('')}</div>` : ''}
      <p class="text-[11px] text-slate-500">Atualizado em ${data(d.atualizado)}.</p>
    </div>`);
  } catch (e) { fecharModal(); aviso(e.message, true); }
}

// ---------- TEXTOS DA PÁGINA ----------
let TEXTOS = {};
async function abaTextos() {
  TEXTOS = await fetch(API + '/conteudo').then(r => r.json());
  const mods = TEXTOS.modulos || {}, guias = TEXTOS.guias || {};
  const nomeGuia = id => id === 'inicio' ? 'Página inicial' : ((mods[id] || {}).nome || id);
  const sec = (titulo, dica, corpo, chave) => `<form onsubmit="salvarTexto(event, '${chave}')" class="${CARTAO} space-y-3"><div><h2 class="font-extrabold">${titulo}</h2><p class="text-xs text-slate-500">${dica}</p></div>${corpo}<button class="${BOTAO}"><i data-lucide="save" class="w-4 h-4"></i>Salvar</button></form>`;
  const pg = TEXTOS.pegadinhas || { alerta: [], excecao: [] };
  conteudo(`<div class="space-y-4">
    ${sec('Módulos', 'Nome e descrição de cada cartão da página inicial.', Object.entries(mods).map(([id, m]) => `<div class="grid sm:grid-cols-3 gap-2"><input name="nome_${id}" value="${esc(m.nome)}" maxlength="60" class="${CAMPO} font-bold"><textarea name="desc_${id}" rows="2" maxlength="300" class="${CAMPO} sm:col-span-2 text-xs">${esc(m.desc)}</textarea></div>`).join(''), 'modulos')}
    ${sec('Acesso à página dos alunos', 'Define se o aluno precisa entrar com a conta para estudar. Sem login, as questões ficam abertas a qualquer visitante e o progresso fica só no navegador de cada pessoa (não há perfil, plano por conta nem desempenho por aluno). Ao mudar, ajuste também o texto do rodapé. Antes de importar as questões da QAPI, volte a exigir login.', `<label class="inline-flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="login_obrigatorio" ${(TEXTOS.acesso || { login_obrigatorio: true }).login_obrigatorio ? 'checked' : ''}> Exigir login para estudar</label>
      <label class="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="cobranca_ativa" ${(TEXTOS.acesso || {}).cobranca_ativa ? 'checked' : ''}> Cobrar pelos planos (exige login; depois do teste grátis, só estuda quem assina)</label>
      <label class="text-xs font-bold block">Dias de teste grátis<input name="teste_dias" type="number" min="0" max="60" required value="${(TEXTOS.acesso || {}).teste_dias ?? 2}" class="${CAMPO} mt-1 !w-28 block"></label>
      <label class="text-xs font-bold block">Dias grátis com cartão cadastrado (0 = desligado)<input name="teste_cartao_dias" type="number" min="0" max="60" required value="${(TEXTOS.acesso || {}).teste_cartao_dias ?? 30}" class="${CAMPO} mt-1 !w-28 block"></label>`, 'acesso')}
    ${sec('Planos e preços', 'Valores da aba Planos da página. O anual precisa custar menos que 12 meses do mensal.', (() => { const pl = TEXTOS.planos || { mensal: {}, anual: {}, beneficios: [] }; return `<div class="grid sm:grid-cols-3 gap-3">
      <label class="text-xs font-bold block">Mensal (R$)<input name="preco_mensal" type="number" step="0.01" min="1" max="9999" required value="${pl.mensal.preco ?? ''}" class="${CAMPO} mt-1"></label>
      <label class="text-xs font-bold block">Anual (R$)<input name="preco_anual" type="number" step="0.01" min="1" max="9999" required value="${pl.anual.preco ?? ''}" class="${CAMPO} mt-1"></label>
      <label class="text-xs font-bold block">Parcelas do anual<select name="parcelas" class="${CAMPO} mt-1">${Array.from({ length: 12 }, (_, i) => i + 1).map(n => `<option ${n === (pl.anual.parcelas || 12) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div><label class="text-xs font-bold block">O que está incluído <span class="font-normal text-slate-500">(um item por linha, até 12)</span><textarea name="beneficios" rows="7" class="${CAMPO} mt-1 font-normal">${esc((pl.beneficios || []).join('\n'))}</textarea></label>`; })(), 'planos')}
    ${sec('Guias da barra lateral', 'Os passos que aparecem ao lado de cada módulo. Um passo por linha (até 8).', Object.entries(guias).map(([id, l]) => `<label class="text-xs font-bold block">${esc(nomeGuia(id))}<textarea name="guia_${id}" rows="${Math.min(l.length + 1, 6)}" class="${CAMPO} mt-1 font-normal">${esc(l.join('\n'))}</textarea></label>`).join(''), 'guias')}
    ${sec('Rodapé', 'Texto no fim de todas as páginas.', `<input name="rodape" value="${esc(TEXTOS.rodape || '')}" maxlength="200" class="${CAMPO}">`, 'rodape')}
    ${sec('Critérios de autoavaliação da redação', 'Um critério por linha (até 12). Mudar a ordem ou a quantidade pode desmarcar a autoavaliação que o aluno já fez.', `<textarea name="criterios" rows="7" class="${CAMPO}">${esc((TEXTOS.criterios_redacao || []).join('\n'))}</textarea>`, 'criterios_redacao')}
    ${sec('Marcador de pegadinhas', 'Uma palavra ou expressão por linha. Use [oa] para o/a e ? para uma letra opcional. Exemplo: privativ[oa]s? vale para privativo, privativa, privativos e privativas.', `<div class="grid sm:grid-cols-2 gap-3"><label class="text-xs font-bold block"><span class="marca-alerta">Palavras absolutas (vermelho)</span><textarea name="alerta" rows="10" class="${CAMPO} mt-2 font-mono text-xs font-normal">${esc(pg.alerta.join('\n'))}</textarea></label><label class="text-xs font-bold block"><span class="marca-excecao">Exceções (amarelo)</span><textarea name="excecao" rows="10" class="${CAMPO} mt-2 font-mono text-xs font-normal">${esc(pg.excecao.join('\n'))}</textarea></label></div>`, 'pegadinhas')}
  </div>`);
}
async function salvarTexto(ev, chave) {
  ev.preventDefault();
  const f = ev.target; let valor;
  if (chave === 'modulos') { valor = {}; Object.keys(TEXTOS.modulos).forEach(id => { valor[id] = { nome: f['nome_' + id].value, desc: f['desc_' + id].value }; }); }
  else if (chave === 'guias') { valor = {}; Object.keys(TEXTOS.guias).forEach(id => { valor[id] = f['guia_' + id].value.split('\n'); }); }
  else if (chave === 'rodape') valor = f.rodape.value;
  else if (chave === 'acesso') valor = { login_obrigatorio: f.login_obrigatorio.checked || f.cobranca_ativa.checked, cobranca_ativa: f.cobranca_ativa.checked, teste_dias: Number(f.teste_dias.value), teste_cartao_dias: Number(f.teste_cartao_dias.value) };
  else if (chave === 'planos') valor = { mensal: { preco: Number(f.preco_mensal.value) }, anual: { preco: Number(f.preco_anual.value), parcelas: Number(f.parcelas.value) }, beneficios: f.beneficios.value.split('\n') };
  else if (chave === 'criterios_redacao') valor = f.criterios.value.split('\n');
  else valor = { alerta: f.alerta.value.split('\n'), excecao: f.excecao.value.split('\n') };
  try { await api('/admin/conteudo/' + chave, { method: 'PUT', body: JSON.stringify({ valor }) }); aviso('Texto salvo. Já vale para os alunos.'); }
  catch (e) { aviso(e.message, true); }
}

// ---------- CONCURSOS (datas, cargos, cidades; tirados do edital oficial) ----------
let CONCURSOS_ADM = [], concEdit = null;
const SITUACAO_ROT = { aberto: ['Inscrições abertas', 'bg-emerald-100 text-emerald-800'], em_breve: ['Inscrições em breve', 'bg-sky-100 text-sky-800'], previsto: ['Previsto', 'bg-blue-100 text-blue-800'], encerrado: ['Inscrições encerradas', 'bg-amber-100 text-amber-800'], realizado: ['Prova realizada', 'bg-slate-200 text-slate-700'] };
function dataBR(d) { return d ? d.slice(0, 10).split('-').reverse().join('/') : '—'; }
async function abaConcursos() {
  if (!AREAS_TELA.length) AREAS_TELA = await fetch(API + '/areas').then(r => r.json());
  CONCURSOS_ADM = (await api('/admin/concursos')).concursos;
  let robo = null; try { robo = await api('/admin/robo-concursos'); } catch (e) {}
  AVISOS_ADM = await api('/admin/avisos-concurso').catch(() => null);
  RETIF_ADM = await api('/admin/retificacoes').catch(() => ({ conferir: [], recentes: [], na_fila: 0 }));
  if (concEdit) return formConcurso();
  const rasc = CONCURSOS_ADM.filter(c => !c.publicado), pub = CONCURSOS_ADM.filter(c => c.publicado);
  const linha = c => { const [rot, cor] = SITUACAO_ROT[c.situacao] || ['—', '']; return `<div class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
    <div class="min-w-0 flex-1"><p class="text-sm font-bold">${esc(c.orgao)} <span class="font-normal text-slate-500">· ${esc(c.banca || 'banca?')} · ${esc(c.uf || '')}</span></p>
    <p class="text-[11px] text-slate-500">Inscrições ${dataBR(c.inscricoes_inicio)} a ${dataBR(c.inscricoes_fim)} · Prova ${dataBR(c.prova_data)} · ${c.cargos.length} cargo(s) · ${c.origem === 'ia' ? 'lido pela IA' : c.origem === 'robo' ? (c.publicado ? 'publicado pelo robô, sem conferência' : 'achado pelo robô') : c.origem === 'conferido' ? 'conferido pela equipe' : 'manual'}</p></div>
    <span class="hidden sm:inline px-2 py-0.5 rounded-full text-[10px] font-bold ${cor}">${rot}</span>
    <button onclick="editarConcurso(${c.id})" class="${BOTAO2}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i>Abrir</button></div>`; };
  conteudo(`<div class="space-y-4">
    <div class="${CARTAO} space-y-3"><p class="text-sm font-bold">Cadastrar concurso</p>
      <p class="text-xs text-slate-500">Cole o link do edital oficial (PDF ou página) ou escolha o PDF. A IA lê e preenche os campos; você confere e publica. Nada aparece para os alunos antes de você publicar.</p>
      <div class="flex flex-col sm:flex-row gap-2"><input id="ed-url" class="${CAMPO}" placeholder="https://... link do edital oficial">
        <label class="${BOTAO2} cursor-pointer shrink-0"><i data-lucide="file-up" class="w-4 h-4"></i><span id="ed-arq">Escolher PDF</span><input id="ed-pdf" type="file" accept="application/pdf" class="hidden" onchange="document.getElementById('ed-arq').textContent = this.files[0] ? this.files[0].name.slice(0, 24) : 'Escolher PDF'"></label></div>
      <div class="flex flex-wrap gap-2"><button id="ed-ler" onclick="lerEdital()" class="${BOTAO}"><i data-lucide="sparkles" class="w-4 h-4"></i>Ler edital com IA</button>
        <button onclick="novoConcurso()" class="${BOTAO2}"><i data-lucide="plus" class="w-4 h-4"></i>Preencher à mão</button></div></div>
    ${cartaoRetificacoes()}
    ${robo ? cartaoRobo(robo) : ''}
    ${cartaoAvisosConc()}
    <div class="${CARTAO} space-y-2"><p class="text-sm font-bold">A conferir (${rasc.length})</p>${rasc.map(linha).join('') || '<p class="text-xs text-slate-500">Nenhum.</p>'}</div>
    <div class="${CARTAO} space-y-2"><p class="text-sm font-bold">Publicados (${pub.length})</p>${pub.map(linha).join('') || '<p class="text-xs text-slate-500">Nenhum ainda.</p>'}</div>
  </div>`);
}
function novoConcurso(dados) {
  concEdit = { id: null, orgao: '', banca: '', uf: '', areas: [], previsto: false, inscricoes_inicio: null, inscricoes_fim: null, isencao_fim: null, prova_data: null, taxa: '', cidades: '', cargos: [], edital_url: '', resumo: '', publicado: false, origem: 'manual', ...(dados || {}) };
  formConcurso();
}
function editarConcurso(id) { concEdit = JSON.parse(JSON.stringify(CONCURSOS_ADM.find(c => c.id === id))); formConcurso(); }
async function lerEdital() {
  const url = document.getElementById('ed-url').value.trim(), arq = document.getElementById('ed-pdf').files[0];
  if (!url && !arq) { aviso('Cole o link do edital ou escolha o PDF.', true); return; }
  const b = document.getElementById('ed-ler'); b.disabled = true; b.innerHTML = '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Lendo o edital... (pode levar 1 a 2 minutos)'; icones();
  try {
    const corpo = { url };
    if (arq) corpo.pdf_base64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = erro; r.readAsDataURL(arq); });
    const d = await api('/admin/concursos/ler-edital', { method: 'POST', body: JSON.stringify(corpo) });
    novoConcurso(d); aviso('Edital lido. Confira cada campo antes de publicar.');
  } catch (e) { aviso(e.message, true); b.disabled = false; b.innerHTML = '<i data-lucide="sparkles" class="w-4 h-4"></i>Ler edital com IA'; icones(); }
}
function formConcurso() {
  const c = concEdit, campo = (n, rot, v, tipo = 'text', dica = '') => `<label class="text-xs font-bold text-slate-500">${rot}<input name="${n}" type="${tipo}" value="${attr(v || '')}" class="${CAMPO} mt-1" ${dica ? `placeholder="${attr(dica)}"` : ''}></label>`;
  const cargo = (g, i) => `<div class="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 items-end">
    <input data-cargo="${i}" data-k="nome" value="${attr(g.nome)}" placeholder="Cargo e área" class="${CAMPO} col-span-2 sm:col-span-1"><input data-cargo="${i}" data-k="escolaridade" value="${attr(g.escolaridade)}" placeholder="Escolaridade" class="${CAMPO}">
    <input data-cargo="${i}" data-k="vagas" value="${attr(g.vagas)}" placeholder="Vagas" class="${CAMPO}"><input data-cargo="${i}" data-k="salario" value="${attr(g.salario)}" placeholder="Salário" class="${CAMPO}">
    <button type="button" onclick="lerFormConcurso(); concEdit.cargos.splice(${i}, 1); formConcurso()" class="${BOTAO_PERIGO}" aria-label="Tirar cargo"><i data-lucide="x" class="w-4 h-4"></i></button></div>`;
  conteudo(`<form id="fc" onsubmit="event.preventDefault()" class="${CARTAO} space-y-4">
    <div class="flex items-center justify-between gap-2"><p class="text-sm font-bold">${c.id ? 'Editar concurso' : 'Novo concurso'}${c.origem === 'ia' ? ' <span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px]">lido pela IA: confira tudo</span>' : ''}</p>
      <button type="button" onclick="concEdit = null; abaConcursos().then(icones)" class="${BOTAO2}"><i data-lucide="arrow-left" class="w-4 h-4"></i>Voltar</button></div>
    <div class="grid sm:grid-cols-3 gap-3">${campo('orgao', 'Órgão *', c.orgao, 'text', 'TRT da 2ª Região (SP)')}${campo('banca', 'Banca', c.banca, 'text', 'FCC')}${campo('uf', 'Estado', c.uf, 'text', 'SP ou Nacional')}</div>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">${campo('inscricoes_inicio', 'Inscrições de', c.inscricoes_inicio, 'date')}${campo('inscricoes_fim', 'Inscrições até', c.inscricoes_fim, 'date')}${campo('isencao_fim', 'Isenção até', c.isencao_fim, 'date')}${campo('prova_data', 'Data da prova', c.prova_data, 'date')}</div>
    <div class="grid sm:grid-cols-2 gap-3">${campo('taxa', 'Taxa', c.taxa, 'text', 'R$ 75,00 a R$ 90,00')}${campo('edital_url', 'Link do edital oficial', c.edital_url, 'url', 'https://...')}</div>
    <label class="block text-xs font-bold text-slate-500">Cidades de prova<textarea name="cidades" rows="2" class="${CAMPO} mt-1">${esc(c.cidades || '')}</textarea></label>
    <label class="block text-xs font-bold text-slate-500">Resumo para o aluno<textarea name="resumo" rows="2" class="${CAMPO} mt-1">${esc(c.resumo || '')}</textarea></label>
    <div><p class="text-xs font-bold text-slate-500 mb-1">Áreas de estudo (onde o concurso aparece primeiro)</p><div class="flex flex-wrap gap-2">${AREAS_TELA.map(a => `<label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"><input type="checkbox" name="area" value="${a.id}" ${c.areas.includes(a.id) ? 'checked' : ''}>${esc(a.nome)}</label>`).join('')}</div></div>
    <div class="space-y-2"><p class="text-xs font-bold text-slate-500">Cargos</p>${c.cargos.map(cargo).join('')}
      <button type="button" onclick="lerFormConcurso(); concEdit.cargos.push({ nome: '', escolaridade: '', vagas: '', salario: '' }); formConcurso()" class="${BOTAO2}"><i data-lucide="plus" class="w-4 h-4"></i>Adicionar cargo</button></div>
    <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="previsto" ${c.previsto ? 'checked' : ''}> Concurso previsto (edital ainda não saiu)</label>
    <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
      <button type="button" onclick="salvarConcurso(true)" class="${BOTAO}"><i data-lucide="check" class="w-4 h-4"></i>${c.publicado ? 'Salvar' : 'Conferi: publicar'}</button>
      <button type="button" onclick="salvarConcurso(false)" class="${BOTAO2}"><i data-lucide="save" class="w-4 h-4"></i>${c.publicado ? 'Tirar do site e guardar' : 'Guardar para conferir depois'}</button>
      ${c.id ? `<button type="button" onclick="apagarConcurso()" class="${BOTAO_PERIGO} ml-auto"><i data-lucide="trash-2" class="w-4 h-4"></i>Apagar</button>` : ''}</div>
  </form>`);
}
function lerFormConcurso() {
  const f = document.getElementById('fc'); if (!f) return;
  ['orgao', 'banca', 'uf', 'inscricoes_inicio', 'inscricoes_fim', 'isencao_fim', 'prova_data', 'taxa', 'edital_url', 'cidades', 'resumo'].forEach(k => { concEdit[k] = f[k].value.trim() || (k.includes('_') && k !== 'edital_url' ? null : ''); });
  concEdit.previsto = f.previsto.checked;
  concEdit.areas = [...f.querySelectorAll('input[name=area]:checked')].map(x => x.value);
  f.querySelectorAll('[data-cargo]').forEach(x => { concEdit.cargos[+x.dataset.cargo][x.dataset.k] = x.value.trim(); });
}
async function salvarConcurso(publicar) {
  lerFormConcurso();
  if (!concEdit.orgao) { aviso('Informe o órgão.', true); return; }
  const corpo = { ...concEdit, publicado: publicar, origem: 'conferido' }; delete corpo.id; delete corpo.situacao; delete corpo.criado_em; delete corpo.atualizado_em;
  try {
    await api('/admin/concursos' + (concEdit.id ? '/' + concEdit.id : ''), { method: concEdit.id ? 'PUT' : 'POST', body: JSON.stringify(corpo) });
    aviso(publicar ? 'Publicado. Já aparece para os alunos.' : 'Guardado em "A conferir".'); concEdit = null; await abaConcursos(); icones();
  } catch (e) { aviso(e.message, true); }
}
async function apagarConcurso() {
  if (!confirm('Apagar este concurso? Não dá para desfazer.')) return;
  try { await api('/admin/concursos/' + concEdit.id, { method: 'DELETE' }); concEdit = null; aviso('Apagado.'); await abaConcursos(); icones(); } catch (e) { aviso(e.message, true); }
}

// ---------- ROBÔ DE CONCURSOS (lê as páginas oficiais das bancas todo dia) ----------
const ESTADOS_ROBO = { lido: 'lidos', novo: 'na fila', depois: 'residência ou temporário (fim da fila)', antigo: 'antigos (ignorados)', sem_edital: 'sem edital ainda', erro: 'com erro', ja_cadastrado: 'já cadastrados' };
function cartaoRobo(r) {
  const u = r.ultima, c = r.config;
  const porFonte = {}; r.contagem.forEach(x => { (porFonte[x.fonte] = porFonte[x.fonte] || []).push(`${x.n} ${ESTADOS_ROBO[x.estado] || x.estado}`); });
  const fontes = u ? Object.entries(u.fontes || {}).map(([f, v]) => `<li><b>${esc(f)}</b>: ${v.erro ? `<span class="text-rose-600">não foi lida (${esc(v.erro)})</span>` : `${v.lidos} na página, ${v.novos} novos`}</li>`).join('') : '';
  return `<div class="${CARTAO} space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2"><p class="text-sm font-bold inline-flex items-center gap-1.5"><i data-lucide="bot" class="w-4 h-4"></i>Robô de concursos</p>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${c.ativo ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}">${c.ativo ? 'Ligado' : 'Desligado'}</span></div>
    <p class="text-xs text-slate-500">Todo dia, a partir das ${c.hora}h, lê as páginas oficiais da FCC, FGV, Cebraspe, Cesgranrio, Quadrix, IBFC, Instituto AOCP, Fundatec e Consulplan. Edital novo é lido pela IA (os trabalhistas primeiro; se a IA avisar limite de uso, o robô para na hora para não atrapalhar as outras ferramentas): se passa na checagem automática (órgão, banca, cargos e datas que fazem sentido), já vai para o site; se não, fica em "A conferir". Também procura mudanças nos editais já publicados, que passam na frente. Lê no máximo ${c.limite} documentos por dia, somando tudo; o resto fica para o dia seguinte. Você recebe um e-mail quando há novidade.</p>
    ${!r.pode_rodar ? '<p class="text-xs text-rose-600">Falta a chave da IA (ROUTER9_API_KEY) neste servidor: o robô não roda aqui.</p>' : ''}
    ${u ? `<div class="text-xs"><p class="font-bold">Última rodada: ${data(u.inicio)} · ${u.novos.length} novo(s), ${u.antigos} antigo(s) ignorado(s)${u.pendentes ? `, ${u.pendentes} na fila` : ''}</p><ul class="list-disc pl-5 mt-1 text-slate-600 dark:text-slate-400">${fontes}</ul></div>` : '<p class="text-xs text-slate-500">Ainda não rodou.</p>'}
    ${Object.keys(porFonte).length ? `<p class="text-[11px] text-slate-500">${Object.entries(porFonte).map(([f, l]) => `<b>${esc(f)}</b>: ${l.join(', ')}`).join(' · ')}</p>` : ''}
    ${r.erros.length ? `<details class="text-xs"><summary class="cursor-pointer text-rose-600 font-bold">${r.erros.length} edital(is) com erro de leitura</summary><ul class="list-disc pl-5 mt-1">${r.erros.map(e => `<li>${esc(e.fonte)} · ${esc(e.titulo)}: ${esc(e.erro || '')}${e.pagina ? ` <a href="${attr(e.pagina)}" target="_blank" class="underline">abrir</a>` : ''}</li>`).join('')}</ul></details>` : ''}
    <div class="flex flex-wrap items-end gap-2">
      <button onclick="rodarRobo()" class="${BOTAO}" ${r.rodando || !r.pode_rodar ? 'disabled' : ''}><i data-lucide="${r.rodando ? 'loader' : 'play'}" class="w-4 h-4 ${r.rodando ? 'animate-spin' : ''}"></i>${r.rodando ? 'Rodando...' : 'Rodar agora'}</button>
      <button onclick="salvarRobo({ ...${attr(JSON.stringify(c))}, ativo: ${!c.ativo} })" class="${BOTAO2}">${c.ativo ? 'Desligar' : 'Ligar'}</button>
      <label class="text-xs font-bold text-slate-500">Leituras por dia<input type="number" min="1" max="30" value="${c.limite}" onchange="salvarRobo({ ...${attr(JSON.stringify(c))}, limite: +this.value })" class="${CAMPO} mt-1 !w-24"></label>
    </div></div>`;
}
// ---------- AVISOS POR E-MAIL para quem acompanha um concurso ----------
let AVISOS_ADM = null;
function cartaoAvisosConc() {
  const c = AVISOS_ADM; if (!c) return '';
  const num = (r, v) => `<div><span class="text-slate-500 block">${r}</span><strong class="text-lg">${v}</strong></div>`;
  return `<div class="${CARTAO} space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2"><p class="text-sm font-bold inline-flex items-center gap-1.5"><i data-lucide="bell" class="w-4 h-4"></i>Avisos por e-mail (Acompanhar concurso)</p>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${c.ativo ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}">${c.ativo ? 'Ligado' : 'Desligado'}</span></div>
    <p class="text-xs text-slate-500">No máximo um e-mail por aluno por dia: inscrição abrindo ou acabando, prova chegando, edital que mudou e concurso suspenso ou cancelado. Cada aviso sai uma vez só. Se passar do teto do dia, o envio para e você recebe um e-mail.</p>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">${num('Alunos acompanhando', c.alunos)}${num('Enviados hoje', c.enviados)}${num('Ainda receberiam hoje', c.faltam)}${num('Falhas hoje', c.falhas)}</div>
    ${c.parou_no_teto ? '<p class="text-xs font-bold text-rose-600">O envio parou no teto de hoje. Confira os números antes de aumentar.</p>' : ''}
    ${c.incertos ? `<p class="text-xs text-amber-700 dark:text-amber-300">${c.incertos} e-mail(s) sem confirmação do Brevo. Não foram repetidos, para ninguém receber em dobro.</p>` : ''}
    ${c.pode_enviar ? '' : '<p class="text-xs text-amber-700 dark:text-amber-300">Este servidor não envia e-mails (falta a chave do Brevo ou o endereço do site).</p>'}
    <div class="flex flex-wrap items-end gap-2">
      <button onclick="salvarAvisosConc({ ativo: ${!c.ativo} })" class="${c.ativo ? BOTAO2 : BOTAO}"><i data-lucide="${c.ativo ? 'bell-off' : 'bell-ring'}" class="w-4 h-4"></i>${c.ativo ? 'Desligar' : 'Ligar'}</button>
      <button onclick="testarAvisosConc(this)" class="${BOTAO2}" ${c.pode_enviar ? '' : 'disabled'}><i data-lucide="send" class="w-4 h-4"></i>Enviar os exemplos para mim</button>
      <label class="text-xs font-bold text-slate-500">Hora<input type="number" min="6" max="20" value="${c.hora}" onchange="salvarAvisosConc({ hora: +this.value })" class="${CAMPO} mt-1 !w-20"></label>
      <label class="text-xs font-bold text-slate-500">Teto por dia<input type="number" min="1" max="1000" value="${c.teto}" onchange="salvarAvisosConc({ teto: +this.value })" class="${CAMPO} mt-1 !w-24"></label>
    </div></div>`;
}
async function salvarAvisosConc(muda) {
  const c = AVISOS_ADM;
  if (muda.ativo && !confirm(`Ligar os avisos? A partir das ${c.hora}h, quem acompanha um concurso recebe e-mail. Hoje receberiam: ${c.faltam} aluno(s).`)) return;
  try { await api('/admin/avisos-concurso', { method: 'PUT', body: JSON.stringify({ ativo: c.ativo, hora: c.hora, teto: c.teto, ...muda }) }); aviso('Avisos atualizados.'); } catch (e) { aviso(e.message, true); }
  await abaConcursos(); icones();
}
async function testarAvisosConc(botao) {
  botao.disabled = true;
  try { const r = await api('/admin/avisos-concurso/teste', { method: 'POST' }); aviso(`${r.quantos} exemplos enviados para ${r.para}.`); } catch (e) { aviso(e.message, true); }
  botao.disabled = false;
}

// ---------- RETIFICAÇÕES (mudanças nos editais dos concursos publicados) ----------
let RETIF_ADM = { conferir: [], recentes: [], na_fila: 0 };
const DATAS_RETIF = [['inscricoes_inicio', 'Início das inscrições'], ['inscricoes_fim', 'Fim das inscrições'], ['isencao_fim', 'Isenção até'], ['prova_data', 'Prova objetiva']];
const TIPOS_RETIF = [['mudanca', 'Mudança no edital'], ['suspensao', 'Concurso suspenso'], ['cancelamento', 'Concurso cancelado'], ['retomada', 'Concurso retomado']];
function textoMudancas(l) { return (l || []).map(m => `${esc(m.rotulo)}: ${/^\d{4}-/.test(m.de || '') ? dataBR(m.de) + ' → ' : ''}${/^\d{4}-\d{2}-\d{2}$/.test(m.para || '') ? dataBR(m.para) : esc(m.para || 'sem data')}`).join(' · '); }
function cartaoRetificacoes() {
  const { conferir, recentes, na_fila } = RETIF_ADM;
  if (!conferir.length && !recentes.length && !na_fila) return '';
  const doc = r => r.url ? `<a href="${attr(r.url)}" target="_blank" rel="noopener" class="${BOTAO2}"><i data-lucide="external-link" class="w-3.5 h-3.5"></i>Abrir documento</a>` : '';
  const ficha = r => {
    const nova = Object.fromEntries((r.mudancas || []).filter(m => DATAS_RETIF.some(d => d[0] === m.campo)).map(m => [m.campo, m.para]));
    return `<form id="retif-${r.id}" onsubmit="event.preventDefault(); publicarRetif(${r.id})" class="p-3 rounded-xl border border-amber-300 dark:border-amber-800 space-y-3">
      <div><p class="text-sm font-bold">${esc(r.orgao)}</p><p class="text-xs text-slate-500">${esc(r.titulo || 'Retificação')}</p>
      <p class="text-xs text-amber-700 dark:text-amber-300 mt-1">Por que parou aqui: ${esc(r.motivo || 'a IA não teve certeza')}. O site continua com as datas antigas.</p></div>
      <div class="grid sm:grid-cols-4 gap-2">${DATAS_RETIF.map(([k, t]) => `<label class="text-xs font-bold text-slate-500">${t}<input type="date" name="${k}" value="${attr((nova[k] || r[k] || '').slice(0, 10))}" class="${CAMPO} mt-1 ${nova[k] ? '!border-amber-500' : ''}"><span class="block font-normal mt-0.5">no site: ${dataBR(r[k])}</span></label>`).join('')}</div>
      <div class="grid sm:grid-cols-4 gap-2"><label class="text-xs font-bold text-slate-500">O que aconteceu<select name="tipo" class="${CAMPO} mt-1">${TIPOS_RETIF.map(([v, t]) => `<option value="${v}" ${v === r.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="text-xs font-bold text-slate-500 sm:col-span-3">Frase para o aluno<input name="resumo" maxlength="300" value="${attr(r.resumo || '')}" class="${CAMPO} mt-1"></label></div>
      <div class="flex flex-wrap gap-2">${doc(r)}<button class="${BOTAO}"><i data-lucide="check" class="w-4 h-4"></i>Publicar mudança</button><button type="button" onclick="ignorarRetif(${r.id})" class="${BOTAO2}">Ignorar</button></div></form>`;
  };
  return `<div class="${CARTAO} space-y-3"><p class="text-sm font-bold">Mudanças nos editais${conferir.length ? ` (${conferir.length} para conferir)` : ''}</p>
    ${conferir.map(ficha).join('') || '<p class="text-xs text-slate-500">Nada para conferir.</p>'}
    ${na_fila ? `<p class="text-xs text-slate-500">${na_fila} documento(s) na fila para o robô ler.</p>` : ''}
    ${recentes.length ? `<details class="text-xs"><summary class="cursor-pointer font-bold">Últimas mudanças no site (${recentes.length})</summary><ul class="list-disc pl-5 mt-1 space-y-1">${recentes.map(r => `<li><b>${esc(r.orgao)}</b>: ${textoMudancas(r.mudancas) || esc(r.resumo || r.titulo || '')}${r.url ? ` <a href="${attr(r.url)}" target="_blank" rel="noopener" class="underline">documento</a>` : ''}</li>`).join('')}</ul></details>` : ''}</div>`;
}
async function publicarRetif(id) {
  const f = document.getElementById('retif-' + id);
  const corpo = { tipo: f.tipo.value, resumo: f.resumo.value, ...Object.fromEntries(DATAS_RETIF.map(([k]) => [k, f[k].value || null])) };
  if (corpo.tipo === 'cancelamento' && !confirm('Mostrar este concurso como cancelado para os alunos?')) return;
  try { await api(`/admin/retificacoes/${id}/publicar`, { method: 'POST', body: JSON.stringify(corpo) }); aviso('Mudança publicada.'); await abaConcursos(); icones(); } catch (e) { aviso(e.message, true); }
}
async function ignorarRetif(id) {
  if (!confirm('Ignorar este documento? O aviso some para os alunos e nada muda no concurso.')) return;
  try { await api(`/admin/retificacoes/${id}/ignorar`, { method: 'POST' }); aviso('Documento ignorado.'); await abaConcursos(); icones(); } catch (e) { aviso(e.message, true); }
}
async function rodarRobo() {
  try { const r = await api('/admin/robo-concursos/rodar', { method: 'POST' }); aviso(r.mensagem, !r.ok); await abaConcursos(); icones(); } catch (e) { aviso(e.message, true); }
}
async function salvarRobo(c) {
  try { await api('/admin/robo-concursos', { method: 'PUT', body: JSON.stringify(c) }); aviso('Robô atualizado.'); await abaConcursos(); icones(); } catch (e) { aviso(e.message, true); }
}
