// =====================================================================
// PÁGINAS POR CARREIRA (/trt/, /fiscal/, /administrativa/) — para onde os anúncios levam.
// Um modelo só para as três; o que muda de uma para outra está em CARREIRAS.
// Preço, dias de teste, total de questões e concursos abertos vêm da API (administração):
// mudou lá, muda aqui, sem mexer no código.
// O anúncio pode destacar um concurso no topo com ?c=codigo (ex.: /trt/?c=trt-mt).
// =====================================================================
const CARREIRAS = {
  trt: {
    area: 'trabalhista', selo: 'TRT, TST e MPT', nome: 'TRT', banca: 'FCC', img: 'trt',
    titulo: 'Estude para o TRT sabendo <em>o que a banca cobra</em> e o que você erra.',
    texto: 'Cronograma até a sua prova, questões, flashcards e treino de discursiva, com foco na área trabalhista.',
    concursos: [
      { c: 'trt-mt', orgao: 'TRT Mato Grosso', detalhe: 'FCC. Cadastro de reserva para Técnico e Analista, nível superior. Remuneração inicial de R$ 9.776,71 a R$ 16.040,88.', de: '2027-01-11', ate: '2027-02-12', prova: '2027-05-16',
        titulo: 'A prova do <span>TRT-MT</span> é em <em>16&nbsp;de&nbsp;maio</em>. Comece pelo que vale mais.',
        texto: 'São 40 questões específicas com peso 3 e 20 básicas com peso 1. Coloque a data da prova e receba um cronograma até lá.' },
      { c: 'trt-mg', orgao: 'TRT Minas Gerais', detalhe: 'Banca prevista até março de 2027. O último concurso, em 2022, teve 51,9 mil inscritos.', situacao: 'Aguardando edital',
        titulo: 'Comece o <span>TRT-MG</span> <em>antes do edital</em> sair.',
        texto: 'A banca está prevista até março. Adiante Direito do Trabalho e Processo do Trabalho e chegue ao edital com parte da matéria estudada.' },
      { c: 'trt-ba', orgao: 'TRT Bahia', detalhe: 'Comissão do próximo concurso já formada.', situacao: 'Aguardando edital',
        titulo: 'O próximo TRT da Bahia <em>já tem comissão</em>. Saia na frente.',
        texto: 'Estude agora as matérias que se repetem nos concursos de TRT e acompanhe quanto do conteúdo já venceu.' }
    ],
    questoes: [
      { m: 'Direito do Trabalho', e: 'Quem trabalha 5 horas seguidas por dia tem direito a um intervalo de:', a: ['10 minutos', '15 minutos', '30 minutos', '1 hora'], ok: 1, p: 'CLT, art. 71, § 1º: jornada acima de 4 e até 6 horas dá direito a 15 minutos.' },
      { m: 'Processo do Trabalho', e: 'O prazo para o recurso ordinário na Justiça do Trabalho é de:', a: ['5 dias', '8 dias', '10 dias', '15 dias'], ok: 1, p: 'CLT, art. 895: o prazo é de 8 dias.' },
      { m: 'Direito do Trabalho', e: 'Somando os dias proporcionais ao tempo de casa, o aviso prévio chega a no máximo:', a: ['30 dias', '60 dias', '90 dias', '120 dias'], ok: 2, p: 'Lei 12.506/2011: 30 dias, mais 3 por ano trabalhado, até o total de 90.' }
    ],
    terceira: ['discursiva', 'Treine a discursiva', 'Escreva em folha pautada, acompanhe o número de linhas e confira o texto pelos critérios que as bancas usam.'],
    duvida: ['Serve para o TRT do meu estado?', 'Sim. Direito do Trabalho, Processo do Trabalho, Constitucional, Administrativo e Português aparecem nos concursos de TRT. Confira sempre o edital do seu tribunal para ver os tópicos exatos do seu cargo.']
  },
  fiscal: {
    area: 'fiscal', selo: 'Receita Federal e fiscos', nome: 'Fiscal', banca: 'FGV', img: 'fiscal',
    titulo: 'Área fiscal: descubra <em>quais assuntos tiram seus pontos</em> e treine primeiro.',
    texto: 'Tributário, Contabilidade, Auditoria e matérias básicas em um cronograma feito para o seu tempo.',
    concursos: [
      { c: 'receita', orgao: 'Receita Federal', detalhe: 'FGV. 146 vagas de nível superior: 30 para Auditor-Fiscal e 116 para Analista-Tributário. Remuneração inicial de R$ 12.735,99 a R$ 22.921,71.', de: '2026-12-21', ate: '2027-02-04', prova: '2027-03-21', prevista: true,
        titulo: 'Receita Federal: 146 vagas e prova prevista para <em>21&nbsp;de&nbsp;março</em>.',
        texto: 'O tempo é curto. Coloque a data da prova, diga quantas horas tem por dia e siga o estudo de cada dia.' }
    ],
    daApi: { cargo: /auditor[- ]fiscal|fiscal de tribut|fiscal tribut|auditor de tribut/i, fora: /receita federal/i, max: 4 },
    questoes: [
      { m: 'Direito Tributário', e: 'Pelo Código Tributário Nacional, o crédito tributário é constituído pelo:', a: ['fato gerador', 'lançamento', 'pagamento', 'parcelamento'], ok: 1, p: 'CTN, art. 142: compete à autoridade administrativa constituir o crédito tributário pelo lançamento.' },
      { m: 'Direito Tributário', e: 'Qual destes impostos pode ser aumentado e cobrado no mesmo ano?', a: ['Imposto de Renda', 'Imposto de Importação', 'IPTU', 'ITR'], ok: 1, p: 'Constituição, art. 150, § 1º: o Imposto de Importação não segue a anterioridade anual.' },
      { m: 'Direito Tributário', e: 'A cobrança do crédito tributário prescreve, contada da constituição definitiva, em:', a: ['2 anos', '3 anos', '5 anos', '10 anos'], ok: 2, p: 'CTN, art. 174: a ação de cobrança prescreve em 5 anos.' }
    ],
    terceira: ['discursiva', 'Treine a discursiva', 'A Receita Federal também tem prova discursiva. Escreva em folha pautada, acompanhe as linhas e faça a autoavaliação do seu texto.'],
    duvida: ['Serve só para a Receita Federal?', 'Não. As matérias da área fiscal também aparecem em concursos de secretarias de Fazenda, prefeituras e tribunais de contas. Confira o edital do seu concurso para ver os tópicos exatos.']
  },
  administrativa: {
    area: 'administrativa', selo: 'Prefeituras, câmaras e INSS', nome: 'Administrativa', banca: 'a banca', img: 'administrativa',
    titulo: 'Concurso de prefeitura: estude <em>o que mais se repete</em> e escolha o seu.',
    texto: 'Português, Raciocínio Lógico, Informática e Direito em um plano diário. E a lista de concursos com inscrição aberta.',
    concursos: [
      { c: 'inss', orgao: 'INSS', detalhe: 'Ainda sem edital. É possível adiantar as matérias básicas e de Direito.', situacao: 'Aguardando edital', fim: true,
        titulo: 'INSS: adiante as matérias <em>antes do edital</em>.',
        texto: 'Ainda não há edital publicado. Quem começa agora ganha tempo em Português, Raciocínio Lógico, Informática e Direito.' }
    ],
    daApi: { orgao: /prefeitura|c[âa]mara/i, cargo: /administrativ/i, max: 6 },
    questoes: [
      { m: 'Direito Administrativo', e: 'Qual destes NÃO está escrito no caput do art. 37 da Constituição?', a: ['Legalidade', 'Impessoalidade', 'Supremacia do interesse público', 'Eficiência'], ok: 2, p: 'Constituição, art. 37: legalidade, impessoalidade, moralidade, publicidade e eficiência.' },
      { m: 'Direito Constitucional', e: 'Quem passa em concurso para cargo efetivo pode se tornar estável depois de:', a: ['1 ano', '2 anos', '3 anos', '5 anos'], ok: 2, p: 'Constituição, art. 41: 3 anos de efetivo exercício.' },
      { m: 'Direito Administrativo', e: 'Na Lei 8.112/1990, o prazo para tomar posse, contado da nomeação publicada, é de:', a: ['10 dias', '15 dias', '30 dias', '60 dias'], ok: 2, p: 'Lei 8.112/1990, art. 13, § 1º: 30 dias da publicação do ato.' }
    ],
    terceira: ['administrativa-concursos', 'Ache um concurso aberto', 'Filtre por estado e área e veja prazo, vagas, data da prova e o edital de cada concurso.'],
    duvida: ['Serve para a prefeitura da minha cidade?', 'Português, Raciocínio Lógico, Informática e noções de Direito aparecem em grande parte dos concursos de prefeitura. A legislação do município precisa ser estudada pelo edital.']
  }
};

