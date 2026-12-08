'use client';

import { AppLink } from '@/components/app-link';
import { useSync } from '@/components/sync-provider';
import { syncStatus, type SyncStatus } from '@/lib/sync/status';

const TONE: Record<SyncStatus['kind'], string> = {
  synced: 'bg-success-muted text-success',
  syncing: 'bg-muted text-muted-foreground',
  pending: 'bg-warning-muted text-warning',
  offline: 'bg-warning-muted text-warning',
  error: 'bg-destructive/10 text-destructive',
};

/**
 * Indicateur permanent : en ligne, hors connexion, synchronisation, synchronisé ou
 * erreur, avec le nombre en attente. Absent d'un appareil qui n'a rien à synchroniser.
 */
export function SyncBanner() {
  const { online, counts, syncing, error, signInNeeded, lastSync, device, syncNow } = useSync();
  if (!device && online && counts.pending === 0 && counts.failed === 0 && !error) return null;

  const status = syncStatus({ online, syncing, signInNeeded, error, counts, lastSync });

  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-sm ${TONE[status.kind]}`}>
      <span className="font-semibold">{status.title}</span>
      {status.details.length ? <span className="text-xs">{status.details.join(' · ')}</span> : null}
      <span className="ml-auto flex gap-3">
        {signInNeeded ? <AppLink href="/login" className="font-semibold underline">Se reconnecter</AppLink> : null}
        {status.canRetry ? (
          <button type="button" onClick={() => void syncNow()} className="font-semibold underline">Synchroniser</button>
        ) : null}
        {/* Chargement complet : sans réseau, c'est la copie gardée qui s'ouvre. */}
        {status.kind === 'offline' && device ? <a href="/local" className="font-semibold underline">Consulter les données</a> : null}
        <AppLink href="/sync" className="font-semibold underline">Détails</AppLink>
      </span>
    </div>
  );
}
