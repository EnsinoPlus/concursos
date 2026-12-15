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
  const campo = 'w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';
  const so_email = modoLogin === 'recuperar' || modoLogin === 'reenviar';
  let corpo;
  if (modoLogin === 'confirmando') corpo = '';
  else if (modoLogin === 'nova') corpo = `
    <input id="login-senha" type="password" required minlength="6" placeholder="Nova senha (mínimo 6 caracteres)" class="${campo}" autocomplete="new-password">
    <input id="login-senha2" type="password" required minlength="6" placeholder="Repita a nova senha" class="${campo}" autocomplete="new-password">
    <button id="login-botao" class="${BOTAO} w-full">Salvar nova senha</button>`;
  else corpo = `
    ${modoLogin === 'criar' ? `<input id="login-nome" required minlength="2" maxlength="120" placeholder="Seu nome" class="${campo}" autocomplete="name">` : ''}
    <input id="login-email" type="email" required placeholder="E-mail" class="${campo}" autocomplete="email">
    ${so_email ? '' : `<input id="login-senha" type="password" required minlength="6" placeholder="${modoLogin === 'criar' ? 'Crie uma senha (mínimo 6 caracteres)' : 'Senha'}" class="${campo}" autocomplete="${modoLogin === 'criar' ? 'new-password' : 'current-password'}">`}
    <button id="login-botao" class="${BOTAO} w-full">${{ entrar: 'Entrar', criar: 'Criar conta', recuperar: 'Enviar link', reenviar: 'Reenviar link' }[modoLogin]}</button>
    <div class="links-login flex justify-between gap-3 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
      ${modoLogin === 'entrar'
        ? `<button type="button" onclick="trocarModo('criar')">Criar conta</button><button type="button" onclick="trocarModo('recuperar')">Esqueci a senha</button>`
        : `<button type="button" onclick="trocarModo('entrar')">Voltar para entrar</button>`}
    </div>
    ${loginObrigatorio === false ? `<button type="button" onclick="esconderLogin()" class="toque w-full text-xs font-semibold text-slate-500 hover:text-slate-700">Continuar sem conta</button>` : ''}`;
  el.className = 'fixed inset-0 z-[100] bg-[#eaedf2] dark:bg-[#0b0f19] flex items-center justify-center p-4 overflow-y-auto';
  el.innerHTML = `<form onsubmit="enviarLogin(event)" class="${CARTAO} w-full max-w-sm space-y-4">
    <div class="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" class="w-10 h-10 shrink-0" aria-hidden="true"><path class="fill-indigo-600 dark:fill-indigo-500" d="M3 22C13 15.5 23.5 16.5 30 23V58C23.5 52 13 51 3 56Z"/><path class="fill-indigo-500 dark:fill-indigo-400" d="M61 22C51 15.5 40.5 16.5 34 23V58C40.5 52 51 51 61 56Z"/><path d="M39 8H53V47L46 40.5L39 47Z" fill="#f97316"/><rect x="44" y="14" width="4" height="14" rx="1.4" fill="#fff"/><rect x="39" y="19" width="14" height="4" rx="1.4" fill="#fff"/></svg>
      <div><span class="font-bold text-sm block">Ensino Plus</span><span class="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">CONCURSOS</span></div>
    </div>
    <div>
      <h1 class="text-lg font-extrabold">${titulo}</h1>
      <p class="text-xs text-slate-600 dark:text-slate-400">${subtitulo}</p>
      ${modoLogin === 'entrar' || modoLogin === 'criar' ? '<p class="text-xs text-slate-600 dark:text-slate-400 mt-2">Foco em concursos trabalhistas: TRT, TST, MPT e Auditoria-Fiscal do Trabalho. Também há outras áreas.</p>' : ''}
    </div>
    ${aviso}
    ${corpo}
  </form>`;
}
function trocarModo(m, msg, tipo) { modoLogin = m; telaLogin(msg, tipo); }
function esconderLogin() { const el = document.getElementById('tela-login'); if (el) el.remove(); }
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
      const r = await apiConta('/criar', { nome: valor('login-nome').trim(), email, senha });
      trocarModo('entrar', r.mensagem + ' Abra o e-mail e clique no botão para confirmar.', 'ok');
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
    el.innerHTML = `<button onclick="trocarModo('entrar')" class="px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"><i data-lucide="log-in" class="w-4 h-4"></i>Entrar</button>`;
    icones(); return;
  }
  const nome = (perfil && perfil.nome) || usuario.nome || usuario.email;
  el.innerHTML = (ehAdmin ? `<a href="admin.html" title="Área administrativa" class="px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">Admin</a>` : '') +
    `<button onclick="abrir('perfil')" title="Meu perfil" class="flex items-center gap-2 rounded-full hover:opacity-80">${typeof avatar === 'function' ? avatar('p') : ''}<span class="hidden lg:inline text-xs font-semibold text-slate-700 dark:text-slate-300 max-w-[140px] truncate">${esc(nome)}</span></button>
    <button onclick="sair()" title="Sair da conta" class="p-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700"><i data-lucide="log-out" class="w-4 h-4"></i></button>`;
  icones();
}

// Entrada ou saída da conta. `sessao` = { token, usuario } devolvido pela API, ou null para sair.
function definirSessao(sessao) {
  tokenAtual = sessao ? sessao.token : null;
  usuario = sessao ? sessao.usuario : null;
  try { if (tokenAtual) localStorage.setItem(CHAVE_SESSAO, tokenAtual); else localStorage.removeItem(CHAVE_SESSAO); } catch (e) {}
  if (!usuario) {
    perfil = null; aluno = null; alunoRegistrado = false; conteudoIniciado = false; estadoConteudo = 'carregando';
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
