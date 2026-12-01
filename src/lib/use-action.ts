'use client';

import { useCallback, useRef, useState } from 'react';
import { describeError, type ErrorDescription } from '@/lib/errors';

/**
 * Exécute une action en montrant qu'elle est en cours : `pending` sert au bouton,
 * un second clic est ignoré, et une erreur devient un message lisible.
 */
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<void> | void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const running = useRef(false);

  const run = useCallback(
    async (...args: A) => {
      if (running.current) return;
      running.current = true;
      setPending(true);
      setError(null);
      try {
        await action(...args);
      } catch (cause) {
        setError(describeError(cause as { code?: string; message?: string }));
      } finally {
        running.current = false;
        setPending(false);
      }
    },
    [action],
  );

  return { run, pending, error };
}
