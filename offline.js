// =====================================================================
// QUESTÕES BAIXADAS — o aluno escolhe matérias e quantidade, baixa um pacote e resolve sem internet.
// O pacote fica guardado dentro do site, neste aparelho (localStorage), e não vira arquivo.
// A correção é feita aqui; as respostas entram no progresso normal e sobem quando a internet volta (sync.js).
// Carregue depois de app.js e auth.js.
// =====================================================================
const CHAVE_PACOTES = 'concursos-pacotes';
const QTDS_PACOTE = [20, 50, 100, 200];
const off = { tela: 'lista', pacote: null, escolhida: null, materias: null, qtd: 50, tipo: 'novas', baixando: false };

function lerPacotes() {
  try {
    const todos = JSON.parse(localStorage.getItem(CHAVE_PACOTES)) || [];
    return todos.filter(p => !usuario || !usuario.id || !p.dono || p.dono === usuario.id);
  } catch (e) { return []; }
}
function gravarPacotes(lista) {
  try { localStorage.setItem(CHAVE_PACOTES, JSON.stringify(lista)); return true; }
  catch (e) { alert('Não há espaço neste aparelho para mais questões. Apague um pacote antigo e tente de novo.'); return false; }
}
function pacotePorId(id) { return lerPacotes().find(p => p.id === id) || null; }
function feitasNoPacote(p) { const r = respostas(); return p.questoes.filter(q => r[q.id]).length; }

function renderBaixadas() {
  const pn = document.getElementById('painel');
  if (off.tela === 'resolver' && pacotePorId(off.pacote)) pn.innerHTML = telaResolverPacote();
  else if (off.tela === 'escolher') pn.innerHTML = telaEscolherPacote();
  else { off.tela = 'lista'; pn.innerHTML = telaListaPacotes(); }
  icones();
}
function irBaixadas(tela, pacote) {
  off.tela = tela; if (pacote !== undefined) off.pacote = pacote; off.escolhida = null;
  abrir('baixadas'); scrollTo({ top: 0 });
}

// ---------- Lista de pacotes ----------
function telaListaPacotes() {
  const lista = lerPacotes();
  const cartoes = lista.map(p => {
    const feitas = feitasNoPacote(p), pct = Math.round(feitas / p.questoes.length * 100);
    return `<div class="${CARTAO} !p-4 space-y-3">
      <div class="flex items-start gap-3">
        <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${COR.indigo}"><i data-lucide="package" class="w-5 h-5"></i></span>
        <div class="min-w-0 flex-1"><p class="text-sm font-bold text-slate-900 dark:text-white">${esc(p.nome)} · ${p.questoes.length}</p>
          <p class="text-[11px] text-slate-500 dark:text-slate-400">Baixado em ${new Date(p.criado).toLocaleDateString('pt-BR')} · ${esc(p.tipoNome)}</p></div>
        <button onclick="apagarPacote('${p.id}')" aria-label="Apagar pacote" class="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
      <div class="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800"><div class="h-1.5 rounded-full bg-yellow-400" style="width:${pct}%"></div></div>
      <div class="flex items-center justify-between gap-3"><span class="text-[11px] text-slate-500 dark:text-slate-400">${feitas} de ${p.questoes.length} resolvidas (${pct}%)</span>
        <button onclick="irBaixadas('resolver', '${p.id}')" class="${BOTAO} !bg-indigo-600 hover:!bg-indigo-700 !text-white !shadow-none">${feitas ? (feitas === p.questoes.length ? 'Rever' : 'Continuar') : 'Começar'}</button></div>
    </div>`;
  }).join('');
  return `${cabecalhoModulo('Praticar sem internet', 'Questões baixadas', 'Baixe questões neste aparelho e resolva mesmo sem internet. As respostas vão para o seu desempenho quando a conexão voltar.')}
  <div class="space-y-3">
    ${cartoes || `<div class="${CARTAO} !p-5 text-center text-sm text-slate-600 dark:text-slate-400"><i data-lucide="wifi-off" class="w-8 h-8 mx-auto mb-2 text-slate-400"></i>Você ainda não baixou questões. Baixe antes de ficar sem internet: no ônibus, na viagem ou onde o sinal for ruim.</div>`}
    <button onclick="irBaixadas('escolher')" class="w-full rounded-2xl p-4 border border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 flex items-center gap-3 text-left">
      <span class="w-10 h-10 rounded-xl flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-yellow-300"><i data-lucide="download" class="w-5 h-5"></i></span>
      <span><span class="block text-sm font-bold text-indigo-600 dark:text-yellow-300">Baixar questões</span><span class="block text-[11px] text-slate-500">Escolha as matérias e quantas questões</span></span>
    </button>
  </div>`;
}
function apagarPacote(id) {
  if (!confirm('Apagar este pacote do aparelho? Suas respostas continuam no seu desempenho.')) return;
  try { const todos = JSON.parse(localStorage.getItem(CHAVE_PACOTES)) || []; gravarPacotes(todos.filter(p => p.id !== id)); } catch (e) {}
  renderBaixadas();
}

