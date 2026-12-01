'use client';

import { CircleCheck, Download } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loading } from '@/components/ui/spinner';
import { promptInstall, readInstallState, subscribeInstall } from '@/lib/pwa/install';
import { detectPlatform, type Platform } from '@/lib/pwa/platform';
import { useAction } from '@/lib/use-action';
import { useUserAgent } from '@/lib/use-user-agent';
import { cn } from '@/lib/utils';

const GUIDES: { platform: Platform; title: string; steps: string[] }[] = [
  {
    platform: 'android',
    title: 'Téléphone ou POS Android',
    steps: [
      'Ouvrez cette adresse dans Google Chrome.',
      'Touchez le menu ⋮ en haut à droite.',
      'Choisissez « Installer l’application » (ou « Ajouter à l’écran d’accueil », puis « Installer »).',
      'L’icône Quincaillerie Pro apparaît avec vos applications.',
    ],
  },
  {
    platform: 'ios',
    title: 'iPhone et iPad',
    steps: [
      'Ouvrez cette adresse dans Safari.',
      'Touchez le bouton Partager (carré avec une flèche vers le haut).',
      'Choisissez « Sur l’écran d’accueil », puis « Ajouter ».',
      'L’application s’ouvre en plein écran avec son logo.',
    ],
  },
  {
    platform: 'desktop',
    title: 'Ordinateur Windows, Mac ou Linux (Chrome ou Edge)',
    steps: [
      'Ouvrez cette adresse dans Google Chrome ou Microsoft Edge.',
      'Cliquez sur l’icône d’installation à droite de la barre d’adresse, ou dans le menu ⋮ « Installer Quincaillerie Pro ».',
      'L’application s’ouvre dans sa propre fenêtre et se retrouve dans le menu Démarrer ou les Applications.',
    ],
  },
  {
    platform: 'mac-safari',
    title: 'Mac avec Safari',
    steps: ['Dans le menu « Fichier », choisissez « Ajouter au Dock ».'],
  },
];

export function InstallApp() {
  const state = useSyncExternalStore(subscribeInstall, readInstallState, () => null);
  const { userAgent, touchPoints } = useUserAgent();
  const { run, pending, error } = useAction(promptInstall);

  if (state === null || !userAgent) return <Loading label="Vérification de l’appareil…" className="min-h-32" />;

  if (state === 'installed') {
    return (
      <Card className="flex items-center gap-3 bg-success-muted text-success">
        <CircleCheck aria-hidden className="size-6 shrink-0" />
        <p className="font-semibold">L’application est installée sur cet appareil.</p>
      </Card>
    );
  }

  const current = detectPlatform(userAgent, touchPoints);
  // L'appareil utilisé passe en premier.
  const guides = [...GUIDES].sort((a, b) => Number(b.platform === current) - Number(a.platform === current));

  return (
    <div className="space-y-4">
      {state === 'ready' ? (
        <Card className="space-y-3">
          <Button size="lg" className="w-full" pending={pending} onClick={() => run()}>
            {pending ? null : <Download aria-hidden className="size-5" />}
            {pending ? 'Installation en cours…' : 'Installer l’application'}
          </Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error.title}</p> : null}
        </Card>
      ) : null}
      {guides.map((guide) => (
        <Card key={guide.platform} className={cn('space-y-2', guide.platform === current && 'border-2 border-primary')}>
          <h2 className="font-bold">
            {guide.title}
            {guide.platform === current ? <span className="font-normal text-muted-foreground"> — votre appareil</span> : null}
          </h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>
      ))}
    </div>
  );
}
