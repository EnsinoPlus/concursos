// ---------- APOSTILAS EM PDF ----------
// Caderno automático: junta, por matéria, os tópicos, os flashcards e até 100 questões com gabarito no fim.
// O PDF é feito pelo próprio aparelho ("Salvar como PDF" na janela de impressão). Sem IA.
let gerandoApostila = '';
const QUESTOES_NA_APOSTILA = 100;

// Biblioteca: apostilas por concurso e caderno automático por matéria.
// Apostila escrita só entra com `arquivo` preenchido, depois de revisada; sem arquivo aparece como "em breve".
const BIBLIOTECA = [{
  id: 'trt23', nome: 'TRT-23 (MT)',
  materias: [
    { id: 'direitodotrabalho', titulo: 'Direito do Trabalho', arquivo: '' },
    { id: 'direitoprocessualdotrabalho', titulo: 'Direito Processual do Trabalho', arquivo: '' },
    { id: 'constitucional', titulo: 'Direito Constitucional', arquivo: '' },
    { id: 'administrativo', titulo: 'Direito Administrativo', arquivo: '' },
    { id: 'administracaopublica', titulo: 'Administração Pública', arquivo: '' }
  ]
}];
let abaApostilas = 'trt23';

function renderApostilas() {
  const concurso = BIBLIOTECA.find(c => c.id === abaApostilas);
  const aba = (id, nome) => `<button type="button" onclick="abaApostilas = '${id}'; renderApostilas()" aria-pressed="${abaApostilas === id}" class="toque px-4 py-2 rounded-xl text-sm font-bold ${abaApostilas === id ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'}">${nome}</button>`;
  const caderno = m => MATERIAS[m] ? `<button type="button" ${gerandoApostila ? 'disabled' : ''} onclick="gerarApostila('${m}')" class="${BOTAO2}">${gerandoApostila === m ? 'Montando...' : 'Gerar caderno em PDF'}</button>` : '';
  const cartao = (titulo, status, botoes) => `<div class="${CARTAO} !p-4 flex flex-col justify-between gap-3">
      <div><p class="font-bold text-sm">${titulo}</p><p class="text-xs text-slate-600 dark:text-slate-400 mt-1">${status}</p></div>
      <div class="flex flex-wrap gap-2">${botoes}</div></div>`;
  const cartoes = concurso
    ? concurso.materias.map(x => cartao(x.titulo, x.arquivo ? 'Apostila disponível' : 'Apostila escrita em breve',
        (x.arquivo ? `<a href="${x.arquivo}" target="_blank" rel="noopener" class="${BOTAO}">Ler</a><a href="${x.arquivo}" download class="${BOTAO2}">Baixar</a>` : '') + caderno(x.id)))
    : materiasDaArea().map(m => cartao(esc(MATERIAS[m].nome), `Até ${Math.min(QUESTOES_NA_APOSTILA, totalDaMateria(m))} questões com gabarito, flashcards e tópicos`, caderno(m)));
  document.getElementById('painel').innerHTML = `<div class="${CARTAO} space-y-4">
    ${cabecalhoModulo('Apostilas', 'Biblioteca de Apostilas', 'Apostilas por concurso e cadernos por matéria para salvar no seu aparelho.')}
    <div class="flex flex-wrap gap-2">${BIBLIOTECA.map(c => aba(c.id, c.nome)).join('')}${aba('materias', 'Minhas matérias')}</div>
    <div class="grid sm:grid-cols-2 gap-3">${cartoes.join('')}</div></div>`;
  icones();
}

async function gerarApostila(m) {
  if (gerandoApostila) return;
  gerandoApostila = m; renderApostilas();
  try {
    const resp = await fetch(API + '/questoes/pacote', { method: 'POST', headers: cabecalhos(true), body: JSON.stringify({ materias: [m], quantidade: QUESTOES_NA_APOSTILA }) });
    if (resp.status === 402) { acessoEncerrado(); return; }
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(j.detail || 'Não foi possível montar agora.');
    mostrarApostila(m, j.questoes);
  } catch (e) {
    avisoPerfil(e.message, true);
  } finally {
    gerandoApostila = '';
    if (estado.modulo === 'apostilas') renderApostilas();
  }
}