// ---------- Escolher e baixar ----------
const TIPOS_PACOTE = [['novas', 'Só as que ainda não fiz'], ['erradas', 'Só as que errei'], ['misturadas', 'Misturadas']];
function telaEscolherPacote() {
  const mats = materiasDaArea().filter(m => totalDaMateria(m) > 0);
  if (!off.materias) off.materias = new Set();
  const opcao = (sel, conteudo, acao) => `<button onclick="${acao}" class="toque inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border text-left ${sel ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-slate-900 dark:text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}">${conteudo}</button>`;
  const titulo = t => `<p class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">${t}</p>`;
  const n = off.qtd, tamanho = Math.max(10, Math.round(n * 4));
  return `${cabecalhoModulo('Praticar sem internet', 'Baixar questões', 'As questões ficam guardadas dentro do site, neste aparelho.')}
  <div class="space-y-5">
    <div>${titulo('1. Matérias')}
      <div class="flex flex-wrap gap-2">${mats.map(m => opcao(off.materias.has(m), `<i data-lucide="${off.materias.has(m) ? 'check-square' : 'square'}" class="w-4 h-4 ${off.materias.has(m) ? 'text-indigo-600 dark:text-yellow-300' : ''}"></i>${esc(MATERIAS[m].nome)} <span class="text-[10px] opacity-60">${totalDaMateria(m).toLocaleString('pt-BR')}</span>`, `alternarMateriaPacote('${m}')`)).join('')}</div>
      <button onclick="todasMateriasPacote()" class="mt-2 text-xs font-semibold text-indigo-600 dark:text-yellow-300 underline">${off.materias.size === mats.length ? 'Desmarcar todas' : 'Marcar todas'}</button>
    </div>
    <div>${titulo('2. Quantas questões')}
      <div class="grid grid-cols-4 gap-2">${QTDS_PACOTE.map(q => `<button onclick="off.qtd=${q}; renderBaixadas()" class="py-2.5 rounded-xl text-sm font-bold border ${q === n ? 'border-yellow-400 bg-yellow-400 text-indigo-950' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'}">${q}</button>`).join('')}</div>
    </div>
    <div>${titulo('3. Quais')}
      <div class="grid sm:grid-cols-3 gap-2">${TIPOS_PACOTE.map(([id, nome]) => `<button onclick="off.tipo='${id}'; renderBaixadas()" class="flex items-center gap-3 p-3 rounded-xl border text-sm text-left ${off.tipo === id ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-slate-900 dark:text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}"><span class="w-4 h-4 rounded-full border-2 shrink-0 ${off.tipo === id ? 'border-indigo-600 bg-indigo-600 dark:border-yellow-300 dark:bg-yellow-300' : 'border-slate-400'}"></span>${nome}</button>`).join('')}</div>
    </div>
    <p class="rounded-2xl p-3 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex gap-2"><i data-lucide="info" class="w-4 h-4 shrink-0 text-indigo-500"></i>Ocupa cerca de ${tamanho} KB. Dá para baixar até 200 questões por vez e 600 por dia.</p>
    <div class="flex gap-2">
      <button onclick="irBaixadas('lista')" class="${BOTAO2} py-3">Cancelar</button>
      <button id="btn-baixar" onclick="baixarPacote()" ${off.baixando ? 'disabled' : ''} class="${BOTAO} flex-1 py-3 text-sm">${off.baixando ? '<i data-lucide="loader" class="w-4 h-4 animate-spin"></i> Baixando...' : `<i data-lucide="download" class="w-4 h-4"></i> Baixar ${n} questões`}</button>
    </div>
  </div>`;
}
function alternarMateriaPacote(m) { if (!off.materias) off.materias = new Set(); off.materias.has(m) ? off.materias.delete(m) : off.materias.add(m); renderBaixadas(); }
function todasMateriasPacote() {
  const mats = materiasDaArea().filter(m => totalDaMateria(m) > 0);
  off.materias = off.materias.size === mats.length ? new Set() : new Set(mats); renderBaixadas();
}
async function baixarPacote() {
  const materias = [...off.materias];
  if (!materias.length) { alert('Escolha pelo menos uma matéria.'); return; }
  if (!navigator.onLine) { alert('Para baixar, o aparelho precisa estar com internet.'); return; }
  const r = respostas();
  const corpo = { materias, quantidade: off.qtd };
  if (off.tipo === 'novas') corpo.excluir = Object.keys(r);
  if (off.tipo === 'erradas') corpo.somente = Object.keys(r).filter(id => !r[id].acertou);
  off.baixando = true; renderBaixadas();
  try {
    const resp = await fetch(API + '/questoes/pacote', { method: 'POST', headers: cabecalhos(true), body: JSON.stringify(corpo) });
    if (resp.status === 402) { off.baixando = false; acessoEncerrado(); return; }
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(j.detail || 'Não foi possível baixar agora.');
    if (!j.questoes.length) throw new Error(off.tipo === 'erradas' ? 'Você não tem questões erradas nessas matérias.' : 'Não há questões novas nessas matérias. Tente "Misturadas".');
    const nomes = materias.map(m => MATERIAS[m].nome);
    const pacote = {
      id: Date.now().toString(36), dono: usuario && usuario.id || null, criado: Date.now(),
      nome: nomes.length > 2 ? `${nomes.length} matérias` : nomes.join(' e '),
      tipoNome: TIPOS_PACOTE.find(t => t[0] === off.tipo)[1].toLowerCase(), idx: 0,
      questoes: j.questoes
    };
    let todos = []; try { todos = JSON.parse(localStorage.getItem(CHAVE_PACOTES)) || []; } catch (e) {}
    if (!gravarPacotes([pacote, ...todos])) { off.baixando = false; renderBaixadas(); return; }
    off.baixando = false; off.materias = null;
    if (j.questoes.length < off.qtd) alert(`Baixamos ${j.questoes.length} questões (era o que havia${j.restam_hoje === 0 ? ' ou o limite de hoje' : ''}).`);
    irBaixadas('resolver', pacote.id);
  } catch (e) {
    off.baixando = false; renderBaixadas();
    alert(e.message === 'Failed to fetch' ? 'Sem conexão. Tente de novo quando a internet voltar.' : e.message);
  }
}