// Promoção: só aparece quando os preços da administração forem exatamente estes e até a data de fim.
const PROMO = { mensal: 39, anual: 147, ate: '2027-01-31', nome: 'Super Promo de Janeiro', depois: 'A partir de 1º de fevereiro, R$ 49 por mês ou R$ 247 por ano.' };

const C = CARREIRAS[document.body.dataset.carreira];
const API = ['127.0.0.1', 'localhost'].includes(location.hostname) ? `${location.origin}/api` : '/api';
const site = { planos: null, teste: 0, testeCartao: 0, cobra: false, total: 0, abertos: [] };
const quiz = { i: 0, escolha: null };

const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const real = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: v % 1 ? 2 : 0 });
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dia = iso => iso.split('-').reverse().slice(0, 2).join('/');
const faltam = iso => Math.round((Date.parse(iso) - Date.parse(hoje())) / 864e5);
const dias = n => `${n} ${n === 1 ? 'dia' : 'dias'}`;

const passou = x => (x.prova && x.prova < hoje()) || (!x.prova && x.ate && x.ate < hoje());
const pedido = new URLSearchParams(location.search).get('c');
const destaque = C.concursos.find(x => x.c === pedido && !passou(x)) || null;
const topo = destaque || C;

function prazo(x) {
  if (x.situacao) return [x.situacao, 'espera'];
  if (x.de && x.de > hoje()) return [`Inscrições de ${dia(x.de)} a ${dia(x.ate)}`, 'breve'];
  if (x.ate && x.ate >= hoje()) { const n = faltam(x.ate); return [`Inscrições até ${dia(x.ate)}${n <= 7 ? (n ? ` (${n === 1 ? 'falta' : 'faltam'} ${dias(n)})` : ' (último dia)') : ''}`, 'aberta']; }
  return ['Inscrições encerradas', 'espera'];
}
function listaDeConcursos() {
  const fixos = C.concursos.filter(x => !passou(x));
  return [...fixos.filter(x => !x.fim), ...site.abertos, ...fixos.filter(x => x.fim)];
}
function linhaConcurso(x) {
  const [texto, tipo] = prazo(x), n = x.prova ? faltam(x.prova) : null;
  return `<li class="concurso${destaque && x === destaque ? ' concurso-destaque' : ''}">
    <div><h3>${esc(x.orgao)}</h3><p>${esc(x.detalhe)}</p><span class="prazo prazo-${tipo}">${texto}</span></div>
    ${n != null ? `<p class="contagem"><strong>${n}</strong><span>${n === 1 ? 'dia' : 'dias'} até a prova${x.prevista ? ' prevista' : ''}, ${dia(x.prova)}</span></p>` : ''}
  </li>`;
}