function mostrarApostila(m, questoes) {
  fecharApostila();
  const nome = esc(MATERIAS[m].nome), tops = MATERIAS[m].topicos || [], cards = FLASHCARDS.filter(f => f.materia === m);
  const texto = t => `<div style="white-space:pre-wrap">${esc(t || '')}</div>`;
  let textoAnterior = '';
  const lista = questoes.map((q, i) => {
    // Várias questões podem usar o mesmo texto: ele sai uma vez quando vêm em sequência.
    const base = q.texto_base && q.texto_base !== textoAnterior ? `<div class="ap-base">${q.texto_titulo ? `<b>${esc(q.texto_titulo)}</b>` : ''}${texto(q.texto_base)}</div>` : '';
    textoAnterior = q.texto_base || '';
    return `<div class="ap-q">${base}<b>${i + 1}.</b> <small>${esc(q.fonte === 'QAPI' ? (q.origem || '') : (q.origem || q.fonte || ''))}</small>${texto(q.enunciado)}
      ${Object.entries(q.alternativas || {}).map(([l, t]) => `<div class="ap-alt"><b>${esc(l)})</b> ${esc(t)}</div>`).join('')}</div>`;
  }).join('');
  const el = document.createElement('div');
  el.id = 'apostila';
  el.innerHTML = `<style>
    #apostila { position: fixed; inset: 0; z-index: 100; overflow: auto; background: #fff; color: #111; }
    #apostila .ap-folha { max-width: 760px; margin: 0 auto; padding: 24px; font-size: 14px; line-height: 1.5; }
    #apostila h1 { font-size: 24px; font-weight: 800; } #apostila h2 { font-size: 18px; font-weight: 800; margin: 24px 0 8px; border-bottom: 2px solid #1d3fd6; }
    #apostila .ap-q { margin: 0 0 18px; break-inside: avoid; } #apostila .ap-alt { margin: 3px 0 0 14px; } #apostila .ap-base { background: #f3f4f6; padding: 10px; margin-bottom: 8px; }
    #apostila .ap-barra { position: sticky; top: 0; display: flex; gap: 8px; padding: 12px 24px; background: #1d3fd6; }
    #apostila .ap-barra button { border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 700; background: #facc15; color: #111; }
    @media print {
      body > *:not(#apostila) { display: none !important; }
      html, body { background: #fff !important; overflow: visible !important; height: auto !important; }
      #apostila { position: static; overflow: visible; } #apostila .ap-barra { display: none; } #apostila .ap-folha { padding: 0; }
    }
  </style>
  <div class="ap-barra"><button type="button" onclick="window.print()">Salvar em PDF</button><button type="button" onclick="fecharApostila()">Fechar</button></div>
  <div class="ap-folha">
    <p>Ensino Plus Concursos</p><h1>Apostila de ${nome}</h1>
    <p>Material de estudo pessoal${usuario && usuario.email ? ` de ${esc(usuario.email)}` : ''}. Proibida a redistribuição.</p>
    ${tops.length ? `<h2>Tópicos</h2><ol>${tops.map(t => `<li>☐ ${esc(t)}</li>`).join('')}</ol>` : ''}
    ${cards.length ? `<h2>Flashcards</h2>${cards.map(f => `<div class="ap-q"><b>${esc(f.frente)}</b>${texto(f.verso)}</div>`).join('')}` : ''}
    <h2>Questões</h2>${lista || '<p>Ainda não há questões desta matéria.</p>'}
    ${questoes.length ? `<h2>Gabarito</h2><p>${questoes.map((q, i) => `<span style="display:inline-block;min-width:72px"><b>${i + 1}</b> — ${esc(q.correta)}</span>`).join(' ')}</p>` : ''}
  </div>`;
  document.body.appendChild(el);
}
function fecharApostila() { const el = document.getElementById('apostila'); if (el) el.remove(); }
addEventListener('popstate', fecharApostila);
