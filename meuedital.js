// =====================================================================
// MEU EDITAL — o aluno envia o edital do concurso dele, diz o cargo e estuda pelos tópicos exatos da prova.
// Fica na página "Edital Verticalizado"; a lista por área (renderEdital, em app.js) continua como opção.
// Os dados vêm de /api/meu-edital e ficam na conta do aluno. Carregue depois de app.js, filtros.js e concursos.js.
// =====================================================================
const med = { dono: null, dados: null, carregando: false, erro: false, form: false, vista: 'meu', origem: 'pdf', concurso: '', url: '', cargo: '', pdf: null, pdfNome: '', aviso: '', enviando: false, fechadas: {}, relogio: null };
const CAMPO_MED = 'mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white';

async function pedirMeuEdital(caminho, metodo, corpo) {
  const r = await fetch(API + '/meu-edital' + caminho, { method: metodo || 'GET', headers: cabecalhos(!!corpo), body: corpo ? JSON.stringify(corpo) : undefined });
  if (r.status === 402 && !semAcesso()) definirAcesso({ liberado: false, motivo: 'encerrado', teste_ate: null });
  if (!r.ok) {
    let msg = 'Não foi possível concluir. Tente de novo.';
    try { const d = (await r.json()).detail; if (typeof d === 'string') msg = d; } catch (e) {}
    throw new Error(msg);
  }
  return r.json();
}
function redesenharMeuEdital() { if (estado.modulo === 'edital') { paginaEdital(); icones(); } }
async function carregarMeuEdital() {
  med.carregando = true; med.erro = false; med.dono = tokenAtual;
  const dono = tokenAtual;
  try { const d = await pedirMeuEdital(''); if (dono === tokenAtual) med.dados = d; } catch (e) { if (dono === tokenAtual) med.erro = true; }
  med.carregando = false;
  // Quando a leitura que ele acabou de pedir termina, mostra a lista pronta.
  if (med.aoTerminar && med.dados && !med.dados.editais.some(e => e.estado === 'lendo')) { med.aoTerminar = false; med.vista = 'meu'; }
  vigiarLeitura(); if (!med.form) redesenharMeuEdital();
}
// Enquanto a IA lê o edital, pergunta a cada 5 segundos se terminou (só com a página do edital aberta).
function vigiarLeitura() {
  clearTimeout(med.relogio);
  if (med.dados && med.dados.editais.some(e => e.estado === 'lendo')) med.relogio = setTimeout(() => { if (estado.modulo === 'edital') carregarMeuEdital(); }, 5000);
}

function paginaEdital() {
  if (typeof tokenAtual === 'undefined' || !tokenAtual) { renderEdital(); return; }
  if (med.dono !== tokenAtual) Object.assign(med, { dados: null, erro: false, form: false, vista: 'meu', aviso: '' });
  if (!med.dados && !med.carregando && !med.erro) carregarMeuEdital();
  else if (med.dados) vigiarLeitura();
  const pn = document.getElementById('painel');
  if (med.form) { pn.innerHTML = formMeuEdital(); return; }
  if (med.vista === 'meu' && med.dados && med.dados.ativo) { pn.innerHTML = telaMeuEdital(); return; }
  renderEdital();
  const topo = pn.querySelector('.border-b');
  if (topo && med.dados) topo.insertAdjacentHTML('afterend', avisosMeuEdital() + conviteMeuEdital());
}

