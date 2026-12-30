// =====================================================================
// TRILHA DE ESTUDOS — "Meu cronograma" (o aluno informa prova, horas e dias) e
// "Estudo de hoje" (tarefas do dia na página inicial). Carregue depois de app.js.
// Guarda no progresso: cronograma { areaId, prova, horas, dias, inicio } e
// diario { 'AAAA-MM-DD': { cards, topico } } (sincronizados pela conta, ver sync.js).
// =====================================================================
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_SEMANA_LONGO = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const METAS_HORAS = { 1: { questoes: 15, cards: 15 }, 2: { questoes: 25, cards: 25 }, 3: { questoes: 35, cards: 35 }, 4: { questoes: 45, cards: 40 } };
const REVISAO_A_CADA = 6;   // a cada 6 dias de estudo, um dia de revisão geral

function meuCronograma() {
  const c = ler().cronograma;
  return c && c.areaId === estado.areaId && Array.isArray(c.dias) && c.dias.length ? c : null;
}
// Matérias do cronograma: as disciplinas marcadas; sem nenhuma, as das áreas marcadas; sem nenhuma, as da área do aluno.
function materiasDeArea(id) {
  const a = AREAS.find(x => x.id === id); if (!a) return [];
  return a.so_materias ? a.materias : [...MATERIAS_COMUNS, ...a.materias.filter(m => !MATERIAS_COMUNS.includes(m))];
}
function materiasDoCronograma() {
  const c = meuCronograma();
  let l;
  if (c && (c.materias || []).length) l = c.materias;
  else if (c && (c.areas || []).length) l = [...new Set(c.areas.flatMap(materiasDeArea))];
  else l = materiasDaArea();
  return l.filter(m => MATERIAS[m]);
}
function dataDe(iso) { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); }
function diasAte(iso) { return Math.round((dataDe(iso) - dataDe(hoje())) / 86400000); }

// Ordem das matérias no rodízio: as da área valem 2, as básicas valem 1 (rodízio ponderado e intercalado).
function rodizioMaterias() {
  const a = area(); if (!a) return [];
  const mats = materiasDoCronograma();
  const peso = m => (MATERIAS[m].comum ? 1 : 2);
  const total = mats.reduce((t, m) => t + peso(m), 0);
  const atual = Object.fromEntries(mats.map(m => [m, 0]));
  const ordem = [];
  for (let i = 0; i < total; i++) {
    mats.forEach(m => { atual[m] += peso(m); });
    const escolhida = mats.reduce((x, m) => (atual[m] > atual[x] ? m : x), mats[0]);
    atual[escolhida] -= total;
    ordem.push(escolhida);
  }
  return ordem;
}
// Quantos dias de estudo existem entre o início do cronograma e a data (sem contar a data).
function diasDeEstudoAntes(c, iso) {
  let n = 0; const d = dataDe(c.inicio), fim = dataDe(iso);
  while (d < fim) { if (c.dias.includes(d.getDay())) n++; d.setDate(d.getDate() + 1); }
  return n;
}
// O que o cronograma manda estudar numa data: null (descanso), { revisao: true } ou { materia }.
function planoDoDia(c, iso) {
  if (!c.dias.includes(dataDe(iso).getDay())) return null;
  if (c.prova && iso >= c.prova) return null;   // dia da prova não tem estudo
  const n = diasDeEstudoAntes(c, iso);
  if ((n + 1) % REVISAO_A_CADA === 0) return { revisao: true };
  const ordem = rodizioMaterias();
  if (!ordem.length) return null;
  const k = n - Math.floor((n + 1) / REVISAO_A_CADA);   // os dias de revisão não andam o rodízio
  return { materia: ordem[k % ordem.length] };
}
function proximoTopico(m) {
  const marcas = marcasEdital(); const tops = (MATERIAS[m] && MATERIAS[m].topicos) || [];
  const i = tops.findIndex((_, j) => !marcas[m + ':' + j]);
  return i < 0 ? null : { i, nome: tops[i] };
}
function pontoFraco() {
  const s = estatisticas(); const mats = materiasDoCronograma();
  const comDados = mats.filter(m => s[m] && s[m].total >= 5).sort((a, b) => s[a].acertos / s[a].total - s[b].acertos / s[b].total);
  if (comDados.length) return { materia: comDados[0], pct: Math.round(s[comDados[0]].acertos / s[comDados[0]].total * 100) };
  // Empate (aluno novo): começa pela matéria principal da área (Direito do Trabalho na Trabalhista), não pelas básicas como Atualidades.
  const menos = [...mats].sort((a, b) => (((s[a] || {}).total || 0) - ((s[b] || {}).total || 0)) || ((MATERIAS[a].comum ? 1 : 0) - (MATERIAS[b].comum ? 1 : 0)) || (totalDaMateria(b) - totalDaMateria(a)))[0];
  return menos ? { materia: menos, pct: null } : null;
}
function diarioDeHoje() { return (ler().diario || {})[hoje()] || {}; }
function respondidasHoje(m) {
  const r = respostas(); const mapa = materiaPorId();
  return Object.entries(r).filter(([id, x]) => x.data === hoje() && (!m || (x.materia || mapa[id]) === m)).length;
}

