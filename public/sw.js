// Service worker. L'application s'ouvre sans réseau, et aussi la caisse hors ligne
// (/offline-pos) et la consultation (/local) une fois ouvertes avec du réseau.
//
// Règles :
//  - jamais de réponse d'API ni de données en cache (Supabase est un autre domaine,
//    les actions serveur sont des POST : aucun des deux ne passe ici) ;
//  - /_next/static/ : fichiers à empreinte, donc cache d'abord ;
//  - /offline-pos et /local : même page pour tout le monde, réseau d'abord puis copie ;
//  - les autres pages ne sont jamais gardées : sans réseau, /pos et /sync mènent à
//    la caisse hors ligne, les écrans de consultation et l'ouverture de l'application
//    (« / », /dashboard) à /local, le reste à la page « hors connexion » ;
//  - un réseau qui ne répond pas n'est pas attendu plus de 8 s quand une copie existe.
const SHELL = 'qp-shell-v2';
const STATIC = 'qp-static-v2';
const OFFLINE = '/offline.html';
const CASH = '/offline-pos';
const LOCAL = '/local';
const LISTS = ['/products', '/inventory', '/customers', '/sales', '/credits', '/suppliers', '/purchases', '/expenses'];
// L'icône de l'application ouvre « / » : sans réseau, la consultation (qui mène à la caisse).
const START = ['/', '/dashboard'];
const FILES = [OFFLINE, '/icons/icon-192.png'];
const SLOW = 8000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('qp-') && n !== SHELL && n !== STATIC).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (response) => response.ok && !response.redirected && response.type === 'basic';

// Garder une copie est un bonus : un stockage plein ne doit pas perdre la réponse.
async function keep(cacheName, request, response) {
  if (!cacheable(response)) return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  } catch {
    // Pas de copie cette fois.
  }
}

// Dernier recours, écrit ici : même si le navigateur a vidé le cache, la personne
// voit une explication et non « ERR_FAILED ».
async function offlinePage() {
  const cached = await caches.match(OFFLINE);
  return (
    cached ??
    new Response(
      '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Pas de connexion</title><body style="font-family:system-ui;padding:2rem;text-align:center">' +
        '<h1>Pas de connexion</h1><p>Vérifiez le réseau, puis réessayez.</p>' +
        '<p><a href="">Réessayer</a></p></body></html>',
      { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } },
    )
  );
}

// Sans copie, on attend le réseau aussi longtemps que le navigateur : rien d'autre à montrer.
function fetchOr(request, copy) {
  if (!copy) return fetch(request);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(copy), SLOW);
    fetch(request).then(
      (response) => { clearTimeout(timer); resolve(response); },
      () => { clearTimeout(timer); resolve(copy); },
    );
  });
}

async function networkFirst(request, cacheName) {
  const cached = await caches.match(request, { ignoreSearch: true });
  const response = await fetchOr(request, cached);
  if (response !== cached) await keep(cacheName, request, response);
  return response;
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await keep(cacheName, request, response);
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(request, STATIC));
    return;
  }

  if (url.pathname === CASH || url.pathname === LOCAL) {
    event.respondWith(
      networkFirst(request, SHELL).catch(offlinePage),
    );
    return;
  }

  if (request.mode === 'navigate') {
    const toCash = url.pathname === '/pos' || url.pathname.startsWith('/pos/') || url.pathname === '/sync';
    const copy = toCash ? CASH : LISTS.includes(url.pathname) || START.includes(url.pathname) ? LOCAL : null;
    event.respondWith(
      (async () => fetchOr(request, copy ? await caches.match(copy, { ignoreSearch: true }) : undefined))().catch(offlinePage),
    );
    return;
  }

  if (FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
  }
});
