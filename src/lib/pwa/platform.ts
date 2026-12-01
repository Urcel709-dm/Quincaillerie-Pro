export type Platform = 'android' | 'ios' | 'mac-safari' | 'desktop' | 'other';

/** Sert uniquement à afficher la bonne marche à suivre pour l'installation. */
export function detectPlatform(userAgent: string, touchPoints = 0): Platform {
  if (/android/i.test(userAgent)) return 'android';
  // Un iPad récent se présente comme un Mac, mais il a un écran tactile.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && touchPoints > 1)) return 'ios';
  if (/edg\/|chrome\//i.test(userAgent)) return 'desktop';
  if (/macintosh/i.test(userAgent) && /safari\//i.test(userAgent)) return 'mac-safari';
  return 'other';
}

/** Version de Chrome (ou du moteur Chromium), si elle est annoncée. */
export function chromeVersion(userAgent: string): number | null {
  const match = /(?:chrome|chromium|crios)\/(\d+)/i.exec(userAgent);
  return match ? Number(match[1]) : null;
}

/** Version minimale demandée par la mise en forme (Tailwind CSS 4). */
export const MIN_CHROME = 111;
