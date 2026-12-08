import { describe, expect, it } from 'vitest';
import { pullChanges, pushOutbox, type Cursor, type PullPage, type SyncStore } from '@/lib/sync/engine';
import {
  applyResponse,
  estimatedStock,
  nextBatch,
  provisionalNumber,
  retryDelayMs,
  summarize,
  type OutboxOp,
  type ServerResponse,
} from '@/lib/sync/model';

const op = (n: number, patch: Partial<OutboxOp> = {}): OutboxOp => ({
  opId: `op-${n}`,
  userId: 'u1',
  type: 'sale.create',
  payload: { items: [{ product_id: 'p1', quantity: '2', unit_factor: 1 }] },
  state: 'pending',
  attempts: 0,
  errorCode: null,
  lastError: null,
  createdAt: n,
  label: `Vente ${n}`,
  ...patch,
});

function memory(initial: OutboxOp[]): SyncStore & { all(): OutboxOp[] } {
  const map = new Map(initial.map((o) => [o.opId, o]));
  return {
    async listOps() {
      return [...map.values()].map((o) => ({ ...o }));
    },
    async putOps(ops) {
      for (const o of ops) map.set(o.opId, { ...o });
    },
    all: () => [...map.values()].sort((a, b) => a.createdAt - b.createdAt),
  };
}

describe('modèle de la file', () => {
  it('numérote les ventes provisoires', () => {
    expect(provisionalNumber('A1', 12)).toBe('A1-000012');
  });

  it('espace les tentatives : 5 s, 10 s, 20 s… 5 minutes au plus', () => {
    expect([1, 2, 3].map(retryDelayMs)).toEqual([5000, 10000, 20000]);
    expect(retryDelayMs(30)).toBe(300000);
    expect(retryDelayMs(0)).toBe(5000);
  });

  it('ne prend que les opérations de la personne connectée, dans l’ordre, par lots de 200', () => {
    const ops = [op(3), op(1), op(2, { userId: 'u2' }), op(4, { state: 'synced' }), op(5, { state: 'conflict' })];
    expect(nextBatch(ops, 'u1').map((o) => o.opId)).toEqual(['op-1', 'op-3']);
    // Envoi interrompu (application fermée) : l'opération repart.
    expect(nextBatch([op(7, { state: 'syncing' })], 'u1')).toHaveLength(1);
    const many = Array.from({ length: 250 }, (_, i) => op(i));
    expect(nextBatch(many, 'u1')).toHaveLength(200);
  });

  it('traduit les réponses du serveur', () => {
    expect(applyResponse(op(1), { op_id: 'op-1', status: 'applied' })).toMatchObject({ state: 'synced', attempts: 1 });
    expect(applyResponse(op(1), { op_id: 'op-1', status: 'conflict', error_code: 'QP001', message: 'Stock insuffisant.' })).toMatchObject({
      state: 'conflict',
      errorCode: 'QP001',
      lastError: 'Stock insuffisant.',
    });
    expect(applyResponse(op(1), { op_id: 'op-1', status: 'rejected' }).state).toBe('rejected');
    expect(applyResponse(op(1), { op_id: 'op-1', status: 'retry' }).state).toBe('pending');
  });

  it('compte en attente, en échec et synchronisées', () => {
    const counts = summarize([
      op(1),
      op(2, { state: 'syncing' }),
      op(3, { state: 'conflict' }),
      op(4, { state: 'rejected' }),
      op(5, { state: 'synced' }),
      op(6, { state: 'discarded' }),
    ]);
    expect(counts).toEqual({ pending: 2, failed: 2, synced: 1 });
  });

  it('estime le stock en retirant les ventes non synchronisées', () => {
    const ops = [op(1), op(2, { state: 'conflict' }), op(3, { state: 'synced' }), op(4, { state: 'discarded' }), op(5, { type: 'expense.create' })];
    expect(estimatedStock(10, 'p1', ops)).toBe(6);
    expect(estimatedStock(10, 'autre', ops)).toBe(10);
    const unit = op(6, { payload: { items: [{ product_id: 'p1', quantity: '1.5', unit_factor: 4 }] } });
    expect(estimatedStock(10, 'p1', [unit])).toBe(4);
  });
});

