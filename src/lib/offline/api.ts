// Appels de synchronisation. Des adresses fixes (/api/sync/…), et non des actions
// serveur : leurs identifiants changent à chaque mise à jour du site, et une caisse
// gardée sur l'appareil ne pourrait plus envoyer ses ventes.
//
// Une panne de réseau lève une erreur ; un refus du serveur est une réponse.

import type { OfflineProfile } from '@/lib/offline/db';
import type { HistoryPage } from '@/lib/offline/history';
import type { PullPage } from '@/lib/sync/engine';
import type { ServerResponse } from '@/lib/sync/model';

/** `revoked` : identifiant de la personne dont l'accès hors ligne est retiré. */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; signIn?: boolean; revoked?: string };

export const SIGN_IN_MESSAGE = 'Votre session a expiré. Reconnectez-vous.';
const BAD_ANSWER = 'Le serveur ne répond pas correctement pour le moment.';

async function call<T>(action: string, body: unknown): Promise<ActionResult<T>> {
  const response = await fetch(`/api/sync/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (response.status === 401 || response.redirected) return { ok: false, error: SIGN_IN_MESSAGE, signIn: true };
  const answer = (await response.json().catch(() => null)) as ActionResult<T> | null;
  if (!response.ok || !answer || typeof answer.ok !== 'boolean') return { ok: false, error: BAD_ANSWER };
  return answer;
}

export const loadOfflineProfile = (branchId: string) => call<OfflineProfile>('profile', { branchId });
export const registerDevice = (input: { deviceId: string; branchId: string; label: string; platform?: string }) =>
  call<{ code: string }>('register', input);
export const pushOperations = (input: {
  deviceId: string;
  userId: string;
  ops: { op_id: string; type: string; payload: Record<string, unknown> }[];
}) => call<ServerResponse[]>('push', input);
export const pullCatalog = (input: { branchId: string; xid: string; seq: number }) => call<PullPage>('pull', input);
/** `data: null` : la base n'a pas encore la migration de l'historique. */
export const pullHistory = (input: { branchId: string; xid: string; seq: number }) => call<HistoryPage | null>('history', input);
export const loadLogo = (path: string) => call<string | null>('logo', { path });