const textoBotao = () => site.teste ? `Testar ${dias(site.teste)} grátis` : 'Criar minha conta';
const semCartao = () => site.teste ? 'Sem cartão. Você só paga se quiser continuar.' : 'Leva menos de um minuto.';
const botao = (extra = '') => `<button type="button" class="botao ${extra}" data-abrir>${textoBotao()}</button>`;
const promoValendo = () => site.cobra && site.planos && site.planos.mensal === PROMO.mensal && site.planos.anual === PROMO.anual && hoje() <= PROMO.ate;

function cartaoQuiz() {
  const q = C.questoes[quiz.i], r = quiz.escolha, ultima = quiz.i === C.questoes.length - 1;
  return `<p class="quiz-topo"><span>${esc(q.m)}</span><span>Questão ${quiz.i + 1} de ${C.questoes.length}</span></p>
    <h2 id="quiz-pergunta">${esc(q.e)}</h2>
    <div class="alternativas" role="group" aria-labelledby="quiz-pergunta">${q.a.map((t, i) => {
      const estado = r == null ? '' : i === q.ok ? ' certa' : i === r ? ' errada' : ' apagada';
      return `<button type="button" class="alternativa${estado}" data-resposta="${i}" ${r == null ? '' : 'disabled'}><span class="bolha">${'ABCD'[i]}</span><span>${esc(t)}</span></button>`;
    }).join('')}</div>
    <div class="quiz-retorno" aria-live="polite">${r == null ? '<p class="quiz-dica">Toque em uma alternativa para conferir.</p>' : `
      <p><strong>${r === q.ok ? 'Você acertou.' : `A certa é a ${'ABCD'[q.ok]}.`}</strong> ${esc(q.p)}</p>
      ${ultima ? botao('botao-cheio') : '<button type="button" class="botao botao-cheio" data-proxima>Próxima questão</button>'}`}</div>`;
}

