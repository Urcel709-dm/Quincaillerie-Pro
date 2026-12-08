// Modèle de la file d'attente hors connexion (docs/03-hors-connexion.md).
// Fonctions pures : aucune dépendance au navigateur, donc testables sans base locale.

export type OpType = 'sale.create' | 'sale.payment' | 'expense.create' | 'customer.create';

/**
 * pending : à envoyer · syncing : envoi en cours · synced : appliquée par le serveur
 * conflict : règle métier (code QPxxx), arbitrage d'un responsable
 * rejected : droit ou donnée invalide, arbitrage d'un responsable
 * discarded : abandonnée par un responsable
 */
export type OpState = 'pending' | 'syncing' | 'synced' | 'conflict' | 'rejected' | 'discarded';

export type OutboxOp = {
  opId: string;
  userId: string;
  type: OpType;
  payload: Record<string, unknown>;
  state: OpState;
  attempts: number;
  errorCode: string | null;
  lastError: string | null;
  createdAt: number;
  /** Texte court pour la liste (« Vente KIN1-A1-000012 »). */
  label: string;
};

/** Réponse du serveur pour une opération (`sync_push`). */
export type ServerStatus = 'applied' | 'conflict' | 'rejected' | 'retry' | 'discarded';
export type ServerResponse = {
  op_id: string;
  status: ServerStatus;
  error_code?: string | null;
  message?: string | null;
  result?: unknown;
};

export const MAX_BATCH = 200;

export const STATE_LABELS: Record<OpState, string> = {
  pending: 'En attente',
  syncing: 'Envoi…',
  synced: 'Synchronisée',
  conflict: 'Conflit',
  rejected: 'Refusée',
  discarded: 'Abandonnée',
};

/** Numéro provisoire d'une vente hors ligne : code de l'appareil + compteur local (« A1-000012 »). */
export function provisionalNumber(deviceCode: string, counter: number): string {
  return `${deviceCode}-${String(counter).padStart(6, '0')}`;
}

/** Délai avant la prochaine tentative : 5 s, doublé à chaque échec, 5 minutes au plus. */
export function retryDelayMs(attempts: number): number {
  return Math.min(5_000 * 2 ** Math.max(0, attempts - 1), 300_000);
}

/** Opération qui doit passer avant celle-ci : la vente d'un règlement, le client d'une vente. */
export function dependencyOf(op: OutboxOp): string | null {
  const id = op.type === 'sale.payment' ? op.payload.sale_id : op.type === 'sale.create' ? op.payload.customer_id : null;
  return typeof id === 'string' ? id : null;
}

/**
 * Opérations à envoyer pour cet utilisateur, dans l'ordre de création, 200 au plus.
 * « syncing » compris : un envoi interrompu (application fermée) doit repartir. Le
 * serveur reconnaît l'identifiant, rien n'est compté deux fois.
 *
 * Une opération attend que sa dépendance ait reçu une réponse (elle part au lot
 * suivant). Si la dépendance est refusée, elle part quand même : le serveur la
 * refuse et un responsable la voit, au lieu qu'elle reste cachée sur l'appareil.
 */
export function nextBatch(ops: readonly OutboxOp[], userId: string, max = MAX_BATCH): OutboxOp[] {
  const waiting = ops.filter((op) => op.userId === userId && (op.state === 'pending' || op.state === 'syncing'));
  const unanswered = new Set(waiting.map((op) => op.opId));
  return waiting
    .filter((op) => !unanswered.has(dependencyOf(op) ?? ''))
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, max);
}

/**
 * Nouvel état d'une opération d'après la réponse du serveur.
 * `retry` (incident passager) : elle reste en attente. Une erreur de réseau n'arrive pas ici.
 */
export function applyResponse(op: OutboxOp, response: ServerResponse): OutboxOp {
  const attempts = op.attempts + 1;
  switch (response.status) {
    case 'applied':
      return { ...op, state: 'synced', attempts, errorCode: null, lastError: null };
    case 'discarded':
      return { ...op, state: 'discarded', attempts, errorCode: response.error_code ?? null, lastError: response.message ?? null };
    case 'conflict':
    case 'rejected':
      return {
        ...op,
        state: response.status,
        attempts,
        errorCode: response.error_code ?? null,
        lastError: response.message ?? 'Opération refusée par le serveur.',
      };
    case 'retry':
      return { ...op, state: 'pending', attempts };
  }
}

export type Counts = { pending: number; failed: number; synced: number };

/** Chiffres du bandeau : en attente (envoi compris) et en échec (conflit ou refus). */
export function summarize(ops: readonly OutboxOp[]): Counts {
  const counts: Counts = { pending: 0, failed: 0, synced: 0 };
  for (const op of ops) {
    if (op.state === 'pending' || op.state === 'syncing') counts.pending += 1;
    else if (op.state === 'conflict' || op.state === 'rejected') counts.failed += 1;
    else if (op.state === 'synced') counts.synced += 1;
  }
  return counts;
}

/**
 * Stock estimé d'un produit : stock serveur moins les ventes encore à envoyer.
 * Une vente en conflit ou refusée n'a pas touché le serveur : elle compte aussi, la
 * marchandise est partie du rayon. `factors` : unités de stock par unité vendue.
 */
export function estimatedStock(serverQuantity: number, productId: string, ops: readonly OutboxOp[]): number {
  let sold = 0;
  for (const op of ops) {
    if (op.type !== 'sale.create' || op.state === 'synced' || op.state === 'discarded') continue;
    const items = op.payload.items;
    if (!Array.isArray(items)) continue;
    for (const item of items as { product_id?: string; quantity?: string | number; unit_factor?: number }[]) {
      if (item.product_id !== productId) continue;
      sold += Number(item.quantity ?? 0) * Number(item.unit_factor ?? 1);
    }
  }
  return Math.round((serverQuantity - sold) * 1000) / 1000;
}

export const NO_NETWORK = 'Pas de réseau : la synchronisation reprendra dès son retour.';

/** Une erreur de réseau (hors ligne, serveur injoignable), à distinguer d'un refus du serveur. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed|Failed to fetch/i.test(message);
}
