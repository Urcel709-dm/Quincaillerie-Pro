// Moteur de synchronisation : il ne connaît ni Dexie ni le réseau, seulement deux
// interfaces. Le navigateur fournit la vraie base locale et les actions serveur ;
// les tests fournissent une mémoire et un faux serveur.

import { applyResponse, MAX_BATCH, nextBatch, type OutboxOp, type ServerResponse } from '@/lib/sync/model';

export type SyncStore = {
  listOps(): Promise<OutboxOp[]>;
  putOps(ops: OutboxOp[]): Promise<void>;
};

export type PushTransport = {
  /** Envoie des opérations. Lève une erreur si le réseau ou la session manque. */
  push(ops: { op_id: string; type: string; payload: Record<string, unknown> }[]): Promise<ServerResponse[]>;
};

export type PushReport = { sent: number; applied: number; failed: number; retried: number; networkError: boolean };

/**
 * Envoie les opérations en attente de `userId`, par lots, dans l'ordre de création.
 * Une erreur de réseau remet le lot en attente sans compter de tentative : rien ne se perd.
 * Une réponse manquante pour une opération la laisse en attente (jamais « synchronisée » sans preuve).
 */
export async function pushOutbox(store: SyncStore, transport: PushTransport, userId: string): Promise<PushReport> {
  const report: PushReport = { sent: 0, applied: 0, failed: 0, retried: 0, networkError: false };
  for (;;) {
    const batch = nextBatch(await store.listOps(), userId);
    if (batch.length === 0) return report;

    await store.putOps(batch.map((op) => ({ ...op, state: 'syncing' as const })));
    let responses: ServerResponse[];
    try {
      responses = await transport.push(batch.map((op) => ({ op_id: op.opId, type: op.type, payload: op.payload })));
    } catch {
      await store.putOps(batch);
      return { ...report, networkError: true };
    }

    const byId = new Map(responses.map((response) => [response.op_id, response]));
    const updated: OutboxOp[] = [];
    let progressed = false;
    for (const op of batch) {
      const response = byId.get(op.opId);
      if (!response) {
        updated.push(op);
        continue;
      }
      const next = applyResponse(op, response);
      report.sent += 1;
      if (next.state === 'synced') report.applied += 1;
      else if (next.state === 'pending') report.retried += 1;
      else report.failed += 1;
      if (next.state !== 'pending') progressed = true;
      updated.push(next);
    }
    await store.putOps(updated);
    // Rien de décidé par le serveur sur ce lot : inutile de boucler, on réessaiera plus tard.
    if (!progressed) return report;
  }
}

/**
 * Redemande au serveur le sort des opérations en conflit ou refusées : un responsable
 * a pu les accepter ou les abandonner. Le serveur reconnaît leur identifiant et
 * répond leur état sans les rejouer.
 */
export async function refreshFailed(store: SyncStore, transport: PushTransport, userId: string): Promise<void> {
  const failed = (await store.listOps())
    .filter((op) => op.userId === userId && (op.state === 'conflict' || op.state === 'rejected'))
    .slice(0, MAX_BATCH);
  if (failed.length === 0) return;
  const responses = await transport.push(failed.map((op) => ({ op_id: op.opId, type: op.type, payload: op.payload })));
  const byId = new Map(responses.map((response) => [response.op_id, response]));
  const decided = failed.flatMap((op) => {
    const response = byId.get(op.opId);
    return response && (response.status === 'applied' || response.status === 'discarded') ? [applyResponse(op, response)] : [];
  });
  if (decided.length) await store.putOps(decided);
}

// ---------------------------------------------------------------------------
//  Descendant : le catalogue
// ---------------------------------------------------------------------------

export type Cursor = { xid: string; seq: number };

export type PullPage = {
  after_xid: string;
  after_seq: number;
  count: number;
  categories: Record<string, unknown>[];
  products: Record<string, unknown>[];
  product_units: Record<string, unknown>[];
  branch_products: Record<string, unknown>[];
  customers: Record<string, unknown>[];
  exchange_rates: Record<string, unknown>[];
};

type Page = { after_xid: string; after_seq: number; count: number };

export type PullStore<P extends Page = PullPage> = {
  getCursor(): Promise<Cursor>;
  /** Écrit les lignes reçues ET le nouveau curseur en une seule transaction locale. */
  applyPage(page: P): Promise<void>;
};

export type PullTransport<P extends Page = PullPage> = {
  pull(cursor: Cursor): Promise<P>;
};

/** Répète jusqu'à `count = 0`. Garde-fou : 200 pages au plus par passage. */
export async function pullChanges<P extends Page = PullPage>(
  store: PullStore<P>,
  transport: PullTransport<P>,
): Promise<{ pages: number; rows: number }> {
  let pages = 0;
  let rows = 0;
  while (pages < 200) {
    const page = await transport.pull(await store.getCursor());
    if (page.count === 0) break;
    await store.applyPage(page);
    pages += 1;
    rows += page.count;
  }
  return { pages, rows };
}