function secaoPlanos() {
  const p = site.planos;
  if (!site.cobra || !p) return '';
  const economia = Math.round((p.mensal * 12 - p.anual) * 100) / 100, mes = p.anual / p.parcelas;
  return `<section class="faixa planos" id="planos"><div class="miolo">
    ${promoValendo() ? `<p class="promo"><strong>${PROMO.nome}</strong> Preço para quem assinar até ${dia(PROMO.ate)}. ${PROMO.depois}</p>` : ''}
    <h2>Escolha como pagar</h2>
    <p class="apoio">Os dois planos dão o mesmo acesso.${site.teste ? ` Antes, você testa por ${dias(site.teste)}, sem cartão.` : ''}</p>
    <div class="grade-planos">
      <article class="plano plano-anual"><h3>Anual</h3>
        <p class="preco"><strong>${real(p.anual)}</strong> por ano</p>
        ${economia > 0 ? `<p class="economia">Economize ${real(economia)} em relação a 12 meses do mensal.</p>` : ''}
        ${p.parcelas > 1 ? `<p>Até ${p.parcelas}x de ${real(mes)} no cartão.</p>` : ''}${botao('botao-cheio')}</article>
      <article class="plano"><h3>Mensal</h3>
        <p class="preco"><strong>${real(p.mensal)}</strong> por mês</p>
        ${site.testeCartao ? `<p class="gratis-cartao">Ou ${dias(site.testeCartao)} grátis cadastrando o cartão. A primeira cobrança só vem depois, e cancelando antes você não paga.</p>` : ''}
        <p>Cancele a renovação quando quiser.</p>${botao('botao-cheio botao-linha')}</article>
    </div></div></section>`;
}

