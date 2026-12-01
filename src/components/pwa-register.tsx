'use client';

import { useEffect } from 'react';

/** Active le service worker (version de production uniquement). */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
      // L'application reste utilisable en ligne sans lui.
    });
  }, []);
  return null;
}
