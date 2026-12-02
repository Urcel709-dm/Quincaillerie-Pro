// Service worker. L'application s'ouvre sans réseau, et la caisse hors ligne
// (/offline-pos) aussi une fois qu'elle a été ouverte avec du réseau.
//
// Règles :
//  - jamais de réponse d'API ni de données en cache (Supabase est un autre domaine,
//    les actions serveur sont des POST : aucun des deux ne passe ici) ;
//  - /_next/static/ : fichiers à empreinte, donc cache d'abord ;
//  - /offline-pos : même page pour tout le monde, réseau d'abord puis copie ;
//  - les autres pages ne sont jamais gardées : sans réseau, /pos et /sync mènent à
//    la caisse hors ligne, le reste à la page « hors connexion ».
const SHELL = 'qp-shell-v2';
const STATIC = 'qp-static-v2';
const OFFLINE = '/offline.html';
const CASH = '/offline-pos';
const FILES = [OFFLINE, '/icons/icon-192.png'];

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

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (cacheable(response)) {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (cacheable(response)) {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  }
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

  if (url.pathname === CASH) {
    event.respondWith(
      networkFirst(request, SHELL).catch(() => caches.match(OFFLINE)),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const toCash = url.pathname === '/pos' || url.pathname.startsWith('/pos/') || url.pathname === '/sync';
        return (toCash ? await caches.match(CASH, { ignoreSearch: true }) : undefined) ?? (await caches.match(OFFLINE));
      }),
    );
    return;
  }

  if (FILES.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
  }
});
