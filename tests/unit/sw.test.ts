import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SECTIONS } from '@/lib/offline/views';
import { routeAccess } from '@/lib/route-access';
import { sameOrigin } from '@/lib/same-origin';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

/** Charge le service worker avec un cache et un réseau simulés ; renvoie la réponse à une navigation. */
async function navigate(path: string, { cached = {} as Record<string, string>, online = false, full = false, hanging = false } = {}) {
  let onFetch: (event: unknown) => void = () => {};
  const self = { location: { origin: 'https://qp.test' }, addEventListener: (name: string, fn: never) => { if (name === 'fetch') onFetch = fn; } };
  const caches = {
    match: async (key: string | { url: string }) => {
      const wanted = typeof key === 'string' ? key : new URL(key.url).pathname;
      return cached[wanted] ? new Response(cached[wanted]) : undefined;
    },
    open: async () => ({ put: async () => { if (full) throw new Error('QuotaExceededError'); } }),
  };
  const fetch = async () => {
    if (hanging) await new Promise(() => {});
    if (!online) throw new TypeError('Failed to fetch');
    return Object.defineProperty(new Response('réseau'), 'type', { value: 'basic' });
  };
  new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
  let answer: Promise<Response> | undefined;
  onFetch({ request: { url: `https://qp.test${path}`, method: 'GET', mode: 'navigate' }, respondWith: (p: Promise<Response>) => { answer = p; } });
  const response = await answer!;
  return { status: response.status, text: await response.text() };
}

describe('service worker sans réseau', () => {
  it('affiche une explication même si le cache est vide', async () => {
    for (const path of ['/pos', '/offline-pos', '/dashboard']) {
      const answer = await navigate(path);
      expect(answer.status, path).toBe(503);
      expect(answer.text, path).toContain('Pas de connexion');
    }
  });

  it('mène à la caisse gardée sur l’appareil', async () => {
    expect((await navigate('/pos', { cached: { '/offline-pos': 'caisse' } })).text).toBe('caisse');
  });

  it('mène à la consultation locale pour les listes, pas pour les autres écrans', async () => {
    const cached = { '/local': 'consultation' };
    for (const section of SECTIONS) expect((await navigate(`/${section.id}`, { cached })).text, section.id).toBe('consultation');
    expect((await navigate('/products/new', { cached })).status).toBe(503);
  });

  it('ouvre la consultation quand l’application est lancée sans réseau', async () => {
    for (const path of ['/', '/dashboard']) {
      expect((await navigate(path, { cached: { '/local': 'consultation' } })).text, path).toBe('consultation');
    }
  });

  it('n’attend pas indéfiniment un réseau qui ne répond pas quand une copie existe', async () => {
    vi.useFakeTimers();
    try {
      for (const [path, copy] of [['/', '/local'], ['/pos', '/offline-pos'], ['/offline-pos', '/offline-pos']] as const) {
        const answer = navigate(path, { cached: { [copy]: 'copie' }, hanging: true });
        await vi.advanceTimersByTimeAsync(8000);
        expect((await answer).text, path).toBe('copie');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('rend la réponse du réseau même si le stockage est plein', async () => {
    expect((await navigate('/offline-pos', { online: true, full: true })).text).toBe('réseau');
  });
});

describe('adresses de synchronisation', () => {
  it('ne sont pas redirigées vers la connexion (elles répondent elles-mêmes)', () => {
    expect(routeAccess('/api/sync/push', false)).toBeNull();
    expect(routeAccess('/api/syncx', false)).not.toBeNull();
  });

  it('refusent une demande venue d’un autre site', () => {
    const headers = (origin: string | null, host = 'qp.test') => new Headers({ host, ...(origin ? { origin } : {}) });
    expect(sameOrigin(headers('https://qp.test'))).toBe(true);
    expect(sameOrigin(headers('https://pirate.test'))).toBe(false);
    expect(sameOrigin(headers(null))).toBe(false);
    expect(sameOrigin(headers('null'))).toBe(false);
  });
});
