// Qui peut ouvrir quelle adresse. Contrôle « optimiste » du proxy : il évite
// d'afficher un écran à quelqu'un qui n'est pas connecté. La vraie protection
// des données reste dans la base (droits et RLS).

const PUBLIC = ['/login', '/register', '/forgot-password', '/auth', '/invitation'];

const isPublic = (pathname: string) =>
  PUBLIC.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

export type RouteDecision = { redirect: string; next?: string } | null;

export function routeAccess(pathname: string, authenticated: boolean): RouteDecision {
  // La synchronisation répond elle-même « session expirée » : une redirection serait illisible.
  if (pathname.startsWith('/api/sync/')) return null;
  if (pathname === '/') return authenticated ? { redirect: '/dashboard' } : null;
  if (authenticated) {
    // Déjà connecté : inutile de revoir les écrans de connexion.
    return ['/login', '/register', '/forgot-password'].includes(pathname) ? { redirect: '/dashboard' } : null;
  }
  return isPublic(pathname) ? null : { redirect: '/login', next: pathname };
}

/**
 * Adresse de retour reçue dans un lien : uniquement un chemin de ce site. Refuse
 * « https://autre.site », « //autre.site » et « /\autre.site ».
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (/[\u0000-\u001f]/.test(value)) return null;
  return value;
}