// ---------- ESTUDO DE HOJE ----------
function tarefasDeHoje() {
  const c = meuCronograma();
  const metas = METAS_HORAS[c ? c.horas : 1] || METAS_HORAS[1];
  const plano = c ? planoDoDia(c, hoje()) : undefined;
  const dia = diarioDeHoje();
  const tarefas = [];
  // 1) flashcards atrasados
  const feitosCards = dia.cards || 0;
  const metaCards = Math.min(metas.cards, pendentes().length + feitosCards);
  if (metaCards > 0) tarefas.push({ icone: 'layers', titulo: `Revisar ${metaCards} flashcards`, detalhe: `${Math.min(feitosCards, metaCards)} de ${metaCards} revisados hoje`, feito: feitosCards >= metaCards, acao: "abrir('flashcards')", botao: 'Revisar' });
  if (c && plano === null) return { c, plano, tarefas, descanso: true };
  // 2) questões da matéria do dia (ou do ponto fraco)
  let m, motivo;
  if (plano && plano.materia) { m = plano.materia; motivo = 'Matéria do dia no seu cronograma'; }
  else { const pf = pontoFraco(); if (pf) { m = pf.materia; motivo = plano && plano.revisao ? 'Dia de revisão: seu ponto mais fraco' : pf.pct !== null ? `Seu ponto mais fraco: ${pf.pct}% de acertos` : 'Matéria que você menos treinou'; } }
  if (m) {
    const feitas = respondidasHoje(m); const meta = plano && plano.revisao ? Math.round(metas.questoes * 0.6) : metas.questoes;
    tarefas.push({ icone: 'check-square', titulo: `${meta} questões de ${MATERIAS[m].nome}`, detalhe: `${motivo} · ${Math.min(feitas, meta)} de ${meta} feitas`, feito: feitas >= meta, acao: `treinarMateria('${m}')`, botao: 'Resolver' });
    // 3) tópico do edital
    if (!(plano && plano.revisao)) {
      const feitoTopico = dia.topico && dia.topico.startsWith(m + ':');
      const t = feitoTopico ? { i: Number(dia.topico.split(':').pop()), nome: (MATERIAS[m].topicos || [])[Number(dia.topico.split(':').pop())] } : proximoTopico(m);
      if (t) tarefas.push({ icone: 'list-checks', titulo: `Estudar: ${t.nome}`, detalhe: feitoTopico ? 'Marcado no seu edital' : `Próximo tópico de ${MATERIAS[m].nome} no edital`, feito: !!feitoTopico, acao: `concluirTopicoDoDia('${m}', ${t.i})`, botao: 'Já estudei' });
    }
  }
  return { c, plano, tarefas, descanso: false, materia: m };
}
// Teste grátis terminou: em vez das tarefas (que levariam aos planos de qualquer jeito), um aviso direto.
function blocoAcessoEncerrado() {
  const bloqueado = acesso && acesso.motivo === 'bloqueado';
  return `<div class="rounded-2xl p-6 bg-indigo-950 dark:border dark:border-yellow-400/40 text-white space-y-3">
    <p class="text-[11px] font-bold uppercase tracking-wider text-yellow-300">${bloqueado ? 'Conta bloqueada' : 'Teste grátis encerrado'}</p>
    <h2 class="text-xl font-extrabold">${bloqueado ? 'Seu acesso está bloqueado' : 'Continue de onde parou'}</h2>
    <p class="text-sm text-indigo-100">${bloqueado ? 'Fale com a equipe Ensino Plus para entender o que aconteceu.' : 'Suas respostas, flashcards, edital e cronograma estão guardados. Assine um plano e siga estudando hoje mesmo.'}</p>
    ${bloqueado ? '' : `<button onclick="abrir('planos')" class="toque inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 text-sm font-extrabold"><i data-lucide="crown" class="w-4 h-4"></i> Ver planos</button>`}
  </div>`;
}

// Quem acabou de chegar vê, no mesmo quadro, os passos para começar (área e cronograma) antes das tarefas do dia.
// Eles somem quando o cronograma existe, quando já respondeu questões ou ao tocar no X.
function ehPrimeiroEstudo() { const d = ler(); return !meuCronograma() && !Object.keys(d.respostas || {}).length && !d.passosFechados; }
function fecharPrimeirosPassos() { const d = ler(); d.passosFechados = true; salvar(d); abrir('inicio'); }

