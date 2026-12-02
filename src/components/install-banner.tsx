'use client';

import { CircleCheck, Download, Share, SquarePlus, X } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { bannerView, GIVE_UP_AFTER_MS, type BannerView } from '@/lib/pwa/banner';
import {
  closeInstallDone,
  postponeInstall,
  promptInstall,
  readDismissedAt,
  readInstallState,
  readRequested,
  subscribeInstall,
} from '@/lib/pwa/install';
import { chromeIntentUrl, detectPlatform, isInAppBrowser } from '@/lib/pwa/platform';
import { useAction } from '@/lib/use-action';
import { useUserAgent } from '@/lib/use-user-agent';

/** Temps réellement passé sur la page : il ne compte pas quand elle est cachée. */
function useWaitedTooLong(active: boolean) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!active) return;
    let visible = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      visible += 1000;
      if (visible >= GIVE_UP_AFTER_MS) setExpired(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return expired;
}

function Body({ view }: { view: BannerView }) {
  const { run, pending, error } = useAction(promptInstall);

  switch (view) {
    case 'done':
      return (
        <p className="flex items-center gap-2 text-sm font-semibold text-success">
          <CircleCheck aria-hidden className="size-5 shrink-0" />
          Installation lancée. Ouvrez Quincaillerie Pro depuis votre écran d’accueil ou vos applications.
        </p>
      );
    case 'ready':
      return (
        <>
          <Button size="lg" className="w-full" pending={pending} onClick={() => run()}>
            {pending ? null : <Download aria-hidden className="size-5" />}
            {pending ? 'Installation…' : 'Installer'}
          </Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error.title}</p> : null}
        </>
      );
    case 'waiting':
      return (
        <div role="status" className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Spinner className="size-4" />
            Préparation de l’installation…
          </p>
          <p className="text-sm text-muted-foreground">
            Continuez à utiliser l’application : le bouton « Installer » apparaît ici après environ 30 secondes.
          </p>
        </div>
      );
    case 'blocked':
      return (
        <p className="text-sm">
          Le navigateur ne propose pas encore l’installation. Ouvrez son menu <strong>⋮</strong> puis{' '}
          <strong>Installer l’application</strong> (et non « Ajouter à l’écran d’accueil », qui ne crée qu’un raccourci). Si un ancien raccourci existe, supprimez-le d’abord.
        </p>
      );
    case 'ios':
      return (
        <p className="text-sm">
          Sur iPhone et iPad, touchez <Share aria-label="Partager" className="inline size-5 align-text-bottom" />{' '}
          <strong>Partager</strong>, puis <SquarePlus aria-hidden className="inline size-5 align-text-bottom" />{' '}
          <strong>Sur l’écran d’accueil</strong>.
        </p>
      );
    case 'mac':
      return (
        <p className="text-sm">
          Dans Safari, menu <strong>Fichier</strong>, puis <strong>Ajouter au Dock</strong>.
        </p>
      );
    case 'in-app':
      return (
        <>
          <p className="text-sm">Pour installer l’application, ouvrez cette page dans votre navigateur.</p>
          {/android/i.test(navigator.userAgent) ? (
            <Button size="lg" className="w-full" onClick={() => { window.location.href = chromeIntentUrl(window.location.href); }}>
              Ouvrir dans Chrome
            </Button>
          ) : null}
        </>
      );
    case 'unsupported':
      return <p className="text-sm">Pour installer l’application, ouvrez cette adresse dans Chrome ou Edge.</p>;
    case 'hidden':
      return null;
  }
}

/**
 * Proposition d'installation, affichée dès la première ouverture dans un
 * navigateur. Elle ne bloque pas l'écran et disparaît une fois l'application
 * installée.
 */
export function InstallBanner() {
  const state = useSyncExternalStore(subscribeInstall, readInstallState, () => null);
  const dismissedAt = useSyncExternalStore(subscribeInstall, readDismissedAt, () => null);
  const requested = useSyncExternalStore(subscribeInstall, readRequested, () => false);
  const { userAgent, touchPoints } = useUserAgent();
  // L'heure est figée à l'ouverture : elle ne sert qu'à dater le dernier refus.
  const [openedAt] = useState(() => Date.now());

  const input = state && userAgent
    ? {
        state,
        platform: detectPlatform(userAgent, touchPoints),
        inApp: isInAppBrowser(userAgent),
        dismissedAt,
        // Un refus fait pendant cette visite est forcément récent.
        now: Math.max(openedAt, dismissedAt ?? 0),
        requested,
      }
    : null;
  const waiting = input !== null && bannerView({ ...input, waitedTooLong: false }) === 'waiting';
  const waitedTooLong = useWaitedTooLong(waiting);

  if (!input) return null;
  const view = bannerView({ ...input, waitedTooLong });
  if (view === 'hidden') return null;

  return (
    <aside
      aria-label="Installer l’application"
      className="fixed inset-x-3 bottom-20 z-50 space-y-3 rounded-2xl border-2 border-primary bg-card p-4 text-foreground shadow-2xl md:inset-x-auto md:right-4 md:bottom-4 md:w-96"
    >
      <div className="flex items-start gap-3">
        <Image src="/icons/icon-192.png" alt="" width={48} height={48} unoptimized />
        <div className="min-w-0 flex-1">
          <p className="font-bold">Installer Quincaillerie Pro</p>
          <p className="text-sm text-muted-foreground">Une application avec son icône, en plein écran.</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="-mt-1 -mr-1 px-2"
          aria-label={view === 'done' ? 'Fermer' : 'Plus tard'}
          onClick={view === 'done' ? closeInstallDone : postponeInstall}
        >
          <X aria-hidden className="size-5" />
        </Button>
      </div>
      <Body view={view} />
    </aside>
  );
}
