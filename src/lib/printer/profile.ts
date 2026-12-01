// Réglages d'impression, propres à chaque appareil.

import { z } from 'zod';

export const PROFILE_KEY = 'qp-printer';

const schema = z.object({
  width: z.union([z.literal(58), z.literal(80)]),
  transport: z.enum(['rawbt', 'system']),
  encoding: z.enum(['ascii', 'cp858', 'utf8']),
  feed: z.number().int().min(0).max(8),
  cut: z.boolean(),
});

export type PrinterProfile = z.infer<typeof schema>;

export const columnsFor = (width: PrinterProfile['width']) => (width === 58 ? 32 : 48);

/** Sur Android : RawBT, petit rouleau, sans accents (lisible partout). */
export function defaultProfile(android: boolean): PrinterProfile {
  return { width: 58, transport: android ? 'rawbt' : 'system', encoding: 'ascii', feed: 3, cut: false };
}

/** Un réglage illisible ou ancien est remplacé par les valeurs par défaut. */
export function parseProfile(stored: string | null, android: boolean): PrinterProfile {
  const fallback = defaultProfile(android);
  if (!stored) return fallback;
  try {
    const result = schema.safeParse({ ...fallback, ...(JSON.parse(stored) as object) });
    return result.success ? result.data : fallback;
  } catch {
    return fallback;
  }
}

const CHANGE = 'qp-printer-change';
let memory: string | null = null;

export function readStoredProfile(): string | null {
  try {
    return window.localStorage.getItem(PROFILE_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function saveProfile(profile: PrinterProfile) {
  memory = JSON.stringify(profile);
  try {
    window.localStorage.setItem(PROFILE_KEY, memory);
  } catch {
    // Réglage valable jusqu'à la fermeture de la page.
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function subscribeProfile(onChange: () => void) {
  window.addEventListener(CHANGE, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener('storage', onChange);
  };
}
