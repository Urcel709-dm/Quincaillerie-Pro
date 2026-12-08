import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeLocalDbs, getDevice, listOutbox, localDb, nextCounter } from '@/lib/offline/db';
import { databaseName, forgetSpace, LEGACY_DB, selectSpace } from '@/lib/offline/space';
import type { OutboxOp } from '@/lib/sync/model';

const op = (opId: string, state: OutboxOp['state'] = 'pending'): OutboxOp => ({
  opId, userId: 'u1', type: 'sale.create', payload: {}, state, attempts: 0,
  errorCode: null, lastError: null, createdAt: 1, label: opId,
});

/** La base unique d'avant, telle que l'application la créait. */
async function legacy(organizationId: string) {
  const db = new Dexie(LEGACY_DB);
  db.version(1).stores({
    products: 'id, barcode, sku', productUnits: 'id, productId', branchProducts: 'key, productId, branchId',
    customers: 'id', exchangeRates: 'id, effectiveAt', outbox: 'opId, userId, state, createdAt',
    localSales: 'saleId, userId, createdAt', meta: 'key',
  });
  await db.table('outbox').bulkPut([op('vente-1'), op('vente-2', 'conflict')]);
  await db.table('localSales').put({ saleId: 'vente-1', userId: 'u1', createdAt: 1 });
  await db.table('products').put({ id: 'p-ancien' });
  await db.table('meta').bulkPut([
    { key: 'profile', value: { organizationId } },
    { key: 'device', value: { id: 'd1', code: 'A1', branchId: 'b1' } },
    { key: 'counter', value: 12 },
    { key: 'cursor:b1', value: { xid: '9', seq: 9 } },
  ]);
  db.close();
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
});

afterEach(async () => {
  closeLocalDbs();
  forgetSpace();
  for (const name of [LEGACY_DB, databaseName('org-a'), databaseName('org-b')]) await Dexie.delete(name);
  vi.unstubAllGlobals();
});

describe('base locale par entreprise', () => {
  it('reprend ventes en attente, appareil et compteur, sans le catalogue', async () => {
    await legacy('org-a');
    selectSpace('org-a');
    expect((await listOutbox()).map((o) => o.opId).sort()).toEqual(['vente-1', 'vente-2']);
    expect(await getDevice()).toMatchObject({ code: 'A1', branchId: 'b1' });
    expect(await localDb().localSales.count()).toBe(1);
    expect(await localDb().products.count()).toBe(0);
    expect(await localDb().meta.get('cursor:b1')).toBeUndefined();
    expect(await nextCounter()).toBe(13);
  });

  it('ne reprend qu’une fois et n’efface pas l’ancienne base', async () => {
    await legacy('org-a');
    selectSpace('org-a');
    await localDb().outbox.put(op('vente-1', 'synced'));
    closeLocalDbs();
    expect((await localDb().outbox.get('vente-1'))?.state).toBe('synced');
    const old = new Dexie(LEGACY_DB);
    await old.open();
    expect(await old.table('outbox').count()).toBe(2);
    old.close();
  });

  it('une autre entreprise ne voit rien, puis la première retrouve tout', async () => {
    await legacy('org-a');
    selectSpace('org-b');
    expect(await listOutbox()).toEqual([]);
    expect(await getDevice()).toBeUndefined();
    await localDb().products.put({ id: 'p-de-b' } as never);
    selectSpace('org-a');
    expect(await listOutbox()).toHaveLength(2);
    expect(await localDb().products.count()).toBe(0);
  });

  it('sans entreprise connue, garde l’ancienne base (hors ligne avant la mise à jour)', async () => {
    await legacy('org-a');
    expect(localDb().name).toBe(LEGACY_DB);
    expect(await listOutbox()).toHaveLength(2);
  });
});
