'use client';

import { AppLink } from '@/components/app-link';
import { useSync } from '@/components/sync-provider';

/**
 * Bandeau permanent : en ligne ou hors ligne, nombre en attente, nombre en échec.
 * Discret quand tout va bien (rien d'affiché si en ligne et file vide).
 */
export function SyncBanner() {
  const { online, counts, syncing, error, signInNeeded, device } = useSync();
  if (online && counts.pending === 0 && counts.failed === 0 && !error) return null;

  const parts: string[] = [];
  if (!online) parts.push('Hors ligne : les ventes sont gardées sur cet appareil');
  else if (syncing) parts.push('Synchronisation…');
  if (counts.pending > 0) parts.push(`${counts.pending} en attente`);
  if (counts.failed > 0) parts.push(`${counts.failed} en échec`);

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-warning-muted px-4 py-2 text-sm text-warning">
      <span className="font-semibold">{parts.join(' · ') || 'Synchronisation'}</span>
      {online && error ? <span>{error}</span> : null}
      {signInNeeded ? (
        <AppLink href="/login" className="font-semibold underline">Se reconnecter</AppLink>
      ) : null}
      <span className="ml-auto flex gap-3">
        {/* Chargement complet : sans réseau, c'est la copie gardée qui s'ouvre. */}
        {!online && device ? <a href="/local" className="font-semibold underline">Consulter les données</a> : null}
        {device || counts.failed > 0 || counts.pending > 0 ? (
          <AppLink href="/sync" className="font-semibold underline">Détails</AppLink>
        ) : null}
      </span>
    </div>
  );
}
