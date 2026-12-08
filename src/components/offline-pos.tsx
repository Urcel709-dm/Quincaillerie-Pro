'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppLink } from '@/components/app-link';
import { BackupButton } from '@/components/backup-button';
import { Pos, type PosAdapter } from '@/components/pos';
import { SyncBanner } from '@/components/sync-banner';
import { useSync } from '@/components/sync-provider';
import { useQueueSale, localSearch } from '@/components/use-queue-sale';
import { Badge } from '@/components/ui/badge';
import { catalogReady, latestRate } from '@/lib/offline/db';

/**
 * Caisse hors ligne : aucune donnée du serveur, tout vient de la copie locale.
 * Cette page est conservée par le navigateur pour s'ouvrir sans réseau.
 */
export function OfflinePos() {
  const { profile, device, userId } = useSync();
  const queueSale = useQueueSale();
  const [rate, setRate] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!device) return;
    let alive = true;
    void Promise.all([catalogReady(device.branchId), latestRate()]).then(([catalog, latest]) => {
      if (!alive) return;
      setReady(catalog);
      setRate(latest?.cdfPerUsd ?? null);
    });
    return () => {
      alive = false;
    };
  }, [device]);

  const adapter = useMemo<PosAdapter>(
    () => ({ ...localSearch, createSale: (input) => queueSale(input) }),
    [queueSale],
  );

  if (!profile || !device || !userId) {
    return (
      <main className="mx-auto max-w-xl space-y-3 p-6">
        <h1 className="text-2xl font-bold">Caisse hors ligne</h1>
        <p className="text-sm text-muted-foreground">
          Cet appareil n’est pas encore préparé. Connectez-vous avec du réseau et ouvrez la caisse une fois : le catalogue sera copié ici.
        </p>
        <BackupButton />
        <AppLink href="/pos" className="font-semibold underline">Ouvrir la caisse</AppLink>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-24">
      <SyncBanner />
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">Caisse hors ligne</h1>
          <Badge>{profile.branch.code} · {profile.branch.name}</Badge>
          <a href="/local" className="ml-auto text-sm font-semibold underline">Consulter les données</a>
        </div>
        {ready === false ? (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            Le catalogue n’a pas encore été copié sur cet appareil : connectez-vous au réseau pour le charger.
          </p>
        ) : null}
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          Les stocks affichés sont estimés : ils tiennent compte des ventes de cet appareil encore à envoyer, pas de celles des autres appareils.
          {' '}Les paiements en espèces comptent dans la caisse dès l’envoi.
        </p>
        <Pos
          branchId={profile.branch.id}
          rate={rate}
          canPay={profile.flags.canPay}
          canOverride={profile.flags.canOverride}
          canDiscount={profile.flags.canDiscount}
          canCredit={profile.flags.canCredit}
          openCash={['CDF', 'USD']}
          drafts={[]}
          adapter={adapter}
        />
        <p className="text-sm">
          <AppLink href="/sync" className="font-semibold underline">Synchronisation</AppLink>
        </p>
      </div>
    </div>
  );
}
