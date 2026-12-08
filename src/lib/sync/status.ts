// L'état affiché en permanence : où en est cet appareil. Fonction pure.

import { NO_NETWORK, type Counts } from '@/lib/sync/model';

export type SyncState = {
  online: boolean;
  syncing: boolean;
  signInNeeded: boolean;
  error: string | null;
  counts: Counts;
  /** Dernière synchronisation complète et réussie. */
  lastSync: number | null;
};

export type SyncStatus = {
  kind: 'offline' | 'syncing' | 'error' | 'pending' | 'synced';
  title: string;
  details: string[];
  /** Un nouvel essai a un sens. */
  canRetry: boolean;
};

const two = (n: number) => String(n).padStart(2, '0');

export function lastSyncText(at: number, now: number): string {
  const date = new Date(at);
  const hour = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return date.toDateString() === new Date(now).toDateString()
    ? `dernière synchro à ${hour}`
    : `dernière synchro le ${two(date.getDate())}/${two(date.getMonth() + 1)} à ${hour}`;
}

export function syncStatus(state: SyncState, now = Date.now()): SyncStatus {
  const { online, syncing, signInNeeded, error, counts, lastSync } = state;
  const unreachable = online && error === NO_NETWORK;
  const [kind, title]: [SyncStatus['kind'], string] =
    !online ? ['offline', 'Hors connexion']
    : syncing ? ['syncing', 'Synchronisation en cours…']
    : signInNeeded ? ['error', 'Session expirée']
    : unreachable ? ['offline', 'Serveur injoignable']
    : error || counts.failed > 0 ? ['error', 'Erreur de synchronisation']
    : counts.pending > 0 ? ['pending', 'En ligne']
    : lastSync ? ['synced', 'En ligne · Synchronisé']
    : ['synced', 'En ligne'];

  const details = [
    counts.pending > 0 ? `${counts.pending} opération(s) en attente` : null,
    counts.failed > 0 ? `${counts.failed} en échec` : null,
    kind === 'offline' ? 'les saisies sont gardées sur cet appareil' : null,
    kind === 'error' && error && !unreachable ? error : null,
    lastSync ? lastSyncText(lastSync, now) : null,
  ].filter((text): text is string => text !== null);

  return { kind, title, details, canRetry: online && !syncing && !signInNeeded && (Boolean(error) || counts.pending > 0) };
}
