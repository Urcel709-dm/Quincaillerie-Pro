'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { getPin, getProfile, savePin } from '@/lib/offline/db';
import { unlockedKey } from '@/lib/offline/lock';
import { checkPin } from '@/lib/offline/pin';

/** Au-delà de cette durée en arrière-plan, le code est redemandé. */
const AWAY_MS = 5 * 60_000;

type State = 'loading' | 'open' | 'locked';

const remembered = (userId: string) => {
  try {
    return window.sessionStorage.getItem(unlockedKey(userId)) === '1';
  } catch {
    return false;
  }
};

const remember = (userId: string, open: boolean) => {
  try {
    if (open) window.sessionStorage.setItem(unlockedKey(userId), '1');
    else window.sessionStorage.removeItem(unlockedKey(userId));
  } catch {
    // Stockage refusé : le code sera redemandé.
  }
};

/**
 * Demande le code PIN (s'il y en a un) avant les écrans ouverts sans serveur. Après
 * un premier déverrouillage, l'écran reste en place, seulement caché : une vente en
 * cours n'est pas perdue.
 */
export function PinGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>('loading');
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let hiddenAt: number | null = null;
    const decide = async () => {
      const userId = (await getProfile())?.userId ?? null;
      user.current = userId;
      const locked = userId !== null && (await getPin(userId)) !== undefined && !remembered(userId);
      if (!alive) return;
      setState(locked ? 'locked' : 'open');
      if (!locked) setOpened(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null && Date.now() - hiddenAt > AWAY_MS && user.current) {
        remember(user.current, false);
        void decide().catch(() => {});
      }
    };
    void decide().catch(() => {
      // Base locale illisible : les écrans l'expliqueront eux-mêmes.
      if (alive) {
        setState('open');
        setOpened(true);
      }
    });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const userId = user.current;
    if (busy || !userId) return;
    const form = event.currentTarget;
    setBusy(true);
    try {
      const record = await getPin(userId);
      const result = record ? await checkPin(record, String(new FormData(form).get('pin') ?? ''), Date.now()) : null;
      if (result) await savePin(userId, result.record);
      if (!result || result.ok) {
        remember(userId, true);
        setError(null);
        setState('open');
        setOpened(true);
        return;
      }
      form.reset();
      setError(result.wait ? `Trop d’essais : réessayez dans ${Math.ceil(result.wait / 1000)} secondes.` : 'Code incorrect.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {state === 'loading' ? <p role="status" className="p-6 text-sm text-muted-foreground">Chargement…</p> : null}
      {state === 'locked' ? (
        <main className="mx-auto max-w-sm space-y-4 p-6">
          <h1 className="text-2xl font-bold">Code PIN</h1>
          <form onSubmit={submit} className="space-y-3">
            <Field id="pin" label="Saisissez votre code" type="password" inputMode="numeric" autoComplete="off" required autoFocus error={error ?? undefined} />
            <Button type="submit" disabled={busy}>Ouvrir</Button>
          </form>
          <p className="text-sm text-muted-foreground">
            Code oublié : avec du réseau, ouvrez <a href="/sync" className="font-semibold underline">Synchronisation</a> et choisissez un nouveau code.
          </p>
        </main>
      ) : null}
      {opened ? <div hidden={state !== 'open'}>{children}</div> : null}
    </>
  );
}