// ---------- Resolver ----------
function telaResolverPacote() {
  const p = pacotePorId(off.pacote), total = p.questoes.length;
  const i = Math.min(p.idx || 0, total - 1), q = p.questoes[i], resp = respostas()[q.id];
  const alternativas = Object.entries(q.alternativas).map(([letra, texto]) => {
    let cls = 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 bg-white dark:bg-slate-900';
    if (resp) {
      if (letra === resp.escolha && !resp.acertou) cls = 'border-rose-400 bg-rose-50 dark:bg-rose-950/40';
      if (letra === q.correta) cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
    } else if (off.escolhida === letra) cls = 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 ring-1 ring-indigo-400';
    return `<button ${resp ? 'disabled' : `onclick="off.escolhida='${letra}'; renderBaixadas()"`} class="w-full text-left p-3 rounded-xl border ${cls} text-sm flex gap-3 transition-colors">
      <span class="font-mono font-bold text-indigo-600 dark:text-indigo-400">${letra})</span><span class="min-w-0">${md(texto)}</span></button>`;
  }).join('');
  const retorno = resp ? `<div class="rounded-xl p-4 border ${resp.acertou ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40' : 'border-rose-400 bg-rose-50 dark:bg-rose-950/40'} text-sm space-y-2">
      <p class="font-bold ${resp.acertou ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}">${resp.acertou ? 'Você acertou!' : `Resposta certa: letra ${q.correta}`}</p>
      ${q.comentario ? `<div class="text-slate-700 dark:text-slate-300 leading-relaxed">${md(q.comentario)}</div>` : ''}
      ${navigator.onLine ? '' : '<p class="text-xs text-slate-500 flex gap-1.5"><i data-lucide="cloud-upload" class="w-4 h-4 shrink-0 text-amber-500"></i>Resposta guardada. Vai para o seu desempenho quando a internet voltar.</p>'}
    </div>` : '';
  const feitas = feitasNoPacote(p);
  const cabecalho = cabecalhoModulo('Questões baixadas', esc(p.nome), `${feitas} de ${total} resolvidas`);
  tituloApp = { titulo: esc(p.nome), rotulo: `Questão ${i + 1} de ${total}`, voltar: "irBaixadas('lista')" };   // seta do celular volta à lista
  return `<div class="max-md:hidden">${cabecalho}</div>
  <div class="space-y-4">
    <div class="flex items-center gap-3"><div class="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800"><div class="h-1.5 rounded-full bg-yellow-400" style="width:${Math.round(feitas / total * 100)}%"></div></div><span class="text-xs font-bold text-slate-500">${i + 1}/${total}</span></div>
    <div class="flex items-center gap-2 flex-wrap text-xs"><span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">${esc(q.materia_nome || (MATERIAS[q.materia] || {}).nome || '')}</span></div>
    ${origemQuestao(q)}
    ${textoBase(q)}
    <p class="text-base leading-relaxed text-slate-900 dark:text-white">${md(q.enunciado)}</p>
    <div class="space-y-2">${alternativas}</div>
    ${resp ? '' : `<button onclick="confirmarNoPacote()" class="${BOTAO} w-full max-md:sticky max-md:bottom-[76px] max-md:z-20 py-3 text-sm max-md:shadow-xl"><i data-lucide="check" class="w-4 h-4"></i> Confirmar resposta</button>`}
    ${retorno}
    <div class="flex gap-2">
      <button onclick="andarNoPacote(-1)" ${i === 0 ? 'disabled' : ''} class="${BOTAO2} py-3 disabled:opacity-40"><i data-lucide="chevron-left" class="w-4 h-4"></i> Anterior</button>
      <button onclick="andarNoPacote(1)" class="${BOTAO2} flex-1 py-3">${i === total - 1 ? 'Terminar' : 'Próxima'} <i data-lucide="chevron-right" class="w-4 h-4"></i></button>
    </div>
  </div>`;
}
function confirmarNoPacote() {
  if (!off.escolhida) { alert('Selecione uma alternativa antes de confirmar.'); return; }
  const p = pacotePorId(off.pacote), q = p.questoes[Math.min(p.idx || 0, p.questoes.length - 1)];
  const d = ler();
  d.respostas = d.respostas || {};
  if (!d.respostas[q.id]) {
    d.respostas[q.id] = { escolha: off.escolhida, acertou: off.escolhida === q.correta, data: hoje(), materia: q.materia };
    d.dias = d.dias || [];
    if (!d.dias.includes(hoje())) d.dias.push(hoje());
  }
  d.gabaritos = d.gabaritos || {};
  d.gabaritos[q.id] = { correta: q.correta, comentario: q.comentario || '' };
  salvar(d);
  const naArea = QUESTOES.find(x => x.id === q.id);   // a mesma questão no Caderno já aparece respondida
  if (naArea) { naArea.correta = q.correta; naArea.comentario = q.comentario || ''; }
  off.escolhida = null;
  renderBaixadas();
}
function andarNoPacote(passo) {
  let todos = []; try { todos = JSON.parse(localStorage.getItem(CHAVE_PACOTES)) || []; } catch (e) {}
  const p = todos.find(x => x.id === off.pacote);
  if (!p) return;
  const novo = (p.idx || 0) + passo;
  if (novo >= p.questoes.length) {
    const r = respostas(), feitas = p.questoes.filter(q => r[q.id]), certas = feitas.filter(q => r[q.id].acertou).length;
    alert(`Fim do pacote! ${feitas.length} de ${p.questoes.length} resolvidas, ${certas} acertos.`);
    irBaixadas('lista'); return;
  }
  p.idx = Math.max(0, novo);
  gravarPacotes(todos);
  off.escolhida = null;
  renderBaixadas(); scrollTo({ top: 0 });
}