function desenhar() {
  const tela = (arq, alt) => `<img src="/carreiras/img/${arq}.webp" width="640" height="1247" loading="lazy" alt="${esc(alt)}">`;
  const duvida = (p, r) => `<details><summary>${esc(p)}</summary><p>${esc(r)}</p></details>`;
  const lista = listaDeConcursos();
  document.getElementById('pagina').innerHTML = `
  <header class="cabecalho"><div class="miolo">
    <a href="/" class="marca" aria-label="Ensino Plus Concursos, página inicial"><svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#fff" d="M3 22C13 15.5 23.5 16.5 30 23V58C23.5 52 13 51 3 56Z"/><path fill="#c4d0ff" d="M61 22C51 15.5 40.5 16.5 34 23V58C40.5 52 51 51 61 56Z"/><path d="M39 8H53V47L46 40.5L39 47Z" fill="#facc15"/><rect x="44" y="14" width="4" height="14" rx="1.4" fill="#1d3fd6"/><rect x="39" y="19" width="14" height="4" rx="1.4" fill="#1d3fd6"/></svg><span>Ensino Plus<b>Concursos</b></span></a>
    <a href="/" class="entrar">Entrar</a>
  </div></header>
  <main>
  <section class="abertura"><div class="miolo abertura-grade">
    <div>
      <p class="selo">${esc(C.selo)}</p>
      <h1>${topo.titulo}</h1>
      <p class="chamada">${esc(topo.texto)}</p>
      ${destaque && destaque.prova ? `<p class="datas"><span><b>${dia(destaque.prova)}</b> prova${destaque.prevista ? ' prevista' : ''}</span><span><b>${faltam(destaque.prova)}</b> dias para estudar</span></p>` : ''}
      <div id="botao-topo">${botao()}</div><p class="sem-cartao">${semCartao()}</p>
    </div>
    <div class="quiz" id="quiz">${cartaoQuiz()}</div>
  </div></section>

  <section class="faixa" id="concursos"><div class="miolo">
    <h2>Próximos concursos</h2>
    <p class="apoio">Datas tiradas de editais e notícias de concursos. Confira o edital antes de se inscrever.</p>
    <ul class="concursos">${lista.map(linhaConcurso).join('')}</ul>
  </div></section>

  <section class="faixa faixa-clara"><div class="miolo banca-grade">
    <div class="telefone">${tela(C.img + '-banca', 'Tela Minhas Estatísticas: preparo para a banca e lista dos tópicos com mais peso e menor acerto')}</div>
    <div>
      <h2>A plataforma mostra onde você mais perde pontos</h2>
      <p class="apoio">Você responde questões. Ela cruza duas informações e monta a sua ordem de treino.</p>
      <dl class="cruzamento">
        <div><dt>Peso na banca</dt><dd>Quanto cada assunto aparece nas questões da banca que estão na plataforma.</dd></div>
        <div><dt>Seu acerto</dt><dd>Quanto você acerta em cada um desses assuntos.</dd></div>
        <div class="resultado"><dt>O que treinar primeiro</dt><dd>O que mais cai e você mais erra. É só tocar no assunto para abrir as questões.</dd></div>
      </dl>
      <p class="nota">Tela com dados de exemplo.</p>
    </div>
  </div></section>

  <section class="faixa"><div class="miolo">
    <h2>Seu estudo, do plano à prova</h2>
    <div class="recursos">
      <article><div class="recorte">${tela(C.img + '-cronograma', 'Tela Meu cronograma com as tarefas do dia')}</div><h3>Saiba o que estudar hoje</h3><p>Diga a data da prova, as horas e os dias da semana. O cronograma separa revisão, questões e um tópico para cada dia.</p></article>
      <article><div class="recorte">${tela(C.terceira[0], C.terceira[1])}</div><h3>${esc(C.terceira[1])}</h3><p>${esc(C.terceira[2])}</p></article>
    </div>
    <ul class="inclui">
      <li>${site.total ? `Mais de ${site.total.toLocaleString('pt-BR')} questões da área e das matérias básicas` : 'Questões da área e das matérias básicas'}</li>
      <li>Flashcards que voltam em 1, 3 ou 7 dias, conforme você lembra</li>
      <li>Lista de tópicos para marcar o que já estudou</li>
      <li>Funciona no celular e no computador, com o progresso salvo na conta</li>
    </ul>
  </div></section>

  ${secaoPlanos()}

  <section class="faixa"><div class="miolo estreito">
    <h2>Dúvidas</h2>
    ${duvida(...C.duvida)}
    ${site.teste ? duvida('Preciso de cartão para testar?', `Não. Você cria a conta, confirma o e-mail e usa tudo por ${dias(site.teste)}. Depois escolhe se quer assinar.${site.testeCartao ? ` No plano mensal há também ${dias(site.testeCartao)} grátis para quem cadastra o cartão: a cobrança começa depois, e cancelando antes você não paga.` : ''}`) : ''}
    ${duvida('Quanto tempo por dia eu preciso?', 'Você escolhe de 1 a 4 horas por dia e quais dias da semana estuda. O cronograma se ajusta a isso.')}
    ${duvida('Funciona no celular?', 'Sim, direto no navegador. Também dá para colocar um atalho na tela inicial.')}
    ${site.cobra ? duvida('Posso cancelar?', 'Sim. Você cancela a renovação quando quiser e pode desistir da compra em até 7 dias, com devolução do valor.') : ''}
  </div></section>

  <section class="fecho"><div class="miolo"><h2>${destaque && destaque.prova ? `Faltam ${dias(faltam(destaque.prova))} para a prova.` : 'Comece pela sua primeira questão.'}</h2>${botao('botao-azul')}</div></section>
  </main>
  <footer><p>© ${new Date().getFullYear()} Ensino Plus Concursos. Site independente, sem vínculo com tribunais, órgãos públicos ou bancas.</p></footer>
  <div class="barra-fixa" hidden>${botao('botao-cheio')}</div>`;
  vigia.disconnect();
  vigia.observe(document.querySelector('.abertura'));
}
// Celular: o botão fixo só aparece depois do topo, para não cobrir as alternativas da questão.
const vigia = new IntersectionObserver(([x]) => { document.querySelector('.barra-fixa').hidden = x.isIntersecting; });

