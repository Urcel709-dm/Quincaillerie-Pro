export type Platform = 'android' | 'ios' | 'mac-safari' | 'desktop' | 'other';

/** Sert à choisir la fenêtre d'installation adaptée à l'appareil. */
export function detectPlatform(userAgent: string, touchPoints = 0): Platform {
  // Firefox ne propose pas d'installation, sur Android comme sur ordinateur.
  if (/firefox\//i.test(userAgent)) return 'other';
  if (/android/i.test(userAgent)) return 'android';
  // Un iPad récent se présente comme un Mac, mais il a un écran tactile.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && touchPoints > 1)) return 'ios';
  if (/edg\/|chrome\//i.test(userAgent)) return 'desktop';
  if (/macintosh/i.test(userAgent) && /safari\//i.test(userAgent)) return 'mac-safari';
  return 'other';
}

/** Page ouverte à l'intérieur d'une autre application : installation impossible. */
export function isInAppBrowser(userAgent: string): boolean {
  return /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|BytedanceWebview|musical_ly/i.test(userAgent);
}

/** Adresse Android qui rouvre la page dans Google Chrome. */
export function chromeIntentUrl(page: string): string {
  const { host, pathname, search, protocol } = new URL(page);
  return `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};package=com.android.chrome;end`;
}

/** Version de Chrome (ou du moteur Chromium), si elle est annoncée. */
export function chromeVersion(userAgent: string): number | null {
  const match = /(?:chrome|chromium|crios)\/(\d+)/i.exec(userAgent);
  return match ? Number(match[1]) : null;
}

/** Version minimale demandée par la mise en forme (Tailwind CSS 4). */
export const MIN_CHROME = 111;
