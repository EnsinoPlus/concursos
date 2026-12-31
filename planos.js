// =====================================================================
// PLANOS — valores, assinatura (Pix automático, Pix ou cartão, pelo Asaas) e cancelamento.
// Os valores vêm da administração (aba Textos da página). Enquanto a cobrança estiver desligada lá,
// o botão fica desativado. O cartão é digitado na página do Asaas: nunca passa por aqui.
// =====================================================================
function brl(v) { return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function dataCurta(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : ''; }
const NOME_PLANO = { mensal: 'Mensal', anual: 'Anual' };

let minhaAssinatura = null;      // resposta de GET /assinatura
let compra = null;               // { plano, forma, parcelas, cpf, erro, enviando, pedido } enquanto o aluno assina
let relogioPagamento = null;

async function apiAssinatura(caminho = '', corpo) {
  let r;
  try { r = await fetch(API + '/assinatura' + caminho, { method: corpo === undefined ? 'GET' : 'POST', headers: cabecalhos(true), body: corpo === undefined ? undefined : JSON.stringify(corpo) }); }
  catch (e) { throw new Error('Sem conexão. Verifique sua internet e tente de novo.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'Não foi possível concluir. Tente de novo.');
  return d;
}
async function carregarAssinatura() {
  if (!usuario) return;
  try {
    minhaAssinatura = await apiAssinatura();
    definirAcesso(minhaAssinatura.acesso);
    if (perfil) { perfil.plano = minhaAssinatura.plano; perfil.plano_validade = minhaAssinatura.plano_validade; }
  } catch (e) { console.warn('Assinatura indisponível:', e.message); }
}
function zerarAssinatura() { minhaAssinatura = null; compra = null; clearTimeout(relogioPagamento); }

let buscouAssinatura = false;
function renderPlanos() {
  if (usuario && !minhaAssinatura && !buscouAssinatura) {
    buscouAssinatura = true;
    carregarAssinatura().then(() => { buscouAssinatura = false; if (minhaAssinatura && estado.modulo === 'planos') abrir('planos'); });
  }
  const painel = document.getElementById('painel');
  if (compra) { painel.innerHTML = telaCompra(); return; }

  const m = PLANOS.mensal.preco, a = PLANOS.anual.preco, par = PLANOS.anual.parcelas || 12;
  const economia = Math.max(0, Math.round((1 - a / (m * 12)) * 100));
  const ass = minhaAssinatura && minhaAssinatura.assinatura;
  const atual = perfil && NOME_PLANO[perfil.plano] ? perfil.plano : null;
  const validade = atual ? dataCurta(perfil.plano_validade) : '';
  const itens = (PLANOS.beneficios || []).map(b => `<li class="flex gap-2 text-sm"><i data-lucide="check" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i><span>${esc(b)}</span></li>`).join('');
  const botao = id => {
    if (!cobrancaAtiva) return `<button disabled class="${BOTAO} w-full opacity-50 cursor-not-allowed">Assinatura em breve</button>`;
    if (!usuario) return `<button onclick="trocarModo('criar')" class="${BOTAO} w-full">Criar conta e testar grátis</button>`;
    if (id === 'mensal' && ass && ass.renova && ass.status === 'ativa') return `<button disabled class="${BOTAO} w-full opacity-50 cursor-not-allowed">Renova sozinho</button>`;
    return `<button onclick="comecarCompra('${id}')" class="${BOTAO} w-full">${atual ? (atual === id ? 'Renovar' : 'Mudar para este') : 'Assinar'}</button>`;
  };
  const cartao = (id, titulo, preco, linhas, destaque) => `<div class="${CARTAO} flex flex-col justify-between gap-5 relative ${destaque ? 'ring-2 ring-yellow-400' : ''}">
    ${destaque ? `<span class="absolute -top-3 left-5 px-2.5 py-0.5 rounded-full bg-yellow-400 text-indigo-950 text-[10px] font-bold uppercase tracking-wider shadow-lg shadow-yellow-500/30">Melhor valor${economia ? ` • economize ${economia}%` : ''}</span>` : ''}
    <div><h3 class="font-bold text-sm uppercase tracking-wider text-slate-600 dark:text-slate-400">${titulo}${atual === id ? ' <span class="text-emerald-600 normal-case tracking-normal">• seu plano</span>' : ''}</h3>
      <p class="mt-1"><strong class="text-3xl font-extrabold">${brl(preco)}</strong><span class="text-sm text-slate-500"> ${id === 'mensal' ? 'por mês' : 'por ano'}</span></p>
      ${linhas.map(l => `<p class="text-sm text-slate-600 dark:text-slate-400 mt-1">${l}</p>`).join('')}</div>
    ${botao(id)}
  </div>`;

  const situacao = situacaoDoPlano(atual, validade, ass);
  // Sem nada embaixo do título, a linha divisória e o respiro ficam sobrando.
  const titulo = cabecalhoModulo('Planos', 'Escolha seu plano', 'Os dois planos dão o mesmo acesso. No anual você paga menos por mês.');
  painel.innerHTML = `<div class="space-y-5">
    <div class="${CARTAO}">${situacao ? titulo : titulo.replace(/pb-4 border-b [^"]*mb-5/, '')}
      ${situacao}
    </div>
    <div class="grid sm:grid-cols-2 gap-6 pt-2">
      ${cartao('mensal', 'Mensal', m, [...(diasNoCartao() ? [`<strong class="text-emerald-700 dark:text-emerald-400">${diasNoCartao()} dias grátis cadastrando o cartão.</strong>`] : []), 'Sem compromisso: cancele quando quiser.', 'Pix automático, Pix de um mês ou cartão.'], false)}
      ${cartao('anual', 'Anual', a, [m * 12 > a ? `<strong class="text-emerald-700 dark:text-emerald-400">Você economiza ${brl(m * 12 - a)} por ano.</strong>` : `Equivale a ${brl(a / 12)} por mês.`, par > 1 ? `Pix à vista ou até ${par}x de ${brl(a / par)} no cartão.` : 'Pagamento à vista.'], true)}
    </div>
    ${itens ? `<div class="${CARTAO} space-y-4"><h3 class="font-bold">Os dois planos incluem</h3><ul class="grid sm:grid-cols-2 gap-x-6 gap-y-2.5">${itens}</ul></div>` : ''}
    <p class="text-[11px] text-slate-500">${cobrancaAtiva ? 'Pagamento processado pelo Asaas. Você pode cancelar a renovação quando quiser e desistir da compra em até 7 dias, com devolução do valor.' : 'Em breve: Tutor com IA e resumos em áudio.'}</p>
  </div>`;
}

function situacaoDoPlano(atual, validade, ass) {
  const p = t => `<p class="text-sm text-slate-700 dark:text-slate-300">${t}</p>`;
  if (!cobrancaAtiva) return p('O pagamento online será liberado em breve; por enquanto os valores abaixo são informativos.');
  if (!usuario) return p(`Crie sua conta e use tudo grátis por ${diasDeTeste} ${diasDeTeste === 1 ? 'dia' : 'dias'}, sem informar cartão.`);
  if (atual) {
    const renova = ass && ass.renova && ass.status === 'ativa';
    if (ass && ass.forma === 'cartao_teste' && ass.em_teste) return `<div class="space-y-3">
      ${p(renova ? `✅ <strong>Cartão cadastrado. Período grátis até ${validade}.</strong> A primeira cobrança de ${brl(ass.valor)} é nesse dia, e a confirmação foi para o seu e-mail.` : `Você cancelou: usa até <strong>${validade}</strong> e não será cobrado.`)}
      ${renova ? `<button onclick="cancelarRenovacao()" class="${BOTAO2}">Cancelar antes da cobrança</button>` : ''}</div>`;
    return `<div class="space-y-3">
      ${p(`Seu plano: <strong>${NOME_PLANO[atual]}</strong>${validade ? (renova ? `. Próxima renovação em <strong>${validade}</strong>` : `, com acesso até <strong>${validade}</strong>`) : ''}.`)}
      ${ass && ass.forma === 'pix_auto' && !ass.renova && !ass.reembolso_pedido_em ? p('A renovação automática está desligada. Para continuar depois dessa data, assine de novo.') : ''}
      ${ass && ass.reembolso_pedido_em ? p('Recebemos seu pedido de desistência. A equipe vai devolver o valor pago.') : ''}
      <div class="flex flex-wrap gap-2">
        ${renova ? `<button onclick="cancelarRenovacao()" class="${BOTAO2}">Cancelar renovação</button>` : ''}
        ${ass && ass.pode_desistir ? `<button onclick="desistirDaCompra()" class="${BOTAO2}">Desistir e receber de volta</button>` : ''}
      </div></div>`;
  }
  if (acesso && acesso.motivo === 'encerrado') return p('<strong>Seu teste grátis terminou.</strong> Assine para continuar de onde parou: suas respostas e seu desempenho estão guardados.');
  if (acesso && acesso.motivo === 'bloqueado') return p('Sua conta está bloqueada. Fale com a equipe Ensino Plus.');
  if (acesso && acesso.motivo === 'teste') return p(`Você está no teste grátis${acesso.teste_ate ? `: <strong>${tempoRestante(acesso.teste_ate)}</strong>` : ''}. Se assinar agora, o plano começa hoje.`);
  return '';
}

async function cancelarRenovacao() {
  const gratis = minhaAssinatura && minhaAssinatura.assinatura && minhaAssinatura.assinatura.em_teste;
  if (!confirm(gratis ? 'Cancelar? Você usa até o fim do período grátis e não será cobrado.' : 'Cancelar a renovação automática? Você continua com acesso até o fim do período que já pagou.')) return;
  try { minhaAssinatura = await apiAssinatura('/cancelar', {}); avisoPerfil('Renovação cancelada. Não haverá novas cobranças.'); } catch (e) { avisoPerfil(e.message, true); }
  abrir('planos');
}
async function desistirDaCompra() {
  if (!confirm('Desistir da compra e pedir o dinheiro de volta? Seu acesso termina quando a devolução for feita.')) return;
  try { minhaAssinatura = await apiAssinatura('/desistir', {}); avisoPerfil('Pedido registrado. A equipe vai devolver o valor.'); } catch (e) { avisoPerfil(e.message, true); }
  abrir('planos');
}

// ---------- assinar ----------
const diasNoCartao = () => (minhaAssinatura && minhaAssinatura.teste_cartao_dias) || 0;
function comecarCompra(plano) { compra = { plano, forma: plano === 'mensal' ? (diasNoCartao() ? 'cartao_teste' : 'pix_auto') : 'pix', parcelas: 1, cpf: '', erro: '', enviando: false, pedido: null }; abrir('planos'); window.scrollTo({ top: 0 }); }
function desistirDeAssinar() { compra = null; clearTimeout(relogioPagamento); abrir('planos'); }
function mudarCompra(campo, valor) {
  const cpf = document.getElementById('compra-cpf'); if (cpf) compra.cpf = cpf.value;
  compra[campo] = valor; compra.erro = ''; abrir('planos');
}
function telaCompra() {
  const c = compra, preco = PLANOS[c.plano].preco, max = PLANOS.anual.parcelas || 12;
  const voltar = `<button onclick="desistirDeAssinar()" class="toque mb-4 inline-flex items-center gap-2 pl-3 pr-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 dark:bg-yellow-400 dark:hover:bg-yellow-300 text-white dark:text-indigo-950 font-bold text-sm shadow-md"><i data-lucide="arrow-left" class="w-5 h-5"></i> Voltar aos planos</button>`;
  const topo = `${voltar}<h2 class="text-xl font-bold">Plano ${NOME_PLANO[c.plano]} <span class="text-slate-500 font-semibold">• ${brl(preco)}</span></h2>`;
  if (c.pedido) return `<div class="${CARTAO} max-w-lg mx-auto space-y-4">${topo}${telaPagamento(c.pedido)}</div>`;
  const opcao = (v, titulo, texto, icone) => `<button type="button" onclick="mudarCompra('forma', '${v}')" aria-pressed="${c.forma === v}" class="text-left p-4 rounded-xl border ${c.forma === v ? 'border-indigo-500 ring-2 ring-indigo-300 dark:ring-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30' : 'border-slate-300 dark:border-slate-700'}">
    <span class="flex items-center gap-2 font-bold text-sm"><i data-lucide="${icone}" class="w-4 h-4 text-indigo-600"></i>${titulo}</span><span class="block text-xs text-slate-600 dark:text-slate-400 mt-1">${texto}</span></button>`;
  const campo = 'w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm mt-1';
  return `<form onsubmit="enviarCompra(event)" class="${CARTAO} max-w-lg mx-auto space-y-4">${topo}
    <div class="grid ${c.plano === 'mensal' ? '' : 'sm:grid-cols-2'} gap-3">
      ${c.plano === 'mensal' && diasNoCartao() ? opcao('cartao_teste', `${diasNoCartao()} dias grátis no cartão`, `Cadastre o cartão agora e pague só depois de ${diasNoCartao()} dias. Cancele antes e não paga nada.`, 'gift') : ''}
      ${c.plano === 'mensal' ? opcao('pix_auto', 'Pix automático', 'Você autoriza uma vez no aplicativo do banco e renova todo mês, até cancelar.', 'refresh-cw') : ''}
      ${c.plano === 'mensal' ? '' : opcao('pix', 'Pix', 'Paga 1 ano à vista.', 'qr-code')}
      ${opcao('cartao', 'Cartão de crédito', c.plano === 'mensal' ? 'Renova todo mês até você cancelar.' : `Em até ${max}x.`, 'credit-card')}
      ${c.plano === 'mensal' ? opcao('pix', 'Pix de um mês só', 'Paga 1 mês, sem renovação.', 'qr-code') : ''}
    </div>
    ${c.plano === 'anual' && c.forma === 'cartao' && max > 1 ? `<label class="text-xs font-bold block">Parcelas<select onchange="mudarCompra('parcelas', Number(this.value))" class="${campo}">${Array.from({ length: max }, (_, i) => i + 1).map(n => `<option value="${n}" ${n === c.parcelas ? 'selected' : ''}>${n}x de ${brl(preco / n)}</option>`).join('')}</select></label>` : ''}
    <label class="text-xs font-bold block">CPF de quem vai pagar<input id="compra-cpf" required inputmode="numeric" maxlength="18" placeholder="000.000.000-00" value="${esc(c.cpf)}" class="${campo}" autocomplete="off">
      <span class="font-normal text-[11px] text-slate-500">Usado só para gerar a cobrança. Não fica guardado no site.</span></label>
    ${c.forma === 'cartao_teste' ? `<label class="flex items-start gap-2 text-sm p-3 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40"><input id="compra-aceite" type="checkbox" required ${c.aceite ? 'checked' : ''} onchange="compra.aceite = this.checked" class="mt-1 shrink-0"><span>Sei que depois de ${diasNoCartao()} dias serão cobrados <strong>${brl(preco)} por mês</strong> no meu cartão, até eu cancelar. Cancelando antes, não pago nada.</span></label>` : ''}
    ${c.erro ? `<p class="text-xs p-3 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">${esc(c.erro)}</p>` : ''}
    <button ${c.enviando ? 'disabled' : ''} class="${BOTAO} w-full ${c.enviando ? 'opacity-70' : ''}">${c.enviando ? 'Gerando o pagamento...' : (c.forma === 'cartao_teste' ? 'Cadastrar o cartão' : c.forma === 'cartao' ? 'Ir para o cartão' : 'Gerar Pix')}</button>
    <p class="text-[11px] text-slate-500">Você pode desistir em até 7 dias, com devolução do valor.</p>
  </form>`;
}
function telaPagamento(p) {
  const esperando = `<p class="text-sm font-semibold inline-flex items-center gap-2" aria-live="polite"><i data-lucide="loader" class="w-4 h-4 animate-spin text-indigo-600"></i> Esperando o pagamento. Esta tela muda sozinha.</p>`;
  if (p.pix) return `<p class="text-sm">${p.forma === 'pix_auto' ? `Abra o aplicativo do seu banco e pague com o código abaixo. O banco vai pedir para <strong>autorizar o Pix automático de ${brl(p.valor)} por mês</strong>: confirme, e as próximas mensalidades são pagas sozinhas até você cancelar.` : 'Abra o aplicativo do seu banco e pague com o código abaixo.'}</p>
    <img src="data:image/png;base64,${esc(p.pix.imagem)}" alt="QR Code do Pix" class="w-56 h-56 mx-auto rounded-xl border border-slate-200 bg-white p-2">
    <p class="text-[11px] font-mono break-all p-3 rounded-xl bg-slate-100 dark:bg-slate-800 select-all">${esc(p.pix.codigo)}</p>
    <button onclick="copiarPix()" class="${BOTAO} w-full"><i data-lucide="copy" class="w-4 h-4"></i> Copiar código Pix</button>${esperando}`;
  if (p.forma === 'cartao_teste') return `<p class="text-sm">O cartão é digitado na página segura do Asaas, que abre em outra aba. A primeira cobrança de ${brl(p.valor)} só vem depois do período grátis e se repete todo mês até você cancelar. Depois de cadastrar, volte para esta tela.</p>
    <a href="${esc(p.link || '')}" target="_blank" rel="noopener" class="${BOTAO} w-full"><i data-lucide="external-link" class="w-4 h-4"></i> Cadastrar o cartão</a>${esperando.replace('o pagamento', 'o cadastro do cartão')}`;
  return `<p class="text-sm">O cartão é digitado na página segura do Asaas, que abre em outra aba.${p.renova ? ` A cobrança de ${brl(p.valor)} se repete todo mês até você cancelar.` : ''} Depois de pagar, volte para esta tela.</p>
    <a href="${esc(p.link || '')}" target="_blank" rel="noopener" class="${BOTAO} w-full"><i data-lucide="external-link" class="w-4 h-4"></i> Pagar com cartão</a>${esperando}`;
}
async function copiarPix() {
  try { await navigator.clipboard.writeText(compra.pedido.pix.codigo); avisoPerfil('Código Pix copiado.'); }
  catch (e) { avisoPerfil('Não foi possível copiar. Toque no código e copie manualmente.', true); }
}
async function enviarCompra(ev) {
  ev.preventDefault();
  if (!compra || compra.enviando) return;
  const c = compra;
  c.cpf = document.getElementById('compra-cpf').value; c.erro = ''; c.enviando = true; abrir('planos');
  try { c.pedido = await apiAssinatura('', { plano: c.plano, forma: c.forma, parcelas: c.parcelas, cpf: c.cpf, aceite: !!c.aceite }); c.cpf = ''; }
  catch (e) { c.erro = e.message; }
  c.enviando = false;
  if (compra !== c) return;   // o aluno voltou aos planos enquanto o pagamento era gerado
  if (estado.modulo === 'planos') abrir('planos');
  if (c.pedido) vigiarPagamento(c, Date.now());
}
// Confere de 6 em 6 segundos por 15 minutos e depois de minuto em minuto. Ao voltar para a aba, confere na hora.
function vigiarPagamento(c, inicio) {
  clearTimeout(relogioPagamento);
  relogioPagamento = setTimeout(async () => {
    if (compra !== c || !usuario) return;
    if (document.visibilityState === 'visible') await conferirPagamento(c);
    if (compra === c) vigiarPagamento(c, inicio);
  }, Date.now() - inicio < 15 * 60000 ? 6000 : 60000);
}
async function conferirPagamento(c) {
  let a;
  try { a = await apiAssinatura('/' + c.pedido.id); } catch (e) { return; }
  if (compra !== c) return;
  if (a.status === 'ativa' || a.status === 'cancelada') {
    compra = null; clearTimeout(relogioPagamento);
    const estavaSemAcesso = semAcesso();
    await carregarAssinatura();
    const cartao = a.forma === 'cartao_teste';
    avisoPerfil(cartao ? `Cartão cadastrado! Primeira cobrança de ${brl(a.valor)} só no fim do período grátis. Enviamos os detalhes por e-mail.` : 'Pagamento confirmado. Bons estudos!');
    if (estavaSemAcesso) recarregarConteudo();
    if (estado.modulo === 'planos' || cartao) abrir('planos');   // no cadastro do cartão, mostra a confirmação
  } else if (a.status !== 'pendente') {
    c.pedido = null; c.erro = a.forma === 'pix_auto' ? 'O Pix automático não foi autorizado pelo banco ou o código venceu. Tente de novo ou escolha outra forma de pagar.' : 'Este pagamento venceu. Gere outro para continuar.';
    if (estado.modulo === 'planos') abrir('planos');
  }
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && compra && compra.pedido) conferirPagamento(compra); });
