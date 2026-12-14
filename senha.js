// Botao de olho nos campos de senha: mostra ou oculta o que foi digitado antes de entrar, criar a conta ou trocar a senha.
// Vale sozinho para qualquer campo type="password" que aparecer na pagina (as telas sao montadas por JS).
(function () {
  const SVG = (miolo) => `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${miolo}</svg>`;
  const OLHO = SVG('<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>');
  const OLHO_RISCADO = SVG('<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c4.97 0 8.9 3.06 10.94 6.65a1 1 0 0 1 0 .7 10.7 10.7 0 0 1-1.44 2.49"/><path d="M14.08 14.16a3 3 0 0 1-4.24-4.24"/><path d="M17.48 17.5A10.75 10.75 0 0 1 2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 4.45-5.14"/><path d="m2 2 20 20"/>');

  function preparar(campo) {
    if (campo.dataset.olho) return;
    campo.dataset.olho = '1';
    const caixa = document.createElement('span');
    caixa.style.cssText = 'position:relative;display:block';
    campo.parentNode.insertBefore(caixa, campo);
    caixa.appendChild(campo);
    campo.style.paddingRight = '2.75rem';
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.style.cssText = 'position:absolute;top:50%;right:.4rem;transform:translateY(-50%);padding:.4rem;line-height:0;background:none;border:0;cursor:pointer;color:#64748b';
    const atualizar = () => {
      const visivel = campo.type === 'text';
      botao.innerHTML = visivel ? OLHO_RISCADO : OLHO;
      botao.title = visivel ? 'Ocultar senha' : 'Mostrar senha';
      botao.setAttribute('aria-label', botao.title);
      botao.setAttribute('aria-pressed', String(visivel));
    };
    botao.addEventListener('click', () => {
      campo.type = campo.type === 'password' ? 'text' : 'password';
      atualizar();
      campo.focus();
    });
    atualizar();
    caixa.appendChild(botao);
  }

  const varrer = (raiz) => raiz.querySelectorAll('input[type="password"]:not([data-olho])').forEach(preparar);
  new MutationObserver((mudancas) => {
    for (const m of mudancas) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('input[type="password"]')) preparar(n); else varrer(n);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => varrer(document)); else varrer(document);
})();