function blocoEstudoDeHoje(naPaginaCronograma) {
  const { c, plano, tarefas, descanso } = tarefasDeHoje(), novo = !naPaginaCronograma && ehPrimeiroEstudo();
  const passos = novo ? [
    { titulo: 'Escolher a área', detalhe: `Você escolheu ${area().nome}. Dá para trocar quando quiser.`, feito: true },
    { titulo: 'Montar seu cronograma', detalhe: 'Leva 1 minuto: data da prova, horas por dia e dias da semana.', feito: false, acao: "abrir('cronograma')", botao: 'Montar' },
    ...tarefas] : tarefas;
  const feitas = passos.filter(t => t.feito).length;
  const pct = passos.length ? Math.round(feitas / passos.length * 100) : 0;
  const titulo = novo ? 'Seu primeiro estudo' : descanso ? 'Hoje é dia de descanso' : plano && plano.revisao ? 'Hoje é dia de revisão' : 'Estudo de hoje';
  const nome = novo ? ['passo', 'passos', 'concluído', 'concluídos'] : ['tarefa', 'tarefas', 'concluída', 'concluídas'];
  const sub = descanso ? `Seu cronograma não tem estudo hoje (${DIAS_SEMANA_LONGO[new Date().getDay()]}). Se quiser, revise os flashcards.`
    : passos.length && feitas === passos.length ? 'Tudo feito hoje. Ótimo trabalho!' : `${passos.length} ${nome[passos.length === 1 ? 0 : 1]} · ${feitas} ${nome[feitas === 1 ? 2 : 3]}`;
  // No celular, uma linha por passo; no computador, um cartão ao lado do outro.
  const linha = (t, i) => `<li class="flex lg:flex-col items-center lg:items-start gap-3 p-3 lg:p-4 rounded-xl min-w-0 ${t.feito ? 'bg-yellow-300/40 dark:bg-yellow-400/10' : 'bg-white/70 dark:bg-slate-800/70'}">
      <span class="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${t.feito ? 'bg-emerald-600 text-white' : 'bg-indigo-600 text-white'}">${t.feito ? '<i data-lucide="check" class="w-4 h-4"></i>' : i + 1}</span>
      <div class="min-w-0 flex-1"><p class="text-sm font-bold ${t.feito ? 'line-through opacity-60' : ''}">${esc(t.titulo)}</p><p class="text-xs mt-0.5 text-indigo-900/80 dark:text-slate-400">${esc(t.detalhe)}</p></div>
      ${t.feito ? '' : `<button onclick="${t.acao}" class="toque shrink-0 px-3 lg:px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold">${t.botao}</button>`}
    </li>`;
  return `<div class="rounded-2xl p-5 bg-[#ecdfa6] border border-yellow-600/30 dark:bg-slate-900 dark:border-yellow-400/40 text-indigo-950 dark:text-white shadow-sm dark:shadow-none space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-[11px] font-bold uppercase tracking-wider text-indigo-800 dark:text-yellow-300">${novo ? 'Comece por aqui' : c ? 'Sua trilha' : 'Trilha automática'}</p>
        <h2 class="text-lg font-extrabold leading-tight">${titulo}</h2>
        <p class="text-xs text-indigo-900 dark:text-slate-400 mt-0.5">${sub}</p>
      </div>
      ${novo ? '<button onclick="fecharPrimeirosPassos()" title="Mostrar só o estudo de hoje" aria-label="Mostrar só o estudo de hoje" class="p-2 rounded-lg hover:bg-white/50 dark:hover:bg-slate-800"><i data-lucide="x" class="w-4 h-4"></i></button>'
        : naPaginaCronograma ? '' : `<button onclick="abrir('cronograma')" class="toque shrink-0 px-3 py-2 rounded-lg bg-white/60 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="calendar-days" class="w-4 h-4"></i>${c ? 'Meu cronograma' : 'Montar meu cronograma'}</button>`}
    </div>
    ${passos.length ? `<div class="h-2 bg-indigo-950/15 dark:bg-slate-800 rounded-full overflow-hidden"><div class="h-full bg-indigo-600 dark:bg-yellow-400 rounded-full transition-all" style="width:${pct}%"></div></div>
    <ol class="grid gap-2 lg:gap-3 lg:grid-flow-col lg:auto-cols-fr">${passos.map(linha).join('')}</ol>` : ''}
  </div>`;
}
// ---------- Continuar estudando (quadro azul do início) ----------
// Matéria em que o aluno parou: a mais respondida no último dia em que ele resolveu questões.
function materiaOndeParou() {
  const r = respostas(), mapa = materiaPorId(), mats = materiasDoCronograma();
  const dele = Object.entries(r).map(([id, x]) => ({ m: x.materia || mapa[id], data: x.data || '' })).filter(x => mats.includes(x.m));
  if (!dele.length) return null;
  const ultimo = dele.reduce((d, x) => (x.data > d ? x.data : d), ''), n = {};
  dele.forEach(x => { if (x.data === ultimo) n[x.m] = (n[x.m] || 0) + 1; });
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0];
}
// Com cronograma, a matéria do dia vem primeiro; cumprida a meta (ou sem cronograma), segue de onde ele parou.
function estudoParaContinuar() {
  const { c, plano, materia, descanso } = tarefasDeHoje(), parou = materiaOndeParou();
  const metas = METAS_HORAS[c ? c.horas : 1] || METAS_HORAS[1];
  const meta = plano && plano.revisao ? Math.round(metas.questoes * 0.6) : metas.questoes;
  const m = c && materia && respondidasHoje(materia) < meta ? materia : parou || materia;
  if (!m) return null;
  return { materia: m, novo: !parou, descanso, meta, feitas: respondidasHoje(m) };
}
function continuarEstudo(m) {
  // Um filtro esquecido sem nenhuma questão desta matéria deixaria o caderno vazio: tira o filtro.
  if (temFiltroAvancado() && totalFiltro !== null && !totalCaderno(m)) { aplicarFiltrosCaderno(filtroVazio(), m); return; }
  const c = meuCronograma();
  if (c && (c.bancas || []).length) { aplicarFiltrosCaderno({ ...filtroVazio(), bancas: c.bancas }, m); return; }   // as bancas escolhidas no cronograma
  treinarMateria(m);
}
// Primeira tarefa da trilha de hoje que ainda falta (o "Já estudei" do tópico não conta: ele só marca, não abre nada).
function tarefaPendenteTrilha() {
  const t = tarefasDeHoje(); if (t.descanso) return null;
  return t.tarefas.find(x => !x.feito && !/concluirTopicoDoDia/.test(x.acao)) || null;
}
// "Começar minha trilha" (quadro azul, só para quem ainda não tem cronograma) leva a montar o cronograma.
function iniciarTrilha() { abrir('cronograma'); }
// Abre a próxima tarefa pendente da trilha de hoje (usada depois de terminar uma tarefa).
// Abre o Caderno de Questões na matéria do dia (usado por "Começar o estudo de hoje", no Meu cronograma).
function irAoCaderno() { const e = estudoParaContinuar(); if (e) continuarEstudo(e.materia); else abrir('questoes'); }
function proximaTarefaTrilha() {
  const t = tarefaPendenteTrilha();
  if (t) { Function(t.acao)(); return; }
  const e = estudoParaContinuar(); if (e) continuarEstudo(e.materia);
}
function blocoContinuar() {
  const e = semAcesso() ? null : estudoParaContinuar();
  if (!e) return '';
  if (!meuCronograma() && !semAcesso()) {
    return `<div class="relative mt-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
        <div class="min-w-0 flex-1"><p class="text-xs text-indigo-100">Primeiro passo</p><p class="text-lg font-extrabold leading-tight">Monte seu cronograma</p><p class="text-xs text-indigo-100 mt-0.5">Leva 1 minuto: data da prova, horas por dia e dias da semana.</p></div>
        <button id="btn-continuar" onclick="iniciarTrilha()" class="toque shrink-0 w-full sm:w-auto px-6 py-3.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 text-base font-extrabold inline-flex items-center justify-center gap-2">Começar minha trilha<i data-lucide="arrow-right" class="w-5 h-5"></i></button>
      </div>`;
  }
  const hojeT = tarefasDeHoje(), feitasT = hojeT.tarefas.filter(x => x.feito).length;
  const progresso = hojeT.descanso ? 'Hoje é dia de descanso' : hojeT.tarefas.length ? `Hoje: ${feitasT} de ${hojeT.tarefas.length} tarefas` : '';
  const cumprida = !e.descanso && e.feitas >= e.meta;
  const chamada = e.novo ? 'Comece por' : cumprida ? 'Meta de hoje cumprida' : e.feitas ? 'Continue de onde parou' : 'Para estudar agora';
  const texto = e.novo ? 'Resolva sua primeira questão' : e.descanso ? 'Hoje é descanso no seu cronograma'
    : cumprida ? `${e.feitas} questões feitas hoje` : `${e.feitas} de ${e.meta} questões hoje`;
  return `<div class="relative mt-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
        <div class="min-w-0 flex-1"><p class="text-xs text-indigo-100">${chamada}</p><p class="text-lg font-extrabold leading-tight">${esc(MATERIAS[e.materia].nome)}</p><p class="text-xs text-indigo-100 mt-0.5">${texto}</p>${progresso ? `<button onclick="abrir('cronograma')" class="toque mt-2 text-xs font-bold text-yellow-300 underline underline-offset-2">${progresso} · ver minha trilha</button>` : ''}</div>
        <button id="btn-continuar" onclick="continuarEstudo('${e.materia}')" class="toque shrink-0 w-full sm:w-auto px-6 py-3.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 text-base font-extrabold inline-flex items-center justify-center gap-2">Voltar aos estudos<i data-lucide="arrow-right" class="w-5 h-5"></i></button>
      </div>`;
}

function concluirTopicoDoDia(m, i) {
  const d = ler();
  d.edital = d.edital || {}; d.edital[estado.areaId] = d.edital[estado.areaId] || {};
  d.edital[estado.areaId][m + ':' + i] = true;
  registrarNoDiario(d, x => { x.topico = m + ':' + i; });
  salvar(d); abrir(estado.modulo);
}
// Guarda o que foi feito no dia (só os últimos 60 dias, para o progresso não crescer à toa).
function registrarNoDiario(d, mudar) {
  d.diario = d.diario || {};
  const x = d.diario[hoje()] = d.diario[hoje()] || {};
  mudar(x);
  const dias = Object.keys(d.diario).sort();
  dias.slice(0, Math.max(0, dias.length - 60)).forEach(k => delete d.diario[k]);
}
function contarCardRevisado(d) { registrarNoDiario(d, x => { x.cards = (x.cards || 0) + 1; }); }

// ---------- MEU CRONOGRAMA ----------
function renderCronograma() {
  const c = meuCronograma();
  const a = area();
  if (!c || estado.editandoCronograma) { renderFormCronograma(c); return; }
  const ordem = rodizioMaterias();
  const semana = [];
  for (let i = 0; i < 14; i++) { const d = new Date(); d.setDate(d.getDate() + i); const iso = dataISO(d); semana.push({ iso, d, plano: planoDoDia(c, iso) }); }
  const restam = c.prova ? diasAte(c.prova) : null;
  const diasEstudoAteProva = c.prova && restam >= 0 ? diasDeEstudoAntes(c, c.prova) - diasDeEstudoAntes(c, hoje()) : null;
  const marcas = marcasEdital();
  const totalTop = materiasDoCronograma().reduce((t, m) => t + ((MATERIAS[m] && MATERIAS[m].topicos) || []).length, 0);
  const feitosTop = Object.keys(marcas).filter(k => marcas[k]).length;
  const faltam = Math.max(0, totalTop - feitosTop);
  const diasConteudo = diasEstudoAteProva !== null ? diasEstudoAteProva - Math.floor(diasEstudoAteProva / REVISAO_A_CADA) : null;
  const aviso = diasConteudo === null ? '' : diasConteudo <= 0 ? 'A data da prova já passou ou não há dias de estudo até ela. Atualize o cronograma.'
    : faltam <= diasConteudo ? `Dá tempo: faltam ${faltam} tópicos do edital e você tem ${diasConteudo} dias de conteúdo até a prova.`
    : `Atenção: faltam ${faltam} tópicos e você tem ${diasConteudo} dias de conteúdo até a prova. Estude ${Math.ceil(faltam / diasConteudo)} tópicos por dia ou aumente os dias de estudo.`;
  const corDia = p => !p ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-400' : p.revisao ? 'bg-yellow-400 text-indigo-950' : MATERIAS[p.materia] && MATERIAS[p.materia].comum ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200' : 'bg-indigo-600 text-white';
  const cel = x => `<div class="rounded-xl p-2.5 min-h-[84px] flex flex-col gap-1 ${corDia(x.plano)} ${x.iso === hoje() ? 'ring-2 ring-offset-2 ring-yellow-400 ring-offset-white dark:ring-offset-slate-900' : ''}">
      <span class="text-[10px] font-bold uppercase opacity-80">${x.iso === hoje() ? 'Hoje' : DIAS_SEMANA[x.d.getDay()]} ${x.d.getDate()}/${x.d.getMonth() + 1}</span>
      <span class="text-[11px] font-bold leading-tight">${!x.plano ? (c.prova && x.iso === c.prova ? 'Dia da prova' : 'Descanso') : x.plano.revisao ? 'Revisão geral' : esc(MATERIAS[x.plano.materia].nome)}</span>
    </div>`;
  document.getElementById('painel').innerHTML = `<div class="space-y-5">
    <div class="${CARTAO} space-y-5">
      ${cabecalhoModulo('Trilha de estudos', 'Meu cronograma', `Área ${esc(a.nome)} · ${c.horas}h por dia · ${c.dias.slice().sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)).map(d => DIAS_SEMANA[d]).join(', ')}${(c.bancas || []).length ? ' · Bancas: ' + esc(c.bancas.join(', ')) : ''}`)}
      ${semAcesso() ? '' : blocoEstudoDeHoje(true)}
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div class="rounded-xl p-4 bg-indigo-600 text-white"><p class="text-2xl font-extrabold">${restam === null ? '—' : restam < 0 ? '0' : restam}</p><p class="text-[11px] text-indigo-100">${restam === null ? 'sem data de prova' : restam === 1 ? 'dia até a prova' : 'dias até a prova'}</p></div>
        <div class="rounded-xl p-4 bg-yellow-400 text-indigo-950"><p class="text-2xl font-extrabold">${diasEstudoAteProva === null ? ordem.length : Math.max(0, diasEstudoAteProva)}</p><p class="text-[11px]">${diasEstudoAteProva === null ? 'dias para passar por todas as matérias' : 'dias de estudo até a prova'}</p></div>
        <div class="rounded-xl p-4 bg-slate-100 dark:bg-slate-800 col-span-2 sm:col-span-1"><p class="text-2xl font-extrabold">${feitosTop}/${totalTop}</p><p class="text-[11px] text-slate-500 dark:text-slate-400">tópicos do edital estudados</p></div>
      </div>
      ${aviso ? `<p class="text-xs p-3 rounded-xl ${faltam <= (diasConteudo || 0) ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'}">${aviso}</p>` : ''}
      <div>
        <h3 class="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Próximos 14 dias</h3>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">${semana.map(cel).join('')}</div>
        <div class="flex flex-wrap gap-3 text-[10px] text-slate-500 mt-3"><span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-indigo-600"></span>Matéria da área</span><span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-indigo-100 dark:bg-indigo-950"></span>Matéria básica</span><span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-yellow-400"></span>Revisão geral</span></div>
      </div>
      <div class="rounded-xl p-4 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300 space-y-1">
        <p><strong>Como funciona:</strong> cada dia de estudo tem uma matéria. As matérias da sua área aparecem duas vezes mais que as básicas.</p>
        <p>Por dia: ${METAS_HORAS[c.horas].questoes} questões, até ${METAS_HORAS[c.horas].cards} flashcards e 1 tópico do edital. A cada ${REVISAO_A_CADA} dias de estudo há um dia de revisão geral.</p>
        <p>Se você faltar um dia, nada acumula: o cronograma segue para a próxima matéria.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button onclick="irAoCaderno()" class="${BOTAO}"><i data-lucide="play" class="w-4 h-4"></i> Começar o estudo de hoje</button>
        <button onclick="estado.editandoCronograma = true; abrir('cronograma')" class="${BOTAO2}"><i data-lucide="settings-2" class="w-4 h-4"></i> Alterar</button>
      </div>
    </div>
  </div>`;
}
function renderFormCronograma(c) {
  const v = { areas: [estado.areaId], materias: [], bancas: [], ...(c || { prova: '', horas: 2, dias: [1, 2, 3, 4, 5] }) };
  if (!(v.areas || []).length) v.areas = [estado.areaId];
  const dadosBanca = typeof opcoesFiltro !== 'undefined' && opcoesFiltro.dados && opcoesFiltro.area === estado.areaId ? opcoesFiltro.dados : null;
  if (!dadosBanca && typeof opcoesDaArea === 'function') opcoesDaArea().then(() => { if (estado.modulo === 'cronograma' && (!meuCronograma() || estado.editandoCronograma)) renderFormCronograma(meuCronograma()); }).catch(() => {});
  const ck = (nome, val, marcado, texto) => `<label class="cursor-pointer"><input type="checkbox" name="${nome}" value="${esc(val)}" ${marcado ? 'checked' : ''} class="peer sr-only">
      <span class="block text-center px-3 py-2 rounded-xl border text-xs font-bold border-slate-300 dark:border-slate-700 peer-checked:bg-indigo-600 peer-checked:text-white peer-checked:border-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-yellow-400">${esc(texto)}</span></label>`;
  const listaBancas = dadosBanca ? (dadosBanca.bancas || []).slice(0, 14) : null;
  const blocoEscolha = `<div class="space-y-2">
      <p class="text-sm font-bold">1. Quais áreas você quer estudar?</p>
      <div class="flex flex-wrap gap-2">${AREAS.filter(x => !x.so_materias || v.areas.includes(x.id)).map(x => ck('area', x.id, v.areas.includes(x.id), x.nome)).join('')}</div>
    </div>
    <div class="space-y-2">
      <p class="text-sm font-bold">2. Quais disciplinas?</p>
      ${(() => {
        const todas = materiasDoSite().filter(m => totalDaMateria(m) > 0 && materiaNaLista(m)), minhas = materiasDaArea();
        const caixas = l => `<div class="flex flex-wrap gap-2">${l.map(m => ck('materia', m, v.materias.includes(m), MATERIAS[m].nome)).join('')}</div>`;
        const outras = todas.filter(m => !minhas.includes(m));
        return caixas(todas.filter(m => minhas.includes(m))) + `<details ${outras.some(m => v.materias.includes(m)) ? 'open' : ''}><summary class="cursor-pointer text-xs font-bold text-indigo-600 dark:text-yellow-300 py-1">Ver outras matérias (${outras.length})</summary><div class="pt-2">${caixas(outras)}</div></details>`;
      })()}
      <p class="text-[11px] text-slate-500">Não marcou nenhuma? O cronograma usa todas as disciplinas das áreas escolhidas.</p>
    </div>
    <div class="space-y-2">
      <p class="text-sm font-bold">3. Quais bancas?</p>
      ${listaBancas ? `<div class="flex flex-wrap gap-2">${listaBancas.map(b => ck('banca', b.v, v.bancas.includes(b.v), b.v)).join('')}</div>` : '<p class="text-xs text-slate-500">Carregando as bancas...</p>'}
      <p class="text-[11px] text-slate-500">Não marcou nenhuma? As questões vêm de todas as bancas.</p>
    </div>`;
  const ch = (d) => `<label class="cursor-pointer"><input type="checkbox" name="dia" value="${d}" ${v.dias.includes(d) ? 'checked' : ''} class="peer sr-only">
      <span class="block text-center px-0.5 sm:px-3 py-2.5 rounded-xl whitespace-nowrap border text-xs font-bold border-slate-300 dark:border-slate-700 peer-checked:bg-indigo-600 peer-checked:text-white peer-checked:border-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-yellow-400">${DIAS_SEMANA[d]}</span></label>`;
  const hr = (h) => `<label class="cursor-pointer"><input type="radio" name="horas" value="${h}" ${Number(v.horas) === h ? 'checked' : ''} class="peer sr-only">
      <span class="block text-center px-3 py-2.5 rounded-xl border text-xs font-bold border-slate-300 dark:border-slate-700 peer-checked:bg-yellow-400 peer-checked:text-indigo-950 peer-checked:border-yellow-400 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500">${h === 4 ? '4h ou mais' : h + 'h'}</span></label>`;
  document.getElementById('painel').innerHTML = `<form onsubmit="salvarCronograma(event)" class="${CARTAO} space-y-6">
    ${cabecalhoModulo('Trilha de estudos', c ? 'Alterar meu cronograma' : 'Montar meu cronograma', 'Responda as perguntas e o site monta sua semana de estudos com as áreas, disciplinas e bancas que você escolher.')}
    ${blocoEscolha}
    <div class="space-y-2">
      <p class="text-sm font-bold">4. Quando é a sua prova?</p>
      <input type="date" name="prova" value="${esc(v.prova || '')}" min="${hoje()}" class="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm">
      <p class="text-[11px] text-slate-500">Ainda não tem data? Deixe em branco: o cronograma roda sem fim até você definir.</p>
    </div>
    <div class="space-y-2">
      <p class="text-sm font-bold">5. Quanto tempo você tem por dia?</p>
      <div class="grid grid-cols-4 gap-2 max-w-md">${[1, 2, 3, 4].map(hr).join('')}</div>
    </div>
    <div class="space-y-2">
      <p class="text-sm font-bold">6. Em quais dias você estuda?</p>
      <div class="grid grid-cols-7 gap-1.5 max-w-lg">${[1, 2, 3, 4, 5, 6, 0].map(ch).join('')}</div>
    </div>
    <p id="erro-cronograma" class="hidden text-xs p-3 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"></p>
    <div class="flex flex-wrap gap-2">
      <button class="${BOTAO}"><i data-lucide="sparkles" class="w-4 h-4"></i> ${c ? 'Salvar alterações' : 'Montar meu cronograma'}</button>
      ${c ? `<button type="button" onclick="estado.editandoCronograma = false; abrir('cronograma')" class="${BOTAO2}">Cancelar</button><button type="button" onclick="apagarCronograma()" class="${BOTAO2} !text-rose-600">Apagar cronograma</button>` : ''}
    </div>
  </form>`;
}
function salvarCronograma(ev) {
  ev.preventDefault();
  const f = ev.target;
  const dias = [...f.querySelectorAll('input[name=dia]:checked')].map(x => Number(x.value));
  const horas = Number((f.querySelector('input[name=horas]:checked') || {}).value || 2);
  const prova = f.prova.value || null;
  const erro = document.getElementById('erro-cronograma');
  const falha = t => { erro.textContent = t; erro.classList.remove('hidden'); };
  if (!dias.length) return falha('Escolha pelo menos um dia da semana.');
  if (prova && prova < hoje()) return falha('A data da prova não pode ser no passado.');
  const d = ler(); const antigo = d.cronograma;
  // Mantém o início se só mudou a data da prova ou as horas, para a ordem das matérias não recomeçar.
  const mesmaBase = antigo && antigo.areaId === estado.areaId && JSON.stringify([...antigo.dias].sort()) === JSON.stringify([...dias].sort());
  const marcados = nome => [...f.querySelectorAll(`input[name=${nome}]:checked`)].map(x => x.value);
  const areas = marcados('area'), materias = marcados('materia'), bancas = marcados('banca');
  d.cronograma = { areaId: estado.areaId, areas: areas.length ? areas : [estado.areaId], materias, bancas, prova, horas, dias, inicio: mesmaBase ? antigo.inicio : hoje() };
  salvar(d);
  estado.editandoCronograma = false;
  abrir('cronograma');
}
function apagarCronograma() {
  if (!confirm('Apagar seu cronograma? As tarefas do dia voltam a ser automáticas.')) return;
  const d = ler(); delete d.cronograma; salvar(d);
  estado.editandoCronograma = false; abrir('inicio');
}

// ---------- PRIMEIRO ACESSO: apresentação rápida em 3 avisos (com botão de pular) ----------
const AVISOS_TOUR = [
  { icone: 'search', titulo: 'Busque ou escolha uma ação', texto: 'Na barra de cima você procura matéria, banca ou concurso. Logo abaixo ficam os atalhos: resolver questões, ver concursos, montar cronograma, revisar flashcards e ver seu desempenho.' },
  { icone: 'calendar-days', titulo: 'Sua trilha de estudos', texto: 'Monte o cronograma em 1 minuto e o quadro "Estudo de hoje" mostra o que fazer a cada dia: questões, flashcards e um tópico do edital.' },
  { icone: 'trophy', titulo: 'Acompanhe sua evolução', texto: 'Cada questão respondida entra no seu desempenho. O site mostra seus pontos fracos e o que mais cai na prova, para você estudar o que pesa mais.' }
];
function mostrarTour() { const d = ler(); return !d.tourVisto && !Object.keys(d.respostas || {}).length; }
function fecharTour() { const d = ler(); d.tourVisto = true; salvar(d); estado.tourPasso = 0; abrir('inicio'); }
function passoTour(n) { if (n >= AVISOS_TOUR.length) return fecharTour(); estado.tourPasso = Math.max(0, n); abrir('inicio'); }
function blocoTour() {
  if (!mostrarTour()) return '';
  const i = estado.tourPasso || 0, a = AVISOS_TOUR[i], ultimo = i === AVISOS_TOUR.length - 1;
  return `<div class="rounded-2xl p-4 sm:p-5 bg-white dark:bg-slate-900 border-2 border-yellow-400 shadow-sm space-y-3">
    <div class="flex items-center justify-between gap-3">
      <p class="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-yellow-300">Conheça o site · ${i + 1} de ${AVISOS_TOUR.length}</p>
      <button onclick="fecharTour()" class="toque text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white">Pular</button>
    </div>
    <div class="flex items-start gap-3">
      <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-indigo-100 text-indigo-700 dark:bg-slate-800 dark:text-yellow-300"><i data-lucide="${a.icone}" class="w-5 h-5"></i></span>
      <div class="min-w-0"><p class="text-sm font-extrabold text-slate-900 dark:text-white">${a.titulo}</p><p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">${a.texto}</p></div>
    </div>
    <div class="flex justify-end gap-2">
      ${i ? `<button onclick="passoTour(${i - 1})" class="${BOTAO2}">Voltar</button>` : ''}
      <button onclick="passoTour(${i + 1})" class="${BOTAO}">${ultimo ? 'Entendi, vamos começar' : 'Próximo'}</button>
    </div>
  </div>`;
}

// ---------- PRÓXIMO PASSO depois de cada resposta ----------
function errosDeHoje() { return Object.values(respostas()).filter(x => x.data === hoje() && !x.acertou).length; }
function proximoPasso() {
  const erros = errosDeHoje(), n = respondidasHoje(), p = pendentes().length;
  const caixa = (texto, botao, acao) => `<div class="p-3 rounded-xl bg-yellow-50 dark:bg-yellow-400/10 border border-yellow-300 dark:border-yellow-400/40 flex flex-wrap items-center justify-between gap-2">
    <p class="text-sm font-semibold text-indigo-950 dark:text-yellow-100">${texto}</p>
    <button onclick="${acao}" class="${BOTAO}">${botao}</button></div>`;
  if (erros >= 3) return caixa(`Você errou ${erros} hoje. Quer revisar agora?`, 'Revisar o que errei', "aplicarFiltrosCaderno({ situacao: 'errei' }, null)");
  const metas = METAS_HORAS[(meuCronograma() || {}).horas] || METAS_HORAS[1];
  if (n >= metas.questoes && p > 0) return caixa(`Meta de questões cumprida! Há ${p} ${p === 1 ? 'flashcard' : 'flashcards'} para revisar.`, 'Revisar flashcards', "abrir('flashcards')");
  if (n >= metas.questoes) return caixa('Meta de questões cumprida! Veja como foi seu desempenho.', 'Ver desempenho', "abrir('desempenho')");
  return '';
}
