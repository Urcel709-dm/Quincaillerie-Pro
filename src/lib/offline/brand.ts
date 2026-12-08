'use client';

// Logo de l'entreprise pour les documents imprimés. Gardé sur l'appareil après la
// première lecture : un reçu fait sans réseau garde son logo.

import { loadLogo } from '@/lib/offline/api';
import { getCachedLogo, saveCachedLogo } from '@/lib/offline/db';

/** Le logo en « data URL », ou nul (pas de logo, illisible, ou jamais chargé et hors ligne). */
export async function resolveLogo(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  try {
    const cached = await getCachedLogo(path);
    if (cached) return cached;
  } catch {
    // Base locale indisponible : on tente le serveur.
  }
  try {
    const answer = await loadLogo(path);
    const url = answer.ok ? answer.data : null;
    if (url) await saveCachedLogo(path, url).catch(() => undefined);
    return url;
  } catch {
    return null;
  }
}
