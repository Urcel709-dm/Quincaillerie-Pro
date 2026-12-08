/** Vrai si la requête vient bien d'une page de ce site (en-tête « Origin » posé par le navigateur). */
export function sameOrigin(headers: { get(name: string): string | null }): boolean {
  const origin = headers.get('origin');
  const host = headers.get('x-forwarded-host') ?? headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