// ---------- Criar conta (mesma rota do site principal: api/contas.py) ----------
const janela = document.createElement('dialog');
janela.setAttribute('aria-labelledby', 'conta-titulo');
document.body.appendChild(janela);
function abrirConta() {
  janela.innerHTML = `<form class="conta" novalidate>
    <button type="button" class="fechar" data-fechar aria-label="Fechar">×</button>
    <h2 id="conta-titulo">Crie sua conta</h2>
    <p>${site.teste ? `Use tudo por ${dias(site.teste)}, sem cartão.` : 'Leva menos de um minuto.'}</p>
    <label>Seu nome<input name="nome" autocomplete="name" required minlength="2" maxlength="120"></label>
    <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
    <label>Senha<input name="senha" type="password" autocomplete="new-password" required minlength="6"><small>Pelo menos 6 caracteres.</small></label>
    <p class="erro" role="alert" hidden></p>
    <button class="botao botao-cheio">Criar conta</button>
    <p class="ja-tem">Já tem conta? <a href="/">Entrar</a></p></form>`;
  janela.showModal();
}
async function criarConta(form) {
  const erro = form.querySelector('.erro'), enviar = form.querySelector('.botao');
  const falha = t => { erro.textContent = t; erro.hidden = false; enviar.disabled = false; enviar.textContent = 'Criar conta'; };
  const nome = form.nome.value.trim(), email = form.email.value.trim(), senha = form.senha.value;
  if (nome.length < 2) return falha('Escreva seu nome.');
  if (!form.email.checkValidity()) return falha('Confira o e-mail digitado.');
  if (senha.length < 6) return falha('A senha precisa ter pelo menos 6 caracteres.');
  erro.hidden = true; enviar.disabled = true; enviar.textContent = 'Criando conta...';
  try {
    const r = await fetch(API + '/conta/criar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome, email, senha }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return falha(typeof d.detail === 'string' ? d.detail : 'Confira os dados e tente de novo.');
  } catch (e) { console.error('criar conta', e); return falha('Sem conexão. Verifique sua internet e tente de novo.'); }
  janela.innerHTML = `<div class="conta"><h2 id="conta-titulo">Confirme seu e-mail</h2>
    <p>Enviamos um link para <strong>${esc(email)}</strong>. Abra o e-mail e toque no botão para entrar.</p>
    <p>Não chegou em alguns minutos? Veja a caixa de spam.</p>
    <a class="botao botao-cheio" href="/">Ir para a plataforma</a></div>`;
}

document.addEventListener('click', ev => {
  const alvo = ev.target.closest('[data-abrir],[data-fechar],[data-resposta],[data-proxima]');
  if (!alvo) return;
  if ('abrir' in alvo.dataset) abrirConta();
  else if ('fechar' in alvo.dataset) janela.close();
  else {
    if ('resposta' in alvo.dataset) quiz.escolha = Number(alvo.dataset.resposta);
    else { quiz.i++; quiz.escolha = null; }
    document.getElementById('quiz').innerHTML = cartaoQuiz();
    const foco = document.querySelector(quiz.escolha == null ? '#quiz [data-resposta]' : '#quiz .quiz-retorno button');
    if (foco) foco.focus({ preventScroll: true });
  }
});
document.addEventListener('submit', ev => { if (ev.target.matches('.conta')) { ev.preventDefault(); criarConta(ev.target); } });

// ---------- Dados da administração ----------
async function buscar(caminho) {
  try { const r = await fetch(API + caminho); if (!r.ok) throw new Error(r.status); return await r.json(); }
  catch (e) { console.error('carreira', caminho, e); return null; }   // sem o dado, a página abre sem aquela parte
}
// Só entra concurso que ainda dá tempo de estudar: 7 dias ou mais de inscrição e 45 ou mais até a prova. Primeiro os de mais vagas.
function concursosDaApi(todos) {
  const f = C.daApi; if (!f) return [];
  const vagas = x => Number(((x.resumo || '').match(/([\d.]+)\s+vagas/) || [])[1]?.replace(/\./g, '')) || 0;
  const cargos = x => { const n = (x.cargos || []).map(c => c.nome).filter(Boolean); return [...n.filter(c => f.cargo.test(c)), ...n.filter(c => !f.cargo.test(c))].slice(0, 3).join(', '); };
  const vistos = new Set();
  return todos.filter(x => ['aberto', 'em_breve'].includes(x.situacao) && x.tipo !== 'temporario' && x.tipo !== 'residencia' && x.inscricoes_fim && faltam(x.inscricoes_fim) >= 7 && (!x.prova_data || faltam(x.prova_data) >= 45)
      && (!f.fora || !f.fora.test(x.orgao)) && (!f.orgao || f.orgao.test(x.orgao)) && (x.cargos || []).some(c => f.cargo.test(c.nome || '')))
    .sort((a, b) => vagas(b) - vagas(a) || b.inscricoes_fim.localeCompare(a.inscricoes_fim))
    .filter(x => { const k = x.orgao.toLowerCase().normalize('NFD').replace(/municipal|[^a-z]/g, ''); if (vistos.has(k)) return false; vistos.add(k); return true; })
    .slice(0, f.max)
    .map(x => ({ orgao: x.orgao, detalhe: [x.banca, vagas(x) ? `${vagas(x)} vagas` : '', cargos(x)].filter(Boolean).join('. '), de: x.inscricoes_inicio, ate: x.inscricoes_fim, prova: x.prova_data }));
}
desenhar();
(async () => {
  const [conteudo, materias, areas, concursos] = await Promise.all([buscar('/conteudo'), buscar('/materias'), buscar('/areas'), C.daApi ? buscar('/concursos') : null]);
  if (conteudo) {
    const a = conteudo.acesso || {}, p = conteudo.planos || {};
    site.cobra = a.cobranca_ativa === true;
    site.teste = site.cobra ? Number(a.teste_dias) || 0 : 0;
    site.testeCartao = site.cobra ? Number(a.teste_cartao_dias == null ? 30 : a.teste_cartao_dias) || 0 : 0;   // mesmo padrão do servidor
    if (p.mensal && p.mensal.preco && p.anual && p.anual.preco) site.planos = { mensal: Number(p.mensal.preco), anual: Number(p.anual.preco), parcelas: Number(p.anual.parcelas) || 1 };
  }
  const area = (areas || []).find(x => x.id === C.area);
  if (materias && area) site.total = Math.floor(materias.filter(m => m.comum || area.materias.includes(m.id)).reduce((t, m) => t + (m.total_questoes || 0), 0) / 1000) * 1000;
  if (concursos) site.abertos = concursosDaApi(concursos.concursos || []);
  desenhar();
})();
