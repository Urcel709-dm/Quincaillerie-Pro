import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { closeLocalDbs, historyStore, listHistory, localDb, pruneHistory } from '@/lib/offline/db';
import { historyRows, type HistoryPage } from '@/lib/offline/history';
import { LEGACY_DB } from '@/lib/offline/space';

const DAY = 24 * 3600 * 1000;
const page = (change: Partial<HistoryPage> = {}): HistoryPage => ({
  after_xid: '5', after_seq: 7, count: 1,
  sales: [], purchases: [], suppliers: [], expense_categories: [], expenses: [], movements: [], ...change,
});
const sale = (id: string, ageDays: number, balance = 0) => ({ id, sold_at: new Date(Date.now() - ageDays * DAY).toISOString(), balance_due: balance });

afterEach(async () => {
  closeLocalDbs();
  await Dexie.delete(LEGACY_DB);
});

describe('historique sur l’appareil', () => {
  it('garde une copie et un curseur par personne', async () => {
    const mine = historyStore('u1', 'b1', 'droits');
    await mine.applyPage(page({ sales: [sale('s1', 1)], suppliers: [{ id: 'f1', name: 'Fournisseur' }] }));
    expect((await listHistory('u1', 'sales')).map((r) => r.id)).toEqual(['s1']);
    expect(await listHistory('u2', 'sales')).toEqual([]);
    expect(await mine.getCursor()).toEqual({ xid: '5', seq: 7 });
    expect(await historyStore('u2', 'b1', 'droits').getCursor()).toEqual({ xid: '0', seq: 0 });
  });

  it('repart de zéro quand les droits changent, sans toucher à la file', async () => {
    // Comme le moteur de synchro : curseur lu, puis page écrite.
    const first = historyStore('u1', 'b1', 'sales.view_all');
    await first.getCursor();
    await first.applyPage(page({ sales: [sale('s1', 1)] }));
    await localDb().outbox.put({ opId: 'o1', userId: 'u1', state: 'pending' } as never);
    expect(await historyStore('u1', 'b1', 'sales.view').getCursor()).toEqual({ xid: '0', seq: 0 });
    expect(await listHistory('u1', 'sales')).toEqual([]);
    expect(await localDb().outbox.count()).toBe(1);
  });

  it('retire les vieilles opérations soldées, garde les dettes et les fiches', async () => {
    await historyStore('u1', 'b1', 'd').applyPage(
      page({ sales: [sale('recente', 10), sale('vieille', 200), sale('due', 200, 500)], suppliers: [{ id: 'f1' }] }),
    );
    await pruneHistory();
    expect((await listHistory('u1', 'sales')).map((r) => r.id).sort()).toEqual(['due', 'recente']);
    expect(await listHistory('u1', 'suppliers')).toHaveLength(1);
  });

  it('lit les dates et ignore une ligne sans identifiant', () => {
    const rows = historyRows(page({ expenses: [{ id: 'e1', spent_on: '2026-12-01' }, { amount: 3 }] }), 'u1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: 'expenses', at: Date.parse('2026-12-01'), open: false });
  });

  it('une base de la version précédente garde sa file et retélécharge le catalogue', async () => {
    const old = new Dexie(LEGACY_DB);
    old.version(1).stores({
      products: 'id, barcode, sku', productUnits: 'id, productId', branchProducts: 'key, productId, branchId',
      customers: 'id', exchangeRates: 'id, effectiveAt', outbox: 'opId, userId, state, createdAt',
      localSales: 'saleId, userId, createdAt', meta: 'key',
    });
    await old.table('outbox').put({ opId: 'o1', userId: 'u1', state: 'pending', createdAt: 1 });
    await old.table('meta').put({ key: 'cursor:b1', value: { xid: '9', seq: 9 } });
    old.close();
    expect(await localDb().outbox.count()).toBe(1);
    expect((await localDb().meta.get('cursor:b1'))?.value).toEqual({ xid: '0', seq: 0 });
  });
});
