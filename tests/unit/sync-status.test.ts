import { describe, expect, it } from 'vitest';
import { NO_NETWORK } from '@/lib/sync/model';
import { lastSyncText, syncStatus, type SyncState } from '@/lib/sync/status';

const now = new Date(2026, 11, 8, 15, 0).getTime();
const state = (change: Partial<SyncState> = {}): SyncState => ({
  online: true, syncing: false, signInNeeded: false, error: null,
  counts: { pending: 0, failed: 0, synced: 0 }, lastSync: new Date(2026, 11, 8, 14, 32).getTime(), ...change,
});

describe('indicateur de synchronisation', () => {
  it('dit synchronisé quand rien n’attend', () => {
    expect(syncStatus(state(), now)).toMatchObject({ kind: 'synced', title: 'En ligne · Synchronisé', details: ['dernière synchro à 14:32'], canRetry: false });
    expect(syncStatus(state({ lastSync: null }), now).title).toBe('En ligne');
  });

  it('compte les opérations en attente et propose de les envoyer', () => {
    const status = syncStatus(state({ counts: { pending: 3, failed: 0, synced: 0 } }), now);
    expect(status).toMatchObject({ kind: 'pending', canRetry: true });
    expect(status.details[0]).toBe('3 opération(s) en attente');
  });

  it('distingue hors connexion, serveur injoignable, envoi, erreur et session expirée', () => {
    expect(syncStatus(state({ online: false, syncing: true }), now)).toMatchObject({ title: 'Hors connexion', canRetry: false });
    expect(syncStatus(state({ error: NO_NETWORK }), now)).toMatchObject({ kind: 'offline', title: 'Serveur injoignable', canRetry: true });
    expect(syncStatus(state({ syncing: true, error: 'x' }), now).kind).toBe('syncing');
    expect(syncStatus(state({ error: 'Appareil non autorisé.' }), now).details).toContain('Appareil non autorisé.');
    expect(syncStatus(state({ counts: { pending: 0, failed: 1, synced: 0 } }), now).title).toBe('Erreur de synchronisation');
    expect(syncStatus(state({ signInNeeded: true, error: 'x' }), now)).toMatchObject({ title: 'Session expirée', canRetry: false });
  });

  it('donne le jour quand la dernière synchro est ancienne', () => {
    expect(lastSyncText(new Date(2026, 11, 6, 9, 5).getTime(), now)).toBe('dernière synchro le 06/12 à 09:05');
  });
});
