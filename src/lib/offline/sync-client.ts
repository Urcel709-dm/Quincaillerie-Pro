'use client';

// Colle entre la base locale, le moteur de synchro et les actions serveur.
// Tout ce qui touche au réseau passe par `src/lib/offline/api.ts`.

import {
  acceptProfile,
  catalogReady,
  getDevice,
  getProfile,
  historyStore,
  localDb,
  markSynced,
  outboxStore,
  pruneHistory,
  pruneSynced,
  pullStore,
  requestPersistence,
  revokeAccess,
  saveDevice,
  type DeviceInfo,
  type OfflineProfile,
} from '@/lib/offline/db';
import { loadOfflineProfile, pullCatalog, pullHistory, pushOperations, registerDevice } from '@/lib/offline/api';
import { resolveLogo } from '@/lib/offline/brand';
import { pullChanges, pushOutbox, refreshFailed, type PullPage, type PushReport } from '@/lib/sync/engine';
import { isNetworkError, NO_NETWORK } from '@/lib/sync/model';

class SyncFailure extends Error {
  constructor(
    message: string,
    readonly signIn = false,
  ) {
    super(message);
  }
}

export type SyncOutcome = {
  push: PushReport | null;
  pulledRows: number;
  /** Raison lisible de l'échec, sinon null. */
  error: string | null;
  /** La session a expiré : se reconnecter avec ce compte. */
  signIn: boolean;
  /** Pas d'appareil préparé : rien à synchroniser. */
  noDevice: boolean;
};

/**
 * Envoie la file de `userId` puis met le catalogue à jour. Ne lève jamais d'erreur :
 * le résultat dit ce qui s'est passé. Rien n'est perdu en cas d'échec.
 */
export async function runSync(userId: string): Promise<SyncOutcome> {
  const device = await getDevice();
  if (!device) return { push: null, pulledRows: 0, error: null, signIn: false, noDevice: true };

  // Les droits d'abord : un droit retiré efface la copie avant tout nouvel échange.
  const revoked = await refreshRights(userId, device.branchId);

  const state: { failure: SyncFailure | null } = { failure: null };
  let push: PushReport | null = null;
  const transport = {
    push: async (ops: Parameters<typeof pushOperations>[0]['ops']) => {
      const result = await pushOperations({ deviceId: device.id, userId, ops });
      if (!result.ok) {
        state.failure = new SyncFailure(result.error, result.signIn);
        throw state.failure;
      }
      return result.data;
    },
  };
  try {
    push = await pushOutbox(outboxStore, transport, userId);
    // Avant la réception : le stock reçu tient compte des décisions du responsable.
    if (!state.failure && !push.networkError) await refreshFailed(outboxStore, transport, userId);
  } catch (error) {
    // pushOutbox ne laisse pas passer d'erreur ; garde-fou.
    state.failure ??= new SyncFailure(isNetworkError(error) ? NO_NETWORK : 'Envoi impossible pour le moment.');
  }
  if (push?.networkError && !state.failure) state.failure = new SyncFailure(NO_NETWORK);
  if (state.failure) {
    const f = state.failure;
    // Un accès retiré fait aussi échouer l'envoi : c'est la vraie raison à afficher.
    return { push, pulledRows: 0, error: revoked ?? f.message, signIn: revoked ? false : f.signIn, noDevice: false };
  }

  // La file est partie ; sans accès, rien n'est retéléchargé.
  if (revoked) return { push, pulledRows: 0, error: revoked, signIn: false, noDevice: false };

  let pulledRows = 0;
  try {
    const result = await pullChanges(pullStore(device.branchId), {
      pull: async (cursor) => {
        const page = await pullCatalog({ branchId: device.branchId, xid: cursor.xid, seq: cursor.seq });
        if (!page.ok) throw new SyncFailure(page.error, page.signIn);
        return page.data satisfies PullPage;
      },
    });
    pulledRows = result.rows;
  } catch (error) {
    const signIn = error instanceof SyncFailure && error.signIn;
    const message = error instanceof SyncFailure ? error.message : isNetworkError(error) ? NO_NETWORK : 'Mise à jour du catalogue impossible pour le moment.';
    return { push, pulledRows, error: message, signIn, noDevice: false };
  }
  await pruneSynced();
  const history = await syncHistory(userId, device.branchId);
  if (!history.error) await markSynced(userId);
  return { push, pulledRows, error: history.error, signIn: history.signIn, noDevice: false };
}

