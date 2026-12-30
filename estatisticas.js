// =====================================================================
// MINHAS ESTATÍSTICAS — o aluno comparado com o que a banca cobra.
// Resumo e evolução saem das respostas guardadas no progresso (matéria, acertou, data).
// Tópico e banca de cada questão vêm de /api/questoes/info; o peso de cada tópico na banca
// vem de /api/questoes/mapa (os mesmos números de "O que mais cai na prova"). Carregue depois de app.js e filtros.js.
// =====================================================================
const PERIODOS_EST = [[7, '7 dias'], [30, '30 dias'], [0, 'Tudo']];
const est = { periodo: 30, banca: null, area: null, pesos: null, info: {}, carregando: false, erro: false };

function diasAtras(n) { const d = new Date(); d.setDate(d.getDate() - n); return dataISO(d); }
function respostasDaArea() {
  const mats = materiasDaArea();
  return Object.entries(respostas()).filter(([, r]) => !r.materia || mats.includes(r.materia)).map(([id, r]) => ({ id, ...r }));
}

// Busca o peso dos tópicos por banca e o tópico/banca das questões respondidas que ainda não conhecemos.
async function carregarEstatisticas() {
  if (est.carregando) return;
  est.carregando = true; est.erro = false;
  try {
    if (est.area !== estado.areaId || !est.pesos) {
      est.area = estado.areaId;
      est.pesos = (await pegar('/questoes/mapa?area=' + encodeURIComponent(estado.areaId))).celulas || [];
    }
    const faltam = respostasDaArea().map(r => r.id).filter(id => !(id in est.info));
    for (let i = 0; i < faltam.length; i += 3000) {
      const r = await fetch(API + '/questoes/info', { method: 'POST', headers: cabecalhos(true), body: JSON.stringify({ ids: faltam.slice(i, i + 3000) }) });
      if (!r.ok) throw new Error('info ' + r.status);
      const d = (await r.json()).questoes || {};
      faltam.slice(i, i + 3000).forEach(id => { est.info[id] = d[id] || null; });
    }
  } catch (e) { est.erro = true; }
  est.carregando = false;
  if (['desempenho', 'simulado'].includes(estado.modulo)) renderEstatisticas();
}

