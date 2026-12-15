// Guarda a página e o conteúdo básico neste aparelho para o site abrir mesmo sem internet
// (as questões baixadas ficam em offline.js). Sempre tenta a internet primeiro: com conexão, nada muda.
const CACHE = 'concursos-v1';
const API_GUARDADA = ['/api/areas', '/api/materias', '/api/flashcards', '/api/conteudo'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const pedido = e.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/admin') || url.pathname.startsWith('/oauth')) return;
  const api = url.pathname.startsWith('/api/');
  if (api && !API_GUARDADA.includes(url.pathname)) return;   // o resto da API (questões, respostas, login) nunca é guardado
  const pagina = pedido.mode === 'navigate';
  const chave = api ? url.pathname : pagina ? '/' : pedido;
  e.respondWith(
    fetch(pedido).then(resposta => {
      if (resposta.ok && (!pagina || url.pathname === '/' || url.pathname === '/index.html')) {
        const copia = resposta.clone();
        caches.open(CACHE).then(c => c.put(chave, copia));
      }
      return resposta;
    }).catch(() => caches.match(chave).then(guardada => guardada || Response.error()))
  );
});