describe('envoi des opérations', () => {
  const answer =
    (statuses: Record<string, ServerResponse['status']>) =>
    async (sent: { op_id: string }[]): Promise<ServerResponse[]> =>
      sent.flatMap((o) => (statuses[o.op_id] ? [{ op_id: o.op_id, status: statuses[o.op_id]! }] : []));

  it('marque synchronisées les opérations appliquées', async () => {
    const store = memory([op(1), op(2)]);
    const report = await pushOutbox(store, { push: answer({ 'op-1': 'applied', 'op-2': 'applied' }) }, 'u1');
    expect(report).toMatchObject({ applied: 2, failed: 0, networkError: false });
    expect(store.all().map((o) => o.state)).toEqual(['synced', 'synced']);
  });

  it('range les conflits sans perdre l’opération ni les suivantes', async () => {
    const store = memory([op(1), op(2)]);
    await pushOutbox(store, { push: answer({ 'op-1': 'conflict', 'op-2': 'applied' }) }, 'u1');
    expect(store.all().map((o) => o.state)).toEqual(['conflict', 'synced']);
    expect(store.all()[0]?.payload).toEqual(op(1).payload);
  });

  it('une panne de réseau remet tout en attente, sans compter de tentative', async () => {
    const store = memory([op(1), op(2)]);
    const report = await pushOutbox(
      store,
      {
        push: async () => {
          throw new Error('Failed to fetch');
        },
      },
      'u1',
    );
    expect(report.networkError).toBe(true);
    expect(store.all().map((o) => [o.state, o.attempts])).toEqual([
      ['pending', 0],
      ['pending', 0],
    ]);
  });

  it('une réponse manquante laisse l’opération en attente, jamais synchronisée', async () => {
    const store = memory([op(1), op(2)]);
    await pushOutbox(store, { push: answer({ 'op-1': 'applied' }) }, 'u1');
    expect(store.all().map((o) => o.state)).toEqual(['synced', 'pending']);
  });

  it('un « retry » du serveur ne boucle pas', async () => {
    const store = memory([op(1)]);
    let calls = 0;
    const report = await pushOutbox(
      store,
      {
        push: async (sent) => {
          calls += 1;
          return sent.map((o) => ({ op_id: o.op_id, status: 'retry' as const }));
        },
      },
      'u1',
    );
    expect(calls).toBe(1);
    expect(report.retried).toBe(1);
    expect(store.all()[0]?.state).toBe('pending');
  });

  it('n’envoie jamais les opérations d’une autre personne', async () => {
    const store = memory([op(1, { userId: 'u2' })]);
    let calls = 0;
    await pushOutbox(
      store,
      {
        push: async () => {
          calls += 1;
          return [];
        },
      },
      'u1',
    );
    expect(calls).toBe(0);
    expect(store.all()[0]?.state).toBe('pending');
  });

  it('envoie plus de 200 opérations en plusieurs lots', async () => {
    const store = memory(Array.from({ length: 450 }, (_, i) => op(i)));
    const sizes: number[] = [];
    await pushOutbox(
      store,
      {
        push: async (sent) => {
          sizes.push(sent.length);
          return sent.map((o) => ({ op_id: o.op_id, status: 'applied' as const }));
        },
      },
      'u1',
    );
    expect(sizes).toEqual([200, 200, 50]);
    expect(store.all().every((o) => o.state === 'synced')).toBe(true);
  });
});

describe('réception du catalogue', () => {
  const page = (count: number, xid: string): PullPage => ({
    after_xid: xid,
    after_seq: count,
    count,
    categories: [],
    products: [],
    product_units: [],
    branch_products: [],
    customers: [],
    exchange_rates: [],
  });

  it('répète jusqu’à ce qu’il n’y ait plus de changement, en avançant le curseur', async () => {
    let cursor: Cursor = { xid: '0', seq: 0 };
    const pages = [page(500, '10'), page(120, '20'), page(0, '20')];
    const seen: Cursor[] = [];
    const result = await pullChanges(
      {
        getCursor: async () => cursor,
        applyPage: async (p) => {
          cursor = { xid: p.after_xid, seq: p.after_seq };
        },
      },
      {
        pull: async (c) => {
          seen.push(c);
          return pages.shift()!;
        },
      },
    );
    expect(result).toEqual({ pages: 2, rows: 620 });
    expect(seen.map((c) => c.xid)).toEqual(['0', '10', '20']);
  });
});