function renderEstatisticas() {
  if (est.area !== estado.areaId) { est.pesos = null; est.banca = null; }
  const todas = respostasDaArea();
  const precisa = !est.erro && (!est.pesos || todas.some(r => !(r.id in est.info)));
  if (precisa && !est.carregando && !semAcesso()) carregarEstatisticas();
  const chip = (sel, texto, acao) => `<button onclick="${acao}" class="toque px-3 py-1.5 rounded-full text-xs font-bold border ${sel ? 'border-indigo-600 bg-indigo-600 text-white dark:border-yellow-300 dark:bg-yellow-300 dark:text-indigo-950' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'}">${texto}</button>`;
  const cartao = (conteudo, extra = '') => `<div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 ${extra}">${conteudo}</div>`;
  const titulo = t => `<p class="text-sm font-extrabold">${t}</p>`;
  const r = est.periodo ? todas.filter(x => x.data && x.data > diasAtras(est.periodo)) : todas;
  const antes = est.periodo ? todas.filter(x => x.data && x.data <= diasAtras(est.periodo) && x.data > diasAtras(est.periodo * 2)) : [];
  const pct = l => l.length ? Math.round(l.filter(x => x.acertou).length / l.length * 100) : null;
  const acerto = pct(r), acertoAntes = pct(antes), seq = sequenciaDias();
  const num = (rot, val, ic) => `<div class="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-3"><i data-lucide="${ic}" class="w-5 h-5 shrink-0 text-indigo-600 dark:text-indigo-400"></i><div class="min-w-0"><strong class="block text-lg leading-tight font-mono">${val}</strong><span class="block text-[11px] text-slate-500 font-semibold leading-tight">${rot}</span></div></div>`;
  // Com poucas respostas a comparação engana (1 questão vale 100 pontos): só aparece com 10 ou mais em cada período.
  const delta = r.length >= 10 && antes.length >= 10 ? acerto - acertoAntes : null;
  const resumo = `<div class="grid grid-cols-2 gap-2">
    ${num('questões respondidas', r.length.toLocaleString('pt-BR'), 'check-square')}
    ${num('de acerto', acerto == null ? '—' : acerto + '%', 'target')}
    ${num(seq === 1 ? 'dia seguido estudando' : 'dias seguidos estudando', seq, 'flame')}
    ${num(est.periodo ? `pontos de acerto vs. os ${est.periodo} dias anteriores` : 'dias estudados no total', est.periodo ? (delta == null ? '—' : (delta > 0 ? '+' : '') + delta) : (ler().dias || []).length, 'trending-up')}
  </div>`;
  let corpo;
  if (!todas.length) corpo = cartao(`<p class="text-sm text-slate-600 dark:text-slate-400">Você ainda não respondeu questões da sua área. Resolva algumas no Caderno e suas estatísticas aparecem aqui, comparadas com o que cada banca cobra.</p><button onclick="abrir('questoes')" class="${BOTAO}"><i data-lucide="check-square" class="w-4 h-4"></i> Ir para o Caderno</button>`);
  else corpo = resumo + cartao(titulo('Evolução por semana') + evolucaoSemanal(todas)) + blocoBanca(r, chip, cartao, titulo);
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-5">
    ${cabecalhoModulo('Acompanhamento', 'Minhas Estatísticas', 'Você comparado com o que a banca cobra.')}
    <div class="flex flex-wrap items-center gap-2"><span class="text-xs font-bold text-slate-500 mr-1">Período</span>${PERIODOS_EST.map(([v, t]) => chip(est.periodo === v, t, `est.periodo=${v}; renderEstatisticas()`)).join('')}</div>
    ${corpo}
    <p class="text-[11px] text-slate-500">Seus números ficam salvos ${typeof usuario !== 'undefined' && usuario ? 'na sua conta' : 'neste navegador'}.</p>
    <button onclick="refazerQuestoes()" class="${BOTAO2}"><i data-lucide="rotate-ccw" class="w-4 h-4"></i> Refazer as questões da minha área</button>
  </div>`;
  icones();
}

// Últimas 6 semanas: altura = questões feitas; número embaixo = acerto.
function evolucaoSemanal(todas) {
  const semanas = [];
  for (let i = 5; i >= 0; i--) {
    const de = diasAtras(i * 7 + 7), ate = diasAtras(i * 7);
    const l = todas.filter(x => x.data && x.data > de && x.data <= ate);
    semanas.push({ n: l.length, p: l.length ? Math.round(l.filter(x => x.acertou).length / l.length * 100) : null, rot: i === 0 ? 'esta semana' : '' });
  }
  const max = Math.max(1, ...semanas.map(s => s.n));
  return `<div class="flex items-end gap-2 h-24">${semanas.map((s, i) => `<div class="flex-1 flex flex-col justify-end h-full" title="${s.n} questões"><div class="rounded-md ${i === 5 ? 'bg-indigo-600 dark:bg-yellow-400' : 'bg-indigo-300 dark:bg-indigo-800'}" style="height:${Math.max(s.n ? 6 : 2, Math.round(s.n / max * 100))}%"></div></div>`).join('')}</div>
    <div class="flex gap-2 text-center">${semanas.map((s, i) => `<div class="flex-1 leading-tight"><span class="block text-xs font-bold ${i === 5 ? '' : 'text-slate-500'}">${s.p == null ? '—' : s.p + '%'}</span><span class="block text-[10px] text-slate-500">${s.n} q.${s.rot ? '<br>' + s.rot : ''}</span></div>`).join('')}</div>
    <p class="text-[11px] text-slate-500">Últimas 6 semanas. Barra e "q.": questões feitas. Percentual: acerto.</p>`;
}

// Preparo para a banca: acerto em cada tópico pesado pelo quanto ele cai nas provas da banca.
function blocoBanca(r, chip, cartao, titulo) {
  if (semAcesso()) return '';
  if (est.erro) return cartao(`<p class="text-sm text-rose-600">Não foi possível comparar com as bancas agora.</p><button onclick="est.erro=false; renderEstatisticas()" class="${BOTAO2}">Tentar de novo</button>`);
  if (!est.pesos || r.some(x => !(x.id in est.info))) return cartao('<p class="text-sm text-slate-500 flex items-center gap-2"><i data-lucide="loader" class="w-4 h-4 animate-spin"></i>Comparando com as bancas...</p>');
  const mats = materiasDaArea();
  const pesosArea = est.pesos.filter(c => mats.includes(c.m));
  const totB = {}; pesosArea.forEach(c => { totB[c.b] = (totB[c.b] || 0) + c.n; });
  const bancas = Object.keys(totB).sort((a, b) => totB[b] - totB[a]).slice(0, 4);
  if (!bancas.length) return '';
  if (est.banca && est.banca !== 'todas' && !bancas.includes(est.banca)) est.banca = null;
  const banca = est.banca || bancas[0];
  // Peso de cada tópico (matéria|tópico) na banca escolhida, só com tópico conhecido.
  const peso = {}; let soma = 0;
  pesosArea.filter(c => c.t && (banca === 'todas' || c.b === banca)).forEach(c => { const k = c.m + '|' + c.t; peso[k] = (peso[k] || 0) + c.n; soma += c.n; });
  Object.keys(peso).forEach(k => { peso[k] = peso[k] / soma; });
  // Acerto do aluno por tópico e por banca.
  const meu = {}, porBanca = {};
  r.forEach(x => {
    const i = est.info[x.id]; if (!i) return;
    if (i.t) { const k = i.m + '|' + i.t; meu[k] = meu[k] || { a: 0, n: 0 }; meu[k].n++; if (x.acertou) meu[k].a++; }
    if (i.b) { porBanca[i.b] = porBanca[i.b] || { a: 0, n: 0 }; porBanca[i.b].n++; if (x.acertou) porBanca[i.b].a++; }
  });
  const chaves = Object.keys(peso);
  const preparo = Math.round(chaves.reduce((t, k) => t + peso[k] * (meu[k] ? meu[k].a / meu[k].n : 0), 0) * 100);
  const nomeB = banca === 'todas' ? 'as bancas' : banca;
  // Só entra em "onde perde" quem tem 3 ou mais questões; com menos, o acerto ainda não diz muito.
  const perdas = chaves.filter(k => meu[k] && meu[k].n >= 3).map(k => ({ k, p: peso[k], a: meu[k].a / meu[k].n, n: meu[k].n })).filter(x => x.a < 1)
    .sort((x, y) => y.p * (1 - y.a) - x.p * (1 - x.a)).slice(0, 6);
  const nunca = chaves.filter(k => !meu[k] || meu[k].n < 3).sort((a, b) => peso[b] - peso[a]).slice(0, 5);
  const partes = k => { const [m, ...t] = k.split('|'); return { m, t: t.join('|') }; };
  const corPeso = p => { const r2 = p / Math.max(...chaves.map(k => peso[k])); return r2 >= 0.66 ? 'bg-amber-600 text-white' : r2 >= 0.4 ? 'bg-amber-400 text-amber-950' : r2 >= 0.2 ? 'bg-amber-200 text-amber-900' : 'bg-amber-50 text-amber-800'; };
  const corAcerto = a => a >= 0.75 ? 'text-emerald-600 dark:text-emerald-400' : a >= 0.5 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400';
  const pp = p => p < 0.005 ? '<1%' : Math.round(p * 100) + '%';
  const alvo = [...perdas.map(x => partes(x.k).t), ...nunca.map(k => partes(k).t)].slice(0, 3);
  const anel = `<div class="w-16 h-16 shrink-0 rounded-full grid place-items-center" style="background:conic-gradient(currentColor 0 ${preparo}%, rgb(148 163 184 / .3) ${preparo}% 100%)"><div class="w-12 h-12 rounded-full bg-slate-50 dark:bg-slate-900 grid place-items-center text-base font-extrabold text-slate-900 dark:text-white">${preparo}%</div></div>`;
  const falta = preparo < 70 ? ` Faltam ${70 - preparo} pontos para 70%.` : ' Bom nível: siga treinando os pontos fracos.';
  return cartao(`${titulo('Comparar com a banca')}
      <div class="flex flex-wrap gap-2">${bancas.map(b => chip(banca === b, esc(b), `est.banca=${arg(b)}; renderEstatisticas()`)).join('')}${chip(banca === 'todas', 'Todas', "est.banca='todas'; renderEstatisticas()")}</div>
      <div class="flex items-center gap-4 p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800"><span class="text-indigo-600 dark:text-yellow-300">${anel}</span>
        <p class="text-xs text-slate-600 dark:text-slate-400"><b class="block text-sm text-slate-900 dark:text-white">Preparo para ${esc(nomeB)}</b>Seu acerto em cada tópico, valendo mais o que ${banca === 'todas' ? 'mais cai' : 'a banca mais cobra'}. Tópico nunca treinado conta zero.${falta}</p></div>`)
    + (perdas.length ? cartao(`${titulo('Onde você mais perde pontos')}
      <div class="space-y-1.5">
        <div class="grid grid-cols-[1fr_3.75rem_3.75rem] gap-2 text-[10px] font-bold text-slate-500 text-center"><span class="text-left">Tópico</span><span>Peso ${banca === 'todas' ? 'nas provas' : 'na ' + esc(banca)}</span><span>Seu acerto</span></div>
        ${perdas.map(x => { const { m, t } = partes(x.k); return `<button onclick="treinarDoMapa('${m}', ${arg(t)}, ${banca === 'todas' ? 'null' : arg(banca)})" class="toque w-full grid grid-cols-[1fr_3.75rem_3.75rem] gap-2 items-center text-left p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-indigo-400">
          <span class="text-xs leading-tight">${esc(t)}<span class="block text-[10px] text-slate-500">${esc(MATERIAS[m] ? MATERIAS[m].nome : m)} · ${x.n} ${x.n === 1 ? 'questão' : 'questões'}</span></span>
          <span class="rounded-md py-1.5 text-center text-xs font-bold ${corPeso(x.p)}">${pp(x.p)}</span><span class="text-center text-xs font-extrabold ${corAcerto(x.a)}">${Math.round(x.a * 100)}%</span></button>`; }).join('')}
      </div>
      <p class="text-[11px] text-slate-500">Primeiro vem o que mais cai e você mais erra. Toque num tópico para treinar.</p>`) : '')
    + (nunca.length ? cartao(`${titulo(`Tópicos que ${banca === 'todas' ? 'as bancas cobram' : 'a ' + esc(banca) + ' cobra'} e você quase não treinou`)}
      <div class="flex flex-wrap gap-2">${nunca.map(k => { const { m, t } = partes(k); return `<button onclick="treinarDoMapa('${m}', ${arg(t)}, ${banca === 'todas' ? 'null' : arg(banca)})" class="toque px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-left">${esc(t)} <span class="opacity-60">${pp(peso[k])}${meu[k] ? ` · fez ${meu[k].n}` : ''}</span></button>`; }).join('')}</div>`) : '')
    + (alvo.length ? `<button onclick='treinarPontosFracos(${attr(JSON.stringify(alvo))}, ${attr(JSON.stringify(banca === "todas" ? null : banca))})' class="${BOTAO} w-full py-3 text-sm"><i data-lucide="zap" class="w-4 h-4"></i> Treinar o que mais vale pontos</button>` : '')
    + cartao(`${titulo('Seu acerto por banca')}${Object.entries(porBanca).sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([b, s]) => { const p = Math.round(s.a / s.n * 100); return `<div><div class="flex justify-between text-xs font-bold mb-1"><span>${esc(b)}</span><span>${p}% <span class="font-normal text-slate-500">· ${s.n}</span></span></div><div class="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full rounded-full bg-indigo-600 dark:bg-yellow-400" style="width:${p}%"></div></div></div>`; }).join('') || '<p class="text-xs text-slate-500">As questões que você respondeu não têm banca informada.</p>'}`)
    + '<p class="text-[11px] text-slate-500">O peso de cada tópico vem das questões do nosso banco (os mesmos números de "O que mais cai na prova"), não de todas as provas do país.</p>';
}
function treinarPontosFracos(topicos, banca) {
  aplicarFiltrosCaderno({ ...filtroVazio(), topicos, bancas: banca ? [banca] : [] }, 'todas');
}
