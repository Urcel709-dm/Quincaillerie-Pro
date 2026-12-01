'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** Identité du navigateur ; vide pendant le rendu serveur. */
export function useUserAgent() {
  const userAgent = useSyncExternalStore(never, () => navigator.userAgent, () => '');
  const touchPoints = useSyncExternalStore(never, () => navigator.maxTouchPoints, () => 0);
  return { userAgent, touchPoints };
}
