// =====================================================================
// LOGIN — contas próprias do Ensino Plus Concursos (separadas dos outros sistemas Ensino Plus).
// A API cuida de tudo (api/contas.py). A página guarda só o código da sessão neste navegador.
// =====================================================================
const CHAVE_SESSAO = 'concursos-sessao';

// Se o login é obrigatório vem da administração (Textos da página > Acesso). null = ainda não sabemos.
let loginObrigatorio = null;
function aplicarRegraDeLogin() {
  if (loginObrigatorio === null) return;
  if (modoLogin === 'nova' || modoLogin === 'confirmando') return;   // telas abertas por link do e-mail
  if (loginObrigatorio && !usuario) { if (!document.getElementById('tela-login')) { modoLogin = 'entrar'; telaLogin(); } }
  else esconderLogin();
  if (!loginObrigatorio && typeof iniciarConteudo === 'function') iniciarConteudo();
}
let usuario = null;
let ehAdmin = false;
let tokenAtual = null;
var perfil = null; // preenchido por perfil.js
let modoLogin = 'entrar'; // entrar | criar | recuperar | reenviar | nova (nova senha, pelo link do e-mail) | confirmando
let linkNovaSenha = null;

async function apiConta(caminho, corpo) {
  const h = { 'Content-Type': 'application/json' };
  if (tokenAtual) h.Authorization = 'Bearer ' + tokenAtual;
  let r;
  try { r = await fetch(API + '/conta' + caminho, { method: corpo === undefined ? 'GET' : 'POST', headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) }); }
  catch (e) { throw new Error('Sem conexão. Verifique sua internet e tente de novo.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(typeof d.detail === 'string' ? d.detail : 'Confira os dados e tente de novo.'); e.status = r.status; throw e; }
  return d;
}

// ---------- Logo, data e frase do dia (tela de entrada) ----------
function LOGO_SVG(cls, marcaDagua, sobreAzul) {
  const e = marcaDagua ? 'fill-indigo-500' : sobreAzul ? 'fill-white dark:fill-indigo-400' : 'fill-indigo-600 dark:fill-indigo-400';
  const d = marcaDagua ? 'fill-indigo-500' : sobreAzul ? 'fill-indigo-200 dark:fill-indigo-300' : 'fill-indigo-400 dark:fill-indigo-300';
  return `<svg viewBox="0 0 64 64" class="${cls} shrink-0" aria-hidden="true"><path class="${e}" d="M3 22C13 15.5 23.5 16.5 30 23V58C23.5 52 13 51 3 56Z"/><path class="${d}" d="M61 22C51 15.5 40.5 16.5 34 23V58C40.5 52 51 51 61 56Z"/>${marcaDagua ? '' : '<path d="M39 8H53V47L46 40.5L39 47Z" fill="#facc15"/><rect x="44" y="14" width="4" height="14" rx="1.4" fill="#1d3fd6"/><rect x="39" y="19" width="14" height="4" rx="1.4" fill="#1d3fd6"/>'}</svg>`;
}
function hojePorExtenso() {
  const t = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const FRASES_DO_DIA = [
  'A aprovação não vem de um dia de estudo, vem de vários dias seguidos.',
  'Cada questão resolvida hoje é uma a menos para errar na prova.',
  'Constância vence talento quando o talento não aparece para estudar.',
  'Você não precisa estudar tudo hoje. Precisa estudar hoje.',
  'O edital é grande, mas ele é vencido um tópico de cada vez.',
  'Errar no treino é o jeito mais barato de acertar na prova.',
  'Quem revisa lembra. Quem só lê esquece.',
  'A vaga é de quem chega à prova mais preparado, não de quem começou primeiro.',
  'Disciplina é fazer o que precisa ser feito, mesmo nos dias sem vontade.',
  'Uma hora bem estudada vale mais que três horas distraídas.',
  'Seu futuro cargo agradece cada página de hoje.',
  'Estudar cansa. Ficar parado no mesmo lugar cansa mais.',
  'Pequenos avanços diários viram grandes resultados no dia da prova.',
  'Não compare seu começo com a reta final de outra pessoa.',
  'Quem entende a lógica da banca erra menos nas pegadinhas.',
  'Hoje é um ótimo dia para revisar o que você achou que já sabia.',
  'O cansaço passa. A aprovação fica.',
  'Foque no próximo tópico, não na lista inteira.',
  'Cada súmula que você domina é ponto garantido.',
  'A prova não mede só o que você sabe, mede o quanto você treinou.',
  'Faça hoje o estudo que o seu eu de amanhã vai agradecer.',
  'Não espere motivação: comece, e ela aparece no caminho.',
  'Estudo sem revisão é como encher um balde furado.',
  'A diferença entre o aprovado e o quase aprovado está na constância.',
  'Seu ritmo é seu. O importante é não parar.',
  'Respire, organize o dia e vença uma matéria por vez.',
  'Toda grande aprovação começou com alguém que não desistiu.',
  'Questão errada no treino é aprendizado. Na prova, é ponto perdido.',
  'Acredite no processo: ele funciona para quem continua.',
  'Mais um dia de estudo é mais um passo até a posse.',
  'O resultado é a soma de pequenos esforços repetidos todos os dias.'
];
function fraseDoDia() {
  const hoje = new Date(); const inicio = new Date(hoje.getFullYear(), 0, 0);
  return FRASES_DO_DIA[Math.floor((hoje - inicio) / 86400000) % FRASES_DO_DIA.length];
}

// ---------- TELA DE APRESENTAÇÃO (entrar e criar conta) ----------
// Quem ainda não entrou vê o produto: o que tem, como funciona, preços e dúvidas, com o formulário no topo.
function irParaFormulario(m) {
  trocarModo(m);
  const el = document.getElementById('tela-login'); if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { const c = document.getElementById(m === 'criar' ? 'login-nome' : 'login-email'); if (c) c.focus({ preventScroll: true }); }, 350);
}
// ---------- Concurso em destaque na página de entrada ----------
// Para trocar o destaque, mude o número (id do concurso no painel). Some sozinho depois da data da prova.
const CONCURSO_DESTAQUE = 61;   // TRT da 23ª Região (MT)
let destaque = null, destaquePedido = false;
function htmlDestaque() {
  const c = destaque; if (!c) return '';
  const data = d => d.slice(0, 10).split('-').reverse().join('/');
  const hojeIso = new Date().toLocaleDateString('en-CA');
  if (c.prova_data && c.prova_data.slice(0, 10) < hojeIso) return '';
  const encerrou = c.inscricoes_fim && c.inscricoes_fim.slice(0, 10) < hojeIso;
  const faltam = d => Math.round((Date.parse(d.slice(0, 10)) - Date.parse(hojeIso)) / 86400000);
  const emDias = n => n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`;
  const ini = c.inscricoes_inicio, fim = c.inscricoes_fim;
  const chamada = encerrou ? (c.prova_data ? `A prova é ${emDias(faltam(c.prova_data))}` : '')
    : ini && ini.slice(0, 10) > hojeIso ? `Inscrições abrem ${emDias(faltam(ini))}`
    : fim ? `Inscrições abertas: encerram ${emDias(faltam(fim))}` : '';
  const maior = (c.cargos || []).map(g => String(g.salario || '')).filter(t => t.startsWith('R$'))
    .sort((x, y) => Number(y.replace(/\D/g, '')) - Number(x.replace(/\D/g, '')))[0];
  const numeros = [
    maior ? `Salários de até <strong>${esc(maior)}</strong>` : '',
    ini && fim ? (encerrou ? 'Inscrições encerradas' : `Inscrições de <strong>${data(ini).slice(0, 5)} a ${data(fim).slice(0, 5)}</strong>`) : '',
    c.prova_data ? `Prova em <strong>${data(c.prova_data)}</strong>` : ''
  ].filter(Boolean).map(t => `<span>${t}</span>`).join('');
  const soReserva = (c.cargos || []).length > 0 && c.cargos.every(g => /cadastro de reserva/i.test(g.vagas || ''));
  const local = [c.banca ? 'Banca ' + esc(c.banca) : '', esc(c.cidades || ''), soReserva ? 'Cadastro de reserva' : ''].filter(Boolean).join(' · ');
  // Cartão amarelo no alto da página: chama atenção sem empurrar o resto para fora da tela.
  return `<div class="rounded-2xl bg-yellow-400 text-indigo-950 p-5 shadow-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
      <div class="min-w-0">
        <p class="flex flex-wrap items-center gap-3 text-[11px] font-bold uppercase tracking-wider">
          <span class="px-2.5 py-1 rounded-full bg-indigo-600 text-white">Concurso em destaque</span>${chamada ? `<span>${chamada}</span>` : ''}</p>
        <h2 class="text-2xl font-extrabold tracking-tight leading-tight mt-2">${esc(c.orgao)}</h2>
        <p class="text-xs font-bold mt-1">${local}</p>
        <p class="flex flex-wrap gap-3 text-sm mt-2">${numeros}</p>
      </div>
      <div class="flex flex-wrap items-center gap-4 shrink-0">
        <button type="button" onclick="irParaFormulario('criar')" class="toque px-4 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">Quero estudar para este concurso</button>
        ${c.edital_url ? `<a href="${esc(c.edital_url).replace(/"/g, '&quot;')}" target="_blank" rel="noopener" class="text-xs font-bold underline">Ver edital oficial</a>` : ''}
      </div>
    </div>`;
}
async function carregarDestaque() {
  if (destaquePedido) return;
  destaquePedido = true;
  try {
    const d = await (await fetch(API + '/concursos')).json();
    destaque = (d.concursos || []).find(x => x.id === CONCURSO_DESTAQUE) || null;
  } catch (e) { destaquePedido = false; return; }
  const el = document.getElementById('ap-destaque'); if (el) el.innerHTML = htmlDestaque();
}

function telaApresentacao(form) {
  carregarDestaque();
  const teste = cobrancaAtiva && diasDeTeste ? `${diasDeTeste} ${diasDeTeste === 1 ? 'dia' : 'dias'}` : '';
  const noCartao = cobrancaAtiva && diasNoCartaoDoSite ? `${diasNoCartaoDoSite} dias grátis no plano mensal cadastrando o cartão` : '';
  const real = v => (typeof brl === 'function' ? brl(v) : 'R$ ' + Number(v).toFixed(2).replace('.', ','));
  const aba = (m, t) => `<button type="button" onclick="trocarModo('${m}')" class="flex-1 py-2 rounded-lg text-xs font-bold ${modoLogin === m ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'}">${t}</button>`;
  const recurso = (icone, cor, titulo, texto) => `<div class="${CARTAO} !p-5">
      <span class="w-10 h-10 rounded-xl flex items-center justify-center ${cor}"><i data-lucide="${icone}" class="w-5 h-5"></i></span>
      <h3 class="text-sm font-bold mt-3">${titulo}</h3>
      <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1">${texto}</p>
    </div>`;
  const passo = (n, titulo, texto) => `<div class="relative ${CARTAO} !p-5">
      <span class="w-9 h-9 rounded-full bg-yellow-400 text-indigo-950 font-extrabold flex items-center justify-center">${n}</span>
      <h3 class="text-sm font-bold mt-3">${titulo}</h3>
      <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-1">${texto}</p>
    </div>`;
  const duvida = (p, r) => `<details class="${CARTAO} !p-0 group">
      <summary class="cursor-pointer list-none p-4 flex items-center justify-between gap-3 text-sm font-bold">${p}<i data-lucide="chevron-down" class="w-4 h-4 shrink-0 transition-transform group-open:rotate-180"></i></summary>
      <p class="px-4 pb-4 -mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">${r}</p>
    </details>`;
  const m = PLANOS.mensal && PLANOS.mensal.preco, a = PLANOS.anual && PLANOS.anual.preco, par = (PLANOS.anual && PLANOS.anual.parcelas) || 12;
  const planos = cobrancaAtiva && m && a ? `
    <section id="ap-planos" class="max-w-6xl mx-auto px-5 py-14">
      <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300 text-center">Planos</p>
      <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-center mt-1">Preço de um lanche por mês</h2>
      <p class="text-sm text-slate-600 dark:text-slate-400 text-center mt-2">${teste ? `Comece com ${teste} grátis, sem cartão. ` : ''}Os dois planos dão o mesmo acesso.</p>
      <div class="grid sm:grid-cols-2 gap-6 max-w-3xl mx-auto mt-8">
        <div class="${CARTAO} flex flex-col gap-4">
          <h3 class="font-bold text-sm uppercase tracking-wider text-slate-500">Mensal</h3>
          <p><strong class="text-4xl font-extrabold">${real(m)}</strong><span class="text-sm text-slate-500"> por mês</span></p>
          <p class="text-sm text-slate-600 dark:text-slate-400">Sem compromisso: cancele quando quiser.</p>
          ${noCartao ? `<p class="text-sm font-bold text-emerald-700 dark:text-emerald-400">${noCartao}.</p>` : ''}
          <button onclick="irParaFormulario('criar')" class="${BOTAO2} w-full mt-auto">${teste ? 'Testar grátis' : 'Criar conta'}</button>
        </div>
        <div class="${CARTAO} flex flex-col gap-4 relative ring-2 ring-yellow-400">
          <span class="absolute -top-3 left-5 px-2.5 py-0.5 rounded-full bg-yellow-400 text-indigo-950 text-[10px] font-bold uppercase tracking-wider">Melhor valor</span>
          <h3 class="font-bold text-sm uppercase tracking-wider text-slate-500">Anual</h3>
          <p><strong class="text-4xl font-extrabold">${real(a)}</strong><span class="text-sm text-slate-500"> por ano</span></p>
          <p class="text-sm text-slate-600 dark:text-slate-400">${m * 12 > a ? `<strong class="text-emerald-700 dark:text-emerald-400">Economize ${real(m * 12 - a)} por ano.</strong> ` : ''}${par > 1 ? `Ou até ${par}x de ${real(a / par)} no cartão.` : ''}</p>
          <button onclick="irParaFormulario('criar')" class="${BOTAO} w-full mt-auto">${teste ? 'Testar grátis' : 'Criar conta'}</button>
        </div>
      </div>
    </section>` : '';
  // Os planos aparecem também logo abaixo do topo azul, antes dos recursos (cópia sem id: o menu "Planos" leva à seção de baixo).
  const planosTopo = planos.replace('id="ap-planos" ', '');
  return `
  <header class="sticky top-0 z-10 bg-indigo-600/95 dark:bg-slate-950/90 backdrop-blur-md border-b border-indigo-700 dark:border-slate-800">
    <div class="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5">${LOGO_SVG('w-9 h-9', false, true)}
        <div><span class="font-extrabold text-sm block leading-tight text-white">Ensino Plus</span><span class="text-[10px] tracking-[.2em] text-yellow-300 font-bold">CONCURSOS</span></div>
      </div>
      <nav class="hidden md:flex items-center gap-6 text-xs font-semibold text-indigo-100">
        <a href="#ap-recursos" class="hover:text-white">Recursos</a><a href="#ap-como" class="hover:text-white">Como funciona</a><a href="#ap-claude" class="hover:text-white">Estudar com IA</a>${planos ? '<a href="#ap-planos" class="hover:text-white">Planos</a>' : ''}<a href="#ap-duvidas" class="hover:text-white">Dúvidas</a>
      </nav>
      <div class="flex items-center gap-2">
        <button onclick="irParaFormulario('entrar')" class="toque px-3 py-2 rounded-xl text-xs font-bold text-white hover:bg-white/15">Entrar</button>
        <button onclick="irParaFormulario('criar')" class="toque px-3 py-2 rounded-xl text-xs font-bold bg-yellow-400 hover:bg-yellow-300 text-indigo-950">${teste ? 'Teste grátis' : 'Criar conta'}</button>
      </div>
    </div>
  </header>

  <section class="relative overflow-hidden bg-indigo-600 dark:bg-indigo-900 text-white">
    <div aria-hidden="true" class="absolute inset-0 opacity-20" style="background-image:linear-gradient(rgba(255,255,255,.12) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.12) 1px,transparent 1px);background-size:32px 32px"></div>
    <div aria-hidden="true" class="absolute -left-24 -top-24 w-96 h-96 rounded-full bg-yellow-400/25 blur-3xl"></div>
    <div class="relative max-w-6xl mx-auto px-5 py-12 lg:py-16 grid lg:grid-cols-[1.15fr_1fr] gap-10 items-center">
      <div id="ap-destaque" class="lg:col-span-2 empty:hidden">${htmlDestaque()}</div>
      <div>
        <span class="inline-block text-[11px] font-bold uppercase tracking-wider bg-white/15 px-3 py-1 rounded-full">TRT • TST • MPT • Auditoria-Fiscal do Trabalho</span>
        <h1 class="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] mt-5">Seu plano de estudos para concursos, <span class="text-yellow-300">pronto para cada dia</span>.</h1>
        <p class="text-base text-indigo-100 mt-4 max-w-xl">Questões, flashcards, edital verticalizado e um cronograma que diz o que estudar hoje. Tudo num só lugar, no computador ou no celular.</p>
        <ul class="mt-6 space-y-2.5 text-sm">
          ${['Mais de 24 mil questões de concursos', 'Cronograma montado a partir da data da sua prova', 'Seu progresso salvo na conta, em qualquer aparelho'].map(t => `<li class="flex items-center gap-2.5"><span class="w-5 h-5 rounded-full bg-yellow-400 text-indigo-950 flex items-center justify-center shrink-0"><i data-lucide="check" class="w-3.5 h-3.5"></i></span>${t}</li>`).join('')}
        </ul>
        <a href="#ap-claude" class="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 border border-white/60 text-sm font-bold text-white"><i data-lucide="message-circle" class="w-4 h-4"></i> Estude conversando com o Claude ou outra IA</a>
        ${teste ? `<p class="mt-6 text-sm font-bold text-yellow-300">Teste grátis por ${teste}, sem cartão.</p>` : ''}
        ${noCartao ? `<p class="mt-2 text-sm font-bold text-yellow-300">Ou ${noCartao}: a primeira cobrança só vem depois.</p>` : ''}
      </div>
      <div class="w-full max-w-md lg:ml-auto text-slate-900 dark:text-slate-100">
        <div class="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl shadow-indigo-950/40 border border-white/60 dark:border-slate-700 space-y-4">
          <div class="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">${aba('entrar', 'Entrar')}${aba('criar', teste ? 'Criar conta grátis' : 'Criar conta')}</div>
          <div><h2 class="text-xl font-extrabold">${modoLogin === 'entrar' ? 'Bem-vindo de volta' : 'Crie sua conta'}</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${modoLogin === 'entrar' ? 'Entre para continuar sua preparação.' : teste ? `Use tudo grátis por ${teste}. Não pedimos cartão.` : 'Leva menos de um minuto.'}</p></div>
          ${form}
        </div>
      </div>
    </div>
  </section>

  ${planosTopo}
  <section id="ap-recursos" class="max-w-6xl mx-auto px-5 py-14 scroll-mt-16">
    <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300 text-center">Recursos</p>
    <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-center mt-1">Tudo o que você precisa num só lugar</h2>
    <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-8">
      ${recurso('check-square', 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300', 'Caderno de Questões', 'Questões da sua área e das matérias básicas, com cartão de respostas e comentários dos alunos.')}
      ${recurso('calendar-days', 'bg-yellow-100 text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-300', 'Cronograma e estudo do dia', 'Informe a data da prova e o tempo que tem. Todo dia o site mostra o que estudar.')}
      ${recurso('layers', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300', 'Flashcards de revisão', 'Cartões que voltam na hora certa, para você não esquecer o que já estudou.')}
      ${recurso('list-checks', 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300', 'Edital verticalizado', 'Checklist das matérias e tópicos da sua área, com a porcentagem já estudada.')}
      ${recurso('activity', 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300', 'Pontos fracos', 'Seu aproveitamento por matéria e um atalho para treinar o que está mais fraco.')}
      ${recurso('pen-line', 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300', 'Redação e discursiva', 'Folha pautada com contador de linhas e roteiro de autoavaliação pelos critérios das bancas.')}
    </div>
  </section>

  <section id="ap-diferenciais" class="max-w-6xl mx-auto px-5 pb-14 scroll-mt-16">
    <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300 text-center">Diferenciais</p>
    <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-center mt-1">Por que escolher o Ensino Plus</h2>
    <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-8">
      ${recurso('scale', 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300', 'Feito para o concurso trabalhista', 'Foco em TRT, TST, MPT e Auditoria-Fiscal do Trabalho, com as outras áreas também.')}
      ${recurso('message-circle', 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300', 'Estude conversando com o Claude', 'Conecte sua conta e resolva questões, revise flashcards e veja o estudo de hoje direto na conversa.')}
      ${recurso('calendar-days', 'bg-yellow-100 text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-300', 'Cronograma com o estudo do dia', 'Você diz a data da prova, as bancas e as disciplinas. Todo dia o site mostra o que fazer.')}
      ${recurso('megaphone', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300', 'Editais direto das bancas', 'Datas, vagas, salários e cidades de prova lidos dos editais oficiais, com aviso quando o edital muda.')}
      ${recurso('flame', 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300', 'Saiba o que mais cai', 'Mapa de calor por banca e estatísticas do seu acerto por tópico, para estudar o que pesa mais.')}
      ${recurso('wallet', 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300', 'Preço que cabe no bolso', `Preço de um lanche por mês, sem compromisso${teste ? `, e ${teste} grátis para testar, sem cartão` : ''}.`)}
    </div>
  </section>

  <section id="ap-como" class="bg-white/70 dark:bg-slate-900/50 border-y border-slate-200 dark:border-slate-800 scroll-mt-16">
    <div class="max-w-6xl mx-auto px-5 py-14">
      <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300 text-center">Como funciona</p>
      <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-center mt-1">Comece a estudar em 3 passos</h2>
      <div class="grid md:grid-cols-3 gap-4 mt-8">
        ${passo(1, 'Escolha sua área', 'Trabalhista, Administrativa, Bancária, Saúde e outras. A sala mostra só as matérias que caem no seu concurso.')}
        ${passo(2, 'Monte seu cronograma', 'Diga a data da prova, as horas por dia e os dias da semana. O site distribui as matérias para você.')}
        ${passo(3, 'Siga o estudo de hoje', 'Questões, flashcards e um tópico do edital por dia. Você acompanha a evolução no desempenho.')}
      </div>
    </div>
  </section>

  <section class="max-w-4xl mx-auto px-5 py-14 text-center">
    <p class="text-xs font-semibold text-indigo-600 dark:text-yellow-300 flex items-center justify-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-yellow-400"></span>Frase do dia · ${hojePorExtenso()}</p>
    <blockquote class="text-2xl sm:text-3xl font-extrabold leading-snug tracking-tight mt-3"><span class="text-yellow-500">“</span>${esc(fraseDoDia())}<span class="text-yellow-500">”</span></blockquote>
  </section>

  ${secaoClaude()}

  ${planos}

  <section id="ap-duvidas" class="max-w-3xl mx-auto px-5 py-14 scroll-mt-16">
    <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300 text-center">Dúvidas</p>
    <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight text-center mt-1">Perguntas frequentes</h2>
    <div class="space-y-3 mt-8">
      ${teste ? duvida('Preciso de cartão para testar?', `Não. Ao criar a conta você usa tudo grátis por ${teste}. Depois, se gostar, escolhe um plano.${noCartao ? ` Se preferir, há ${noCartao}: a primeira cobrança só vem depois, e cancelando antes você não paga.` : ''}`) : ''}
      ${duvida('Para quais concursos serve?', 'Para concursos de várias áreas: Trabalhista (TRT, TST, MPT), Administrativa, Bancária, Fiscal e Controle, Jurídica e Tribunais, Policial, Saúde, Educação e Tecnologia da Informação. As matérias básicas (Português, Raciocínio Lógico, Informática e outras) valem para todas.')}
      ${duvida('Funciona no celular?', 'Sim. O site funciona no navegador do celular, do tablet e do computador. Você também pode adicionar o atalho na tela inicial do celular.')}
      ${duvida('Posso estudar pelo Claude, ChatGPT ou Gemini?', 'Sim. Conecte sua conta seguindo os passos da seção "Estude conversando com o Claude ou outra IA". O mesmo endereço funciona em qualquer IA que aceite conectores MCP (depende do plano de cada uma). A IA passa questões, revisa flashcards e mostra o estudo de hoje, e tudo fica salvo no seu progresso.')}
      ${duvida('Meu progresso fica salvo?', 'Sim. Questões respondidas, flashcards, edital e cronograma ficam salvos na sua conta e aparecem em qualquer aparelho em que você entrar.')}
      ${cobrancaAtiva ? duvida('Posso cancelar?', 'Sim. Você pode cancelar a renovação quando quiser e desistir da compra em até 7 dias, com devolução do valor.') : ''}
    </div>
  </section>

  <section class="max-w-6xl mx-auto px-5 pb-14">
    <div class="rounded-2xl bg-yellow-400 text-indigo-950 p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
      <div><h2 class="text-2xl font-extrabold tracking-tight">Sua aprovação começa na próxima questão.</h2>
        <p class="text-sm text-indigo-900 mt-1">${teste ? `Crie sua conta e teste grátis por ${teste}.` : 'Crie sua conta e comece hoje.'}</p></div>
      <button onclick="irParaFormulario('criar')" class="toque shrink-0 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm inline-flex items-center gap-2">Começar agora <i data-lucide="arrow-right" class="w-4 h-4"></i></button>
    </div>
  </section>

  <footer class="border-t border-slate-200 dark:border-slate-800 py-6 text-center text-[11px] text-slate-500">© ${new Date().getFullYear()} Ensino Plus Concursos</footer>`;
}

function telaLogin(msg, tipo) {
  let el = document.getElementById('tela-login');
  if (!el) { el = document.createElement('div'); el.id = 'tela-login'; document.body.appendChild(el); }
  const titulo = { entrar: 'Entrar', criar: 'Criar conta', recuperar: 'Recuperar senha', reenviar: 'Reenviar confirmação', nova: 'Criar nova senha', confirmando: 'Confirmando seu e-mail' }[modoLogin];
  const subtitulo = {
    recuperar: 'Enviaremos um link para você criar uma nova senha.',
    reenviar: 'Enviaremos de novo o link para confirmar seu e-mail.',
    nova: 'Escolha uma nova senha para sua conta.',
    confirmando: 'Só um instante...'
  }[modoLogin] || (cobrancaAtiva && diasDeTeste ? `Crie sua conta e use tudo grátis por ${diasDeTeste} ${diasDeTeste === 1 ? 'dia' : 'dias'}, sem cartão.` : 'Entre ou crie sua conta para estudar.');
  const aviso = msg ? `<p class="text-xs p-3 rounded-xl ${tipo === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'}">${esc(msg)}</p>` : '';
  const campo = 'w-full px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
  const rotulo = (texto, extra = '') => `<div class="flex justify-between items-baseline text-xs font-semibold text-slate-700 dark:text-slate-300 -mb-2">${texto}${extra}</div>`;
  const so_email = modoLogin === 'recuperar' || modoLogin === 'reenviar';
  let corpo;
  if (modoLogin === 'confirmando') corpo = '';
  else if (modoLogin === 'nova') corpo = `
    <input id="login-senha" type="password" required minlength="6" placeholder="Nova senha (mínimo 6 caracteres)" class="${campo}" autocomplete="new-password">
    <input id="login-senha2" type="password" required minlength="6" placeholder="Repita a nova senha" class="${campo}" autocomplete="new-password">
    <button id="login-botao" class="${BOTAO} w-full">Salvar nova senha</button>`;
  else corpo = `
    ${modoLogin === 'criar' ? `${rotulo('Seu nome')}<input id="login-nome" required minlength="2" maxlength="120" placeholder="Seu nome" class="${campo}" autocomplete="name">` : ''}
    ${rotulo('E-mail')}
    <input id="login-email" type="email" required placeholder="voce@email.com" class="${campo}" autocomplete="email">
    ${so_email ? '' : `${rotulo('Senha', modoLogin === 'entrar' ? '<button type="button" onclick="trocarModo(\'recuperar\')" class="text-indigo-600 dark:text-yellow-300 font-semibold">Esqueceu a senha?</button>' : '')}<input id="login-senha" type="password" required minlength="6" placeholder="${modoLogin === 'criar' ? 'Crie uma senha (mínimo 6 caracteres)' : 'Senha'}" class="${campo}" autocomplete="${modoLogin === 'criar' ? 'new-password' : 'current-password'}">`}
    <button id="login-botao" class="${BOTAO} w-full">${{ entrar: 'Entrar', criar: 'Criar conta', recuperar: 'Enviar link', reenviar: 'Reenviar link' }[modoLogin]}</button>
    <div class="links-login flex justify-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
      ${modoLogin === 'entrar'
        ? `<span class="text-slate-500 font-normal">Ainda não tem conta?</span><button type="button" onclick="trocarModo('criar')" class="text-indigo-600 dark:text-yellow-300">Criar conta</button>`
        : `<button type="button" onclick="trocarModo('entrar')">Voltar para entrar</button>`}
    </div>
    ${loginObrigatorio === false ? `<button type="button" onclick="esconderLogin()" class="toque w-full text-xs font-semibold text-slate-500 hover:text-slate-700">Continuar sem conta</button>` : ''}`;
  el.className = 'fixed inset-0 z-[100] fundo overflow-y-auto';
  document.documentElement.classList.add('overflow-hidden');   // só a tela de entrar rola, não a página de trás
  if (modoLogin === 'entrar' || modoLogin === 'criar') {
    el.innerHTML = telaApresentacao(`<form onsubmit="enviarLogin(event)" class="space-y-4">${aviso}${corpo}</form>`);
    if (window.lucide) lucide.createIcons();
    return;
  }
  el.innerHTML = `
  <div aria-hidden="true" class="pointer-events-none fixed -right-24 top-1/2 -translate-y-1/2 w-[34rem] h-[34rem] opacity-[.06] dark:opacity-[.07] hidden lg:block">${LOGO_SVG('w-full h-full', true)}</div>
  <div class="relative min-h-full max-w-6xl mx-auto px-5 py-10 grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
    <div class="w-full max-w-md mx-auto lg:mx-0">
      <div class="flex items-center gap-2.5 mb-8">${LOGO_SVG('w-11 h-11')}
        <div><span class="font-extrabold text-base block leading-tight">Ensino Plus</span><span class="text-[10px] tracking-[.25em] text-indigo-600 dark:text-yellow-300 font-bold">CONCURSOS</span></div>
      </div>
      <h1 class="text-3xl sm:text-4xl font-extrabold tracking-tight">${modoLogin === 'entrar' ? 'Bem-vindo de volta' : titulo}</h1>
      <p class="text-sm text-slate-600 dark:text-slate-400 mt-2 mb-6">${modoLogin === 'entrar' ? 'Entre para continuar sua preparação.' : subtitulo}</p>
      <form onsubmit="enviarLogin(event)" class="${CARTAO} !p-6 space-y-4">
        ${aviso}
        ${corpo}
      </form>
      ${modoLogin === 'entrar' || modoLogin === 'criar' ? `<p class="text-xs text-slate-500 mt-4">Concursos trabalhistas, administrativos, bancários, fiscais, da saúde e de outras áreas.${modoLogin === 'entrar' && cobrancaAtiva && diasDeTeste ? ` ${subtitulo}` : ''}</p>` : ''}
    </div>
    <div class="w-full max-w-md mx-auto lg:mx-0">
      <p class="text-xs font-semibold text-indigo-600 dark:text-yellow-300 flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-yellow-400"></span>${hojePorExtenso()}</p>
      <p class="text-xs text-slate-500 mt-6 mb-2">Frase do dia</p>
      <blockquote class="text-2xl sm:text-3xl font-extrabold leading-snug tracking-tight"><span class="text-yellow-500">“</span>${esc(fraseDoDia())}<span class="text-yellow-500">”</span></blockquote>
      <div class="${CARTAO} !p-4 mt-8 flex gap-3 items-start">
        <span class="w-9 h-9 rounded-xl bg-yellow-100 dark:bg-yellow-400/15 text-indigo-700 dark:text-yellow-300 flex items-center justify-center shrink-0"><i data-lucide="target" class="w-4 h-4"></i></span>
        <div><p class="text-sm font-bold">Missão de hoje</p><p class="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">Resolva algumas questões, revise seus flashcards e marque no edital o que você estudou. Um pouco todo dia vale mais que muito de uma vez.</p></div>
      </div>
    </div>
  </div>
  <p class="relative text-center text-[11px] text-slate-500 pb-6">© ${new Date().getFullYear()} Ensino Plus Concursos</p>`;
  if (window.lucide) lucide.createIcons();
}
function trocarModo(m, msg, tipo) { modoLogin = m; telaLogin(msg, tipo); }
function esconderLogin() { const el = document.getElementById('tela-login'); if (el) el.remove(); document.documentElement.classList.remove('overflow-hidden'); }
function traduzErro(e) { return (e && e.message) || 'Não foi possível concluir. Tente de novo.'; }

async function enviarLogin(ev) {
  ev.preventDefault();
  const valor = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  const email = valor('login-email').trim(), senha = valor('login-senha');
  const botao = document.getElementById('login-botao');
  if (modoLogin === 'nova' && senha !== valor('login-senha2')) { telaLogin('As duas senhas não são iguais.'); return; }
  if (botao) { botao.disabled = true; botao.textContent = 'Aguarde...'; }
  try {
    if (modoLogin === 'entrar') {
      definirSessao(await apiConta('/entrar', { email, senha }));
    } else if (modoLogin === 'criar') {
      await apiConta('/criar', { nome: valor('login-nome').trim(), email, senha });
      trocarModo('entrar', `Conta criada! Enviamos o link de confirmação para ${email}. Abra o e-mail e clique no botão para confirmar. Não chegou em alguns minutos? Confira a caixa de spam ou peça outro link.`, 'ok');
      const campo = document.getElementById('login-email'); if (campo) campo.value = email;
      const div = document.querySelector('#tela-login form > div:last-child');
      if (div) div.insertAdjacentHTML('beforeend', `<button type="button" onclick="trocarModo('reenviar')">Reenviar confirmação</button>`);
    } else if (modoLogin === 'recuperar') {
      await apiConta('/recuperar', { email });
      trocarModo('entrar', 'Se este e-mail tiver conta, o link para criar uma nova senha chega em instantes. Confira também o spam.', 'ok');
    } else if (modoLogin === 'reenviar') {
      await apiConta('/reenviar-confirmacao', { email });
      trocarModo('entrar', 'Se a conta ainda não estiver confirmada, o link chega em instantes. Confira também o spam.', 'ok');
    } else if (modoLogin === 'nova') {
      const r = await apiConta('/nova-senha', { token: linkNovaSenha, senha });
      linkNovaSenha = null; modoLogin = 'entrar';
      definirSessao(r);
      if (typeof avisoPerfil === 'function') avisoPerfil('Senha alterada. Você já está dentro da sua conta.');
    }
  } catch (e) {
    if (e.status === 403 && modoLogin === 'entrar') {
      telaLogin(e.message);
      const div = document.querySelector('#tela-login form > div:last-child');
      if (div) div.insertAdjacentHTML('beforeend', `<button type="button" onclick="trocarModo('reenviar')">Reenviar confirmação</button>`);
    } else telaLogin(traduzErro(e));
  }
}
async function sair() {
  try { await apiConta('/sair', {}); } catch (e) {}
  definirSessao(null);
}

function mostrarUsuario() {
  const el = document.getElementById('usuario-area');
  if (!el) return;
  if (!usuario) {
    ehAdmin = false;
    // Com o login opcional, a pessoa pode estudar sem conta; o botão leva à tela de entrar/criar conta.
    el.innerHTML = `<button onclick="trocarModo('entrar')" class="px-3 py-2 rounded-xl text-xs font-bold bg-yellow-400 hover:bg-yellow-300 text-indigo-950 inline-flex items-center gap-1.5"><i data-lucide="log-in" class="w-4 h-4"></i>Entrar</button>`;
    icones(); return;
  }
  const nome = (perfil && perfil.nome) || usuario.nome || usuario.email;
  el.innerHTML = (ehAdmin ? `<a href="admin.html" title="Área administrativa" class="px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">Admin</a>` : '') +
    `<button onclick="abrir('perfil')" title="Meu perfil" class="flex items-center gap-2 rounded-full hover:opacity-80">${typeof avatar === 'function' ? avatar('p') : ''}<span class="hidden text-xs font-semibold text-white dark:text-slate-300 max-w-[140px] truncate">${esc(nome)}</span></button>
    <button onclick="sair()" title="Sair da conta" class="p-2 rounded-xl bg-white/15 dark:bg-slate-800 border border-white/25 dark:border-slate-700 text-white dark:text-slate-300 hover:bg-white/25 dark:hover:bg-slate-700"><i data-lucide="log-out" class="w-4 h-4"></i></button>`;
  icones();
}

// Entrada ou saída da conta. `sessao` = { token, usuario } devolvido pela API, ou null para sair.
function definirSessao(sessao) {
  tokenAtual = sessao ? sessao.token : null;
  usuario = sessao ? sessao.usuario : null;
  try { if (tokenAtual) localStorage.setItem(CHAVE_SESSAO, tokenAtual); else localStorage.removeItem(CHAVE_SESSAO); } catch (e) {}
  if (!usuario) {
    perfil = null; if (typeof lembreteInfo !== 'undefined') lembreteInfo = null; if (typeof acomp !== 'undefined') acomp.ids = null; aluno = null; alunoRegistrado = false; conteudoIniciado = false; estadoConteudo = 'carregando';
    definirAcesso(null);
    if (typeof zerarAssinatura === 'function') zerarAssinatura();
    if (typeof pararSincronizacao === 'function') pararSincronizacao();
  } else {
    if (modoLogin !== 'nova') modoLogin = 'entrar';
    esconderLogin();
    if (typeof iniciarConteudo === 'function') iniciarConteudo();
    registrarAluno(tokenAtual);
  }
  aplicarRegraDeLogin();
  mostrarUsuario();
  if (!usuario && loginObrigatorio === false) abrir(estado.modulo);
}

// Na abertura: link de confirmação ou de nova senha vindo do e-mail, ou sessão guardada neste navegador.
async function iniciarLogin() {
  const p = new URLSearchParams(location.search);
  const confirmar = p.get('confirmar'), nova = p.get('nova_senha');
  if (confirmar || nova) history.replaceState(null, '', location.pathname);   // tira o código do endereço
  if (confirmar) {
    modoLogin = 'confirmando'; telaLogin();
    try { const r = await apiConta('/confirmar', { token: confirmar }); modoLogin = 'entrar'; definirSessao(r); }
    catch (e) { trocarModo('entrar', e.message + ' Se você já confirmou, é só entrar.'); }
    return;
  }
  if (nova) { linkNovaSenha = nova; modoLogin = 'nova'; telaLogin(); return; }
  let guardado = null;
  try { guardado = localStorage.getItem(CHAVE_SESSAO); } catch (e) {}
  if (!guardado) { definirSessao(null); return; }
  tokenAtual = guardado;
  try { definirSessao({ token: guardado, usuario: await apiConta('/eu') }); }
  catch (e) { definirSessao(e.status === 401 ? null : { token: guardado, usuario: { email: '' } }); }
}

// Cadastra a pessoa como aluno de concursos (tabela alunos do banco concursos).
let alunoRegistrado = false;
let aluno = null;
async function registrarAluno(token) {
  if (alunoRegistrado) return;
  alunoRegistrado = true;
  try {
    const r = await fetch(API + '/alunos/entrar', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) { definirSessao(null); return; }
    if (!r.ok) throw new Error(r.status);
    aluno = await r.json();
    definirAcesso(aluno.acesso || null);
    if (semAcesso()) abrir(estado.modulo === 'inicio' ? 'planos' : estado.modulo);
    if (typeof sincronizarProgresso === 'function') sincronizarProgresso();
    // Administradores veem o atalho para a área administrativa.
    const adm = await fetch(API + '/admin/eu', { headers: { Authorization: 'Bearer ' + token } });
    ehAdmin = adm.ok;
    mostrarUsuario();
    carregarPerfil();
  } catch (e) {
    alunoRegistrado = false;
    console.warn('Não foi possível registrar o aluno agora:', e.message);
  }
}

iniciarLogin();

// ---------- Estudar com o Claude (conector MCP) ----------
const PASSOS_CLAUDE = [
  'No Claude (site, computador ou celular), abra <b>Configurações</b> e depois <b>Conectores</b>.',
  'Clique em <b>Adicionar conector personalizado</b>, dê o nome <b>Ensino Plus Concursos</b> e cole o endereço abaixo.',
  'Clique em <b>Conectar</b>, entre com o e-mail e a senha do Ensino Plus Concursos e clique em <b>Permitir</b>.',
  'Pronto. Peça ao Claude, por exemplo: <i>"Qual é o meu estudo de hoje?"</i>'
];
const PEDIDOS_CLAUDE = ['Qual é o meu estudo de hoje?', 'Me passa uma questão de Direito do Trabalho', 'Vamos revisar meus flashcards', 'Monte meu cronograma: prova em março, 2 horas por dia, de segunda a sexta', 'Em quais matérias estou mais fraco?'];
function enderecoMcp() { return location.origin + '/mcp'; }
function copiarMcp(botao) {
  const ok = () => { const t = botao.innerHTML; botao.innerHTML = '<i data-lucide="check" class="w-4 h-4"></i> Copiado'; lucide.createIcons(); setTimeout(() => { botao.innerHTML = t; lucide.createIcons(); }, 2000); };
  if (navigator.clipboard) navigator.clipboard.writeText(enderecoMcp()).then(ok, () => prompt('Copie o endereço:', enderecoMcp()));
  else prompt('Copie o endereço:', enderecoMcp());
}
function caixaEnderecoMcp() {
  return `<div class="flex items-stretch gap-2">
    <code class="flex-1 min-w-0 truncate text-xs font-mono px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 select-all">${esc(enderecoMcp())}</code>
    <button type="button" onclick="copiarMcp(this)" class="toque shrink-0 inline-flex items-center gap-1.5 px-3 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-indigo-950 text-xs font-bold"><i data-lucide="copy" class="w-4 h-4"></i> Copiar</button>
  </div>`;
}
function listaPassosClaude(tamanho) {
  return `<ol class="space-y-2.5">${PASSOS_CLAUDE.map((p, i) => `<li class="flex gap-2.5 ${tamanho} text-slate-700 dark:text-slate-300"><span class="w-5 h-5 shrink-0 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[10px]">${i + 1}</span><span>${p}</span></li>`).join('')}</ol>`;
}
// Seção da tela de apresentação.
function secaoClaude() {
  return `<section id="ap-claude" class="max-w-6xl mx-auto px-5 py-14 scroll-mt-16">
    <div class="grid lg:grid-cols-2 gap-8 items-center">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300">Novidade</p>
        <h2 class="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1">Estude conversando com o Claude ou outra IA</h2>
        <p class="text-sm text-slate-600 dark:text-slate-400 mt-3">Conecte sua conta ao Claude, a inteligência artificial da Anthropic. Ele passa questões sem entregar a resposta, explica o seu erro, revisa flashcards com você e monta o cronograma. Tudo fica salvo no seu progresso aqui no site. Também funciona com outras IAs que aceitam conectores MCP, como o ChatGPT e o Gemini.</p>
        <div class="flex flex-wrap gap-2 mt-5">${PEDIDOS_CLAUDE.map(p => `<span class="text-xs px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">“${p}”</span>`).join('')}</div>
      </div>
      <div class="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <h3 class="font-extrabold flex items-center gap-2"><i data-lucide="plug" class="w-5 h-5 text-indigo-600 dark:text-yellow-300"></i> Como conectar</h3>
        ${listaPassosClaude('text-sm')}
        <div><p class="text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5">Endereço do conector</p>${caixaEnderecoMcp()}</div>
        <div class="rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 p-3 text-xs text-slate-700 dark:text-slate-300"><b class="text-indigo-700 dark:text-yellow-300">Usa outra IA?</b> O mesmo endereço funciona em outras IAs que aceitam conectores MCP, como o ChatGPT e o Gemini (depende do plano de cada uma). Procure a opção de adicionar um conector ou servidor MCP, cole o endereço e entre com sua conta do Ensino Plus Concursos.</div>
        <p class="text-[11px] text-slate-500 dark:text-slate-400">É preciso ter conta no Ensino Plus Concursos. O Claude não vê sua senha nem seus dados de pagamento. Os conectores personalizados dependem do plano da sua conta na IA.</p>
      </div>
    </div>
  </section>`;
}
// Cartão da página inicial de quem já entrou.
function cartaoClaude() {
  return `<div id="cartao-ia" class="rounded-2xl p-5 bg-white dark:bg-slate-900 border-2 border-indigo-600 dark:border-indigo-500 shadow-sm space-y-3">
    <div class="flex items-start gap-3">
      <span class="w-10 h-10 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><i data-lucide="message-circle" class="w-5 h-5"></i></span>
      <div class="min-w-0">
        <p class="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-yellow-300">Estude com IA · Conector MCP</p>
        <h3 class="text-base font-extrabold">Estude conversando com o Claude ou outra IA</h3>
        <p class="text-xs text-slate-600 dark:text-slate-400 mt-1">Ele passa questões do nosso banco, explica o seu erro, revisa flashcards e mostra o estudo de hoje. O que você fizer lá aparece aqui.</p>
      </div>
    </div>
    <div class="flex flex-wrap gap-2">${PEDIDOS_CLAUDE.slice(0, 3).map(p => `<span class="text-xs px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900">“${p}”</span>`).join('')}</div>
    ${caixaEnderecoMcp()}
    <details class="group">
      <summary class="cursor-pointer list-none inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-yellow-300">Como conectar <i data-lucide="chevron-down" class="w-4 h-4 transition group-open:rotate-180"></i></summary>
      <div class="space-y-3 mt-3">
        ${listaPassosClaude('text-xs')}
        <p class="text-xs text-slate-600 dark:text-slate-400"><b>Usa outra IA?</b> O mesmo endereço funciona em outras IAs que aceitam conectores MCP, como o ChatGPT e o Gemini (depende do plano de cada uma).</p>
      </div>
    </details>
  </div>`;
}