// ---------- Aviso de "sem internet" ----------
function avisoConexao() {
  const el = document.getElementById('faixa-offline');
  if (!el) return;
  el.hidden = navigator.onLine;
  el.style.display = navigator.onLine ? 'none' : '';   // a classe flex venceria o atributo hidden
  const tem = lerPacotes().length;
  el.innerHTML = `<i data-lucide="wifi-off" class="w-4 h-4 shrink-0"></i><span>Sem internet${tem ? ' · use suas questões baixadas' : ''}.</span>${tem && estado.modulo !== 'baixadas' ? `<button onclick="irBaixadas('lista')" class="underline font-extrabold">Abrir</button>` : ''}`;
  if (window.lucide) lucide.createIcons();
}
// A internet voltou: confere o login, registra o aluno e envia as respostas feitas sem conexão.
async function reconectar() {
  avisoConexao();
  if (estado.modulo === 'baixadas') renderBaixadas();
  if (!tokenAtual) return;
  try {
    if (!usuario || !usuario.id) { usuario = await apiConta('/eu'); mostrarUsuario(); }
  } catch (e) { if (e.status === 401) definirSessao(null); return; }
  if (!alunoRegistrado) registrarAluno(tokenAtual);   // também sincroniza o progresso
  else if (typeof enviarProgresso === 'function') enviarProgresso(false);
}
addEventListener('online', reconectar);
addEventListener('offline', avisoConexao);
avisoConexao();

// Guarda a página neste aparelho para ela abrir mesmo sem internet (sw.js).
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => {});
