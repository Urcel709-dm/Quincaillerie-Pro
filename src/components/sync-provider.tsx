'use client';

import { liveQuery } from 'dexie';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getDevice, getProfile, getSyncedAt, listOutbox, type OfflineProfile } from '@/lib/offline/db';
import { setLocalLock } from '@/lib/offline/lock';
import { selectSpace } from '@/lib/offline/space';
import { prepareDevice, runSync, warmOfflinePage, type PrepareResult } from '@/lib/offline/sync-client';
import { retryDelayMs, summarize, type Counts, type OutboxOp } from '@/lib/sync/model';

type SyncContextValue = {
  online: boolean;
  userId: string | null;
  counts: Counts;
  ops: OutboxOp[];
  syncing: boolean;
  /** Dernier échec de synchronisation, en clair. */
  error: string | null;
  /** La session a expiré : il faut se reconnecter. */
  signInNeeded: boolean;
  /** Dernière synchronisation complète et réussie de cette personne. */
  lastSync: number | null;
  /** Boutique pour laquelle l'appareil est prêt (code de l'appareil), sinon null. */
  device: { code: string; branchId: string } | null;
  profile: OfflineProfile | null;
  syncNow: () => Promise<void>;
  prepare: (branchId: string) => Promise<PrepareResult>;
};

const EMPTY: Counts = { pending: 0, failed: 0, synced: 0 };

const SyncContext = createContext<SyncContextValue>({
  online: true,
  userId: null,
  counts: EMPTY,
  ops: [],
  syncing: false,
  error: null,
  signInNeeded: false,
  lastSync: null,
  device: null,
  profile: null,
  syncNow: async () => {},
  prepare: async () => ({ ok: false, error: 'Synchronisation indisponible.' }),
});

export const useSync = () => useContext(SyncContext);

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

/**
 * Tient la file d'attente locale à jour et l'envoie dès que possible :
 * au démarrage, au retour du réseau, par minuterie (délai croissant après un échec)
 * et sur demande. `userId` vient du serveur ; hors ligne, il vient du profil enregistré.
 */
export function SyncProvider({
  userId: serverUserId,
  organizationId,
  branchId,
  deviceLabel,
  canSell,
  children,
}: {
  userId?: string;
  /** Entreprise de la personne connectée : choisit la base locale. */
  organizationId?: string;
  /** Boutique à préparer si l'appareil ne l'est pas encore. */
  branchId?: string;
  deviceLabel?: string;
  canSell: boolean;
  children: React.ReactNode;
}) {
  // Avant tout effet (les écrans enfants lisent la base avant ce composant). Sans effet si inchangé.
  if (organizationId && typeof window !== 'undefined') selectSpace(organizationId);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [ops, setOps] = useState<OutboxOp[]>([]);
  const [profile, setProfile] = useState<OfflineProfile | null>(null);
  const [device, setDevice] = useState<{ code: string; branchId: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signInNeeded, setSignInNeeded] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const running = useRef(false);
  const failures = useRef(0);
  const userId = serverUserId ?? profile?.userId ?? null;

  // Une page rendue pour une personne connectée rouvre la consultation locale.
  useEffect(() => {
    if (serverUserId) setLocalLock(false);
  }, [serverUserId]);

  // La file locale, en direct (une vente ajoutée dans un autre onglet apparaît aussi ici).
  useEffect(() => {
    const subscription = liveQuery(() => listOutbox()).subscribe({ next: setOps, error: () => setOps([]) });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    const subscription = liveQuery(() => getSyncedAt(userId)).subscribe({ next: (at) => setLastSync(at ?? null), error: () => setLastSync(null) });
    return () => subscription.unsubscribe();
  }, [userId]);

  const reloadLocal = useCallback(async () => {
    const [storedProfile, storedDevice] = await Promise.all([getProfile(), getDevice()]);
    setProfile(storedProfile ?? null);
    setDevice(storedDevice ? { code: storedDevice.code, branchId: storedDevice.branchId } : null);
  }, []);

  useEffect(() => {
    // Lecture asynchrone de la base locale au démarrage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reloadLocal().catch(() => {});
  }, [reloadLocal]);

  const syncNow = useCallback(async () => {
    if (running.current || !userId || !navigator.onLine) return;
    running.current = true;
    setSyncing(true);
    try {
      const outcome = await runSync(userId);
      if (outcome.noDevice) return;
      failures.current = outcome.error ? failures.current + 1 : 0;
      setError(outcome.error);
      setSignInNeeded(outcome.signIn);
      // Droits ou accès peuvent avoir changé pendant la synchronisation.
      await reloadLocal();
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [userId, reloadLocal]);

  const prepare = useCallback(
    async (target: string) => {
      const result = await prepareDevice(target, deviceLabel ?? 'Appareil');
      if (result.ok) {
        await reloadLocal();
        void syncNow();
      }
      return result;
    },
    [deviceLabel, reloadLocal, syncNow],
  );

  // Préparation automatique : un caissier connecté en ligne est prêt pour le hors ligne.
  useEffect(() => {
    if (!online || !canSell || !branchId || !serverUserId) return;
    let alive = true;
    void (async () => {
      const stored = await getDevice().catch(() => undefined);
      if (!alive) return;
      if (!stored) await prepare(branchId);
      else {
        // Droits et coordonnées de l'entreprise : mis à jour à chaque ouverture.
        await prepareDevice(stored.branchId, deviceLabel ?? 'Appareil');
        if (alive) await reloadLocal();
      }
      if (alive) await warmOfflinePage();
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [online, canSell, branchId, serverUserId, deviceLabel, prepare, reloadLocal]);

  const pending = useMemo(() => summarize(ops).pending, [ops]);

  // Départ, retour du réseau, puis minuterie : plus espacée après chaque échec.
  useEffect(() => {
    if (!online || !userId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = async () => {
      await syncNow();
      if (!alive) return;
      const delay = failures.current > 0 ? retryDelayMs(failures.current) : pending > 0 ? 15_000 : 5 * 60_000;
      timer = setTimeout(() => void loop(), delay);
    };
    void loop();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [online, userId, syncNow, pending]);

  const value = useMemo<SyncContextValue>(
    () => ({ online, userId, counts: summarize(ops), ops, syncing, error, signInNeeded, lastSync, device, profile, syncNow, prepare }),
    [online, userId, ops, syncing, error, signInNeeded, lastSync, device, profile, syncNow, prepare],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