function verEdital(vista) { med.vista = vista; abrir('edital'); }
function abrirFormEdital(concurso) {
  Object.assign(med, { form: true, aviso: '', cargo: '', pdf: null, pdfNome: '', url: '', concurso: concurso ? String(concurso) : '', origem: concurso ? 'concurso' : 'pdf' });
  if (!conc.lista && !conc.carregando) carregarConcursos().then(redesenharMeuEdital);
  abrir('edital'); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function fecharFormEdital() { med.form = false; med.pdf = null; abrir('edital'); }

function conviteMeuEdital() {
  const tem = med.dados.ativo;
  return `<div class="rounded-2xl p-4 bg-indigo-600 text-white flex flex-wrap items-center gap-3">
    <span class="w-11 h-11 shrink-0 rounded-xl bg-white/15 flex items-center justify-center"><i data-lucide="file-text" class="w-6 h-6"></i></span>
    <span class="min-w-0 flex-1 basis-52"><strong class="block text-base">Estude pelo seu edital</strong><span class="block text-xs text-indigo-100">Envie o edital do seu concurso e receba a lista de matérias e tópicos do seu cargo.</span></span>
    <button onclick="${tem ? "verEdital('meu')" : 'abrirFormEdital()'}" class="${BOTAO} py-3 text-sm w-full sm:w-auto">${tem ? 'Ver meu edital' : 'Enviar meu edital'}</button></div>`;
}
function avisosMeuEdital() {
  return med.dados.editais.filter(e => e.estado !== 'pronto').map(e => e.estado === 'lendo'
    ? `<div class="rounded-xl p-4 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-sm flex items-center gap-3"><i data-lucide="loader" class="w-5 h-5 shrink-0 animate-spin"></i><span>Lendo o edital para <strong>${esc(e.cargo)}</strong>. Leva de 1 a 3 minutos. Você pode estudar em outra página e voltar depois.</span></div>`
    : `<div class="rounded-xl p-4 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 text-sm space-y-2"><p><strong>${esc(e.cargo)}:</strong> ${esc(e.erro || 'A leitura não deu certo.')}</p>
        <div class="flex gap-2"><button onclick="removerMeuEdital(${e.id}, true)" class="${BOTAO2}">Tentar de novo</button><button onclick="removerMeuEdital(${e.id})" class="${BOTAO2}">Fechar aviso</button></div></div>`).join('');
}

// ---------- Formulário ----------
function cargosDoConcursoMed() { const c = (conc.lista || []).find(x => String(x.id) === med.concurso); return c ? [...new Set((c.cargos || []).map(g => g.nome))] : []; }
function formMeuEdital() {
  const lista = (conc.lista || []).filter(c => c.edital_url), cargos = med.origem === 'concurso' ? cargosDoConcursoMed() : [];
  const aba = (v, ic, t) => `<button onclick="med.origem='${v}'; med.cargo=''; med.aviso=''; redesenharMeuEdital()" class="toque flex-1 basis-28 p-3 rounded-xl border text-xs font-bold flex flex-col items-center gap-1.5 ${med.origem === v ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-yellow-300 dark:bg-slate-800 dark:text-yellow-300' : 'border-slate-300 dark:border-slate-700'}"><i data-lucide="${ic}" class="w-5 h-5"></i>${t}</button>`;
  const lim = med.dados ? med.dados.limite : { ilimitado: true };
  let fonte = '';
  if (med.origem === 'pdf') fonte = `<label class="toque block rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6 text-center cursor-pointer hover:border-indigo-400">
      <i data-lucide="${med.pdf ? 'file-check' : 'upload'}" class="w-7 h-7 mx-auto text-indigo-600 dark:text-yellow-300"></i><span class="block text-sm font-bold mt-2 break-words">${med.pdfNome ? esc(med.pdfNome) : 'Escolher o PDF do edital'}</span>
      <span class="block text-xs text-slate-500 mt-1">${med.pdf ? 'Toque para trocar' : 'Até 15 MB'}</span><input type="file" accept="application/pdf,.pdf" class="sr-only" onchange="escolherPdfEdital(this.files[0])"></label>`;
  if (med.origem === 'link') fonte = `<label class="block text-xs font-bold text-slate-500">Link do PDF do edital<input type="url" value="${attr(med.url)}" oninput="med.url = this.value" placeholder="https://..." class="${CAMPO_MED}"></label>`;
  if (med.origem === 'concurso') fonte = conc.lista ? (lista.length ? `<label class="block text-xs font-bold text-slate-500">Concurso<select onchange="med.concurso = this.value; med.cargo = ''; redesenharMeuEdital()" class="${CAMPO_MED}">
      <option value="">Escolha</option>${lista.map(c => `<option value="${c.id}" ${String(c.id) === med.concurso ? 'selected' : ''}>${esc(c.orgao)}${c.banca ? ' (' + esc(c.banca) + ')' : ''}</option>`).join('')}</select></label>`
    : '<p class="text-sm text-slate-600 dark:text-slate-400">Ainda não há concurso com edital publicado aqui. Envie o PDF ou o link.</p>') : '<p class="text-sm text-slate-500">Carregando os concursos...</p>';
  const cargo = cargos.length ? `<label class="block text-xs font-bold text-slate-500">Para qual cargo você vai estudar?<select onchange="med.cargo = this.value" class="${CAMPO_MED}"><option value="">Escolha</option>${cargos.map(c => `<option ${c === med.cargo ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`
    : `<label class="block text-xs font-bold text-slate-500">Para qual cargo você vai estudar?<input maxlength="160" value="${attr(med.cargo)}" oninput="med.cargo = this.value" placeholder="Técnico Judiciário, Área Administrativa" class="${CAMPO_MED}"><span class="block mt-1 font-normal">Escreva como está no edital, com a área ou especialidade.</span></label>`;
  return `<div class="${CARTAO} space-y-5">${cabecalhoModulo('Organização', 'Estude pelo seu edital', 'O site lê o conteúdo programático e monta a lista de tópicos do seu cargo.')}
    <button onclick="fecharFormEdital()" class="${BOTAO2}"><i data-lucide="arrow-left" class="w-4 h-4"></i> Voltar</button>
    <div class="flex flex-wrap gap-2">${aba('pdf', 'upload', 'Enviar PDF')}${aba('link', 'link', 'Colar link')}${aba('concurso', 'megaphone', 'Concursos Abertos')}</div>
    ${fonte}${cargo}
    ${med.aviso ? `<p role="alert" class="text-sm font-semibold text-rose-600 dark:text-rose-400">${esc(med.aviso)}</p>` : ''}
    <button onclick="enviarMeuEdital()" class="${BOTAO} w-full py-3.5 text-sm"><i data-lucide="${med.enviando ? 'loader' : 'list-checks'}" class="w-4 h-4 ${med.enviando ? 'animate-spin' : ''}"></i> ${med.enviando ? 'Enviando...' : 'Montar meus tópicos'}</button>
    <p class="text-xs text-slate-500">${lim.ilimitado ? '' : `Você ainda pode enviar ${lim.restam} ${lim.restam === 1 ? 'edital' : 'editais'} este mês. `}O PDF não fica guardado, só a lista de tópicos.</p></div>`;
}
function escolherPdfEdital(arq) {
  if (!arq) return;
  med.aviso = '';
  if (arq.size > 15 * 1024 * 1024) { med.aviso = 'Arquivo grande demais (mais de 15 MB).'; redesenharMeuEdital(); return; }
  const l = new FileReader();
  l.onload = () => { med.pdf = l.result; med.pdfNome = arq.name; redesenharMeuEdital(); };
  l.onerror = () => { med.aviso = 'Não consegui abrir esse arquivo.'; redesenharMeuEdital(); };
  l.readAsDataURL(arq);
}
async function enviarMeuEdital() {
  if (med.enviando) return;
  const corpo = { cargo: med.cargo.trim() };
  med.aviso = '';
  if (med.origem === 'pdf') { if (!med.pdf) med.aviso = 'Escolha o PDF do edital.'; corpo.pdf_base64 = med.pdf || ''; }
  if (med.origem === 'link') { corpo.url = med.url.trim(); if (!/^https?:\/\/\S+$/i.test(corpo.url)) med.aviso = 'Cole o link do edital, começando com https://.'; }
  if (med.origem === 'concurso') { if (!med.concurso) med.aviso = 'Escolha o concurso.'; corpo.concurso_id = +med.concurso || null; }
  if (!med.aviso && corpo.cargo.length < 3) med.aviso = 'Diga para qual cargo você vai estudar.';
  if (med.aviso) { redesenharMeuEdital(); return; }
  med.enviando = true; redesenharMeuEdital();
  try {
    med.dados = await pedirMeuEdital('', 'POST', corpo);
    const lendo = med.dados.editais.some(e => e.estado === 'lendo');
    Object.assign(med, { form: false, pdf: null, pdfNome: '', vista: lendo ? 'area' : 'meu', aoTerminar: lendo });
  } catch (e) { med.aviso = e.message; }
  med.enviando = false; redesenharMeuEdital();
}

// ---------- A lista do edital ----------
function telaMeuEdital() {
  const a = med.dados.ativo, e = med.dados.editais.find(x => x.id === a.id), prontos = med.dados.editais.filter(x => x.estado === 'pronto');
  let feitos = 0, total = 0;
  const blocos = a.materias.map((m, i) => {
    const f = m.topicos.filter((_, j) => a.marcas[i + ':' + j]).length, aberta = !med.fechadas[a.id + ':' + i];
    feitos += f; total += m.topicos.length;
    return `<div class="rounded-xl border border-slate-300 dark:border-slate-800 overflow-hidden">
      <button onclick="med.fechadas['${a.id}:${i}'] = ${aberta}; redesenharMeuEdital()" aria-expanded="${aberta}" class="w-full p-3.5 bg-slate-100 dark:bg-slate-800 flex items-center justify-between gap-3 text-left">
        <strong class="text-sm text-slate-900 dark:text-white">${esc(m.nome)}</strong><span class="text-xs text-slate-500 font-mono font-bold whitespace-nowrap">${f} / ${m.topicos.length} ${aberta ? '▴' : '▾'}</span></button>
      ${aberta ? `<div class="px-4 divide-y divide-slate-100 dark:divide-slate-800">${m.topicos.map((t, j) => `<div class="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label class="flex items-start gap-2.5 cursor-pointer flex-1 basis-56 min-w-0 text-sm"><input type="checkbox" ${a.marcas[i + ':' + j] ? 'checked' : ''} onchange="marcarMeuTopico(${a.id}, '${i}:${j}', this.checked)" class="w-4 h-4 mt-0.5 rounded shrink-0"><span class="min-w-0 break-words text-slate-800 dark:text-slate-200">${esc(t.t)}</span></label>
        ${t.n ? `<button onclick="treinarMeuTopico(${i}, ${j})" class="toque ml-auto px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200 text-xs font-bold whitespace-nowrap">Treinar (${t.n})</button>`
          : '<span class="ml-auto text-[11px] text-slate-500 whitespace-nowrap">Sem questões ainda</span>'}</div>`).join('')}</div>` : ''}</div>`;
  }).join('');
  const pct = total ? Math.round(feitos / total * 100) : 0;
  return `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Meu edital', esc(e.cargo), [e.orgao, e.banca].filter(Boolean).map(esc).join(' · '))}
    ${avisosMeuEdital()}
    ${prontos.length > 1 ? `<label class="block text-xs font-bold text-slate-500">Edital<select onchange="usarMeuEdital(+this.value)" class="${CAMPO_MED}">${prontos.map(x => `<option value="${x.id}" ${x.id === a.id ? 'selected' : ''}>${esc([x.orgao, x.cargo].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>` : ''}
    <div class="flex flex-wrap gap-2"><button onclick="abrirFormEdital()" class="${BOTAO2}"><i data-lucide="plus" class="w-4 h-4"></i> Enviar outro edital</button><button onclick="verEdital('area')" class="${BOTAO2}"><i data-lucide="list-checks" class="w-4 h-4"></i> Lista da minha área</button><button onclick="removerMeuEdital(${a.id})" class="${BOTAO2}"><i data-lucide="trash-2" class="w-4 h-4"></i> Remover</button></div>
    <div class="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
      <div class="flex justify-between text-xs font-bold"><span>Tópicos estudados</span><span class="text-indigo-600 dark:text-indigo-400 font-mono">${feitos} de ${total} • ${pct}%</span></div>
      <div class="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden"><div class="bg-gradient-to-r from-indigo-600 to-yellow-400 h-full rounded-full transition-all" style="width:${pct}%"></div></div></div>
    <div class="space-y-3">${blocos}</div>
    <p class="text-[11px] rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 p-2">Lista montada automaticamente a partir do edital. Pode faltar algum item, principalmente se parte do PDF for imagem ou houver retificação: confira com o edital oficial.</p></div>`;
}
async function marcarMeuTopico(id, topico, feito) {
  const a = med.dados.ativo, muda = v => { if (v) a.marcas[topico] = true; else delete a.marcas[topico]; redesenharMeuEdital(); };
  muda(feito);
  try { await pedirMeuEdital(`/${id}/marcar`, 'POST', { topico, feito }); }
  catch (e) { muda(!feito); alert('Não foi possível salvar. Verifique a conexão e tente de novo.'); }
}
async function usarMeuEdital(id) { try { med.dados = await pedirMeuEdital(`/${id}/usar`, 'POST'); } catch (e) { alert(e.message); } redesenharMeuEdital(); }
async function removerMeuEdital(id, tentarDeNovo) {
  const e = med.dados.editais.find(x => x.id === id);
  if (e && e.estado === 'pronto' && !confirm('Remover este edital da sua conta? A lista e as marcações dele saem da tela.')) return;
  try { med.dados = await pedirMeuEdital('/' + id, 'DELETE'); } catch (x) { alert(x.message); return; }
  if (tentarDeNovo) { abrirFormEdital(); med.cargo = e ? e.cargo : ''; }
  redesenharMeuEdital();
}
// As questões do Caderno são da área escolhida: se a matéria é de outra área, pergunta antes de trocar.
function treinarMeuTopico(i, j) {
  const t = med.dados.ativo.materias[i].topicos[j]; if (!t || !t.s.length) return;
  const mats = [...new Set(t.s.map(s => s[0]))];
  if (!mats.every(m => materiasDaArea().includes(m))) {
    const outra = AREAS.find(a => mats.every(m => a.materias.includes(m))) || AREAS.find(a => a.materias.includes(mats.find(m => !materiasDaArea().includes(m))));
    if (!outra) { alert('Ainda não há uma área com as questões deste tópico.'); return; }
    if (!confirm(`As questões deste tópico ficam na área ${outra.nome}. Trocar para ela agora? Seu progresso fica guardado, e você pode voltar pelo botão Área.`)) return;
    estado.areaId = outra.id; const d = ler(); d.areaId = outra.id; salvar(d);
  }
  aplicarFiltrosCaderno({ ...filtroVazio(), topicos: t.s.map(s => s[1]) }, mats.length === 1 ? mats[0] : 'todas');
}