/** Renvoie la raison si l'accès de `userId` est retiré. Une panne ne change rien. */
async function refreshRights(userId: string, branchId: string): Promise<string | null> {
  const profile = await loadOfflineProfile(branchId).catch(() => null);
  if (!profile) return null;
  if (profile.ok) {
    if (profile.data.userId === userId) await acceptProfile(profile.data);
    return null;
  }
  if (profile.revoked !== userId) return null;
  await revokeAccess(userId);
  return profile.error;
}

/** Met à jour la copie de l'historique de cette personne. Les ventes sont déjà parties à ce stade. */
async function syncHistory(userId: string, branchId: string): Promise<{ error: string | null; signIn: boolean }> {
  const profile = await getProfile();
  // Sans profil à son nom, on ne sait pas à quels droits correspond la copie.
  if (profile?.userId !== userId) return { error: null, signIn: false };
  const store = historyStore(userId, branchId, profile.rights ?? '');
  try {
    await pullChanges(store, {
      pull: async (cursor) => {
        const page = await pullHistory({ branchId, xid: cursor.xid, seq: cursor.seq });
        if (!page.ok) throw new SyncFailure(page.error, page.signIn);
        return page.data ?? { after_xid: cursor.xid, after_seq: cursor.seq, count: 0, sales: [], purchases: [], suppliers: [], expense_categories: [], expenses: [], movements: [] };
      },
    });
    await pruneHistory();
    return { error: null, signIn: false };
  } catch (error) {
    if (error instanceof SyncFailure) return { error: error.message, signIn: error.signIn };
    return { error: isNetworkError(error) ? NO_NETWORK : 'Mise à jour de l’historique impossible pour le moment.', signIn: false };
  }
}

export type PrepareResult = { ok: true; device: DeviceInfo; profile: OfflineProfile } | { ok: false; error: string };

const unsentCount = async (): Promise<number> =>
  localDb().outbox.filter((op) => op.state === 'pending' || op.state === 'syncing' || op.state === 'conflict' || op.state === 'rejected').count();

/**
 * Prépare l'appareil pour une boutique : enregistrement, profil (entreprise, droits) et
 * catalogue. À faire en ligne. Refusé tant que des ventes d'une autre boutique attendent.
 */
export async function prepareDevice(branchId: string, label: string): Promise<PrepareResult> {
  const profile = await loadOfflineProfile(branchId).catch(() => null);
  if (!profile) return { ok: false, error: NO_NETWORK };
  if (!profile.ok) {
    if (profile.revoked) await revokeAccess(profile.revoked);
    return { ok: false, error: profile.error };
  }

  let device = await getDevice();
  if (device && device.branchId !== branchId) {
    if ((await unsentCount()) > 0) {
      return { ok: false, error: 'Des ventes de l’autre boutique attendent encore : envoyez-les (ou faites-les arbitrer) avant de changer de boutique.' };
    }
    device = undefined;
  }
  if (!device) {
    const id = crypto.randomUUID();
    const registered = await registerDevice({ deviceId: id, branchId, label, platform: 'web' }).catch(() => null);
    if (!registered) return { ok: false, error: NO_NETWORK };
    if (!registered.ok) return { ok: false, error: registered.error };
    device = { id, code: registered.data.code, branchId };
    await saveDevice(device);
  }
  await acceptProfile(profile.data);
  // Le logo est gardé sur l'appareil pour les reçus faits sans réseau.
  void resolveLogo(profile.data.company.logo_path);
  await requestPersistence();
  return { ok: true, device, profile: profile.data };
}

export { catalogReady, getDevice, getProfile };

/**
 * Fait charger la caisse hors ligne et la consultation par le navigateur (le service
 * worker les garde), avec leurs fichiers : sans cela, la page ne s'ouvrirait pas sans réseau.
 */
export async function warmOfflinePage(): Promise<void> {
  await Promise.all(['/offline-pos', '/local'].map(warm));
}

async function warm(page: string): Promise<void> {
  try {
    const response = await fetch(page, { credentials: 'same-origin' });
    if (!response.ok || response.redirected) return;
    const html = await response.text();
    const found = new Set<string>();
    for (const match of html.matchAll(/(?:\/_next\/)?(static\/(?:chunks|css|media)\/[^"'\\s)<>]+)/g)) {
      found.add(`/_next/${match[1]}`);
    }
    await Promise.all([...found].map((path) => fetch(path).catch(() => undefined)));
  } catch {
    // Sans réseau : ce sera refait à la prochaine ouverture en ligne.
  }
}
