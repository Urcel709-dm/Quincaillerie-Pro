import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBackup } from '@/lib/offline/backup';
import { acceptProfile, closeLocalDbs, getProfile, localDb, revokeAccess, type OfflineProfile } from '@/lib/offline/db';
import { checkPin, createPin, PIN_FORMAT, waitAfter } from '@/lib/offline/pin';
import { LEGACY_DB } from '@/lib/offline/space';

const profile = (rights: string, userId = 'u1') => ({ userId, rights }) as OfflineProfile;
const op = (opId: string, type: string, state: string) => ({ opId, type, state, userId: 'u1', createdAt: 1, payload: {} }) as never;

async function fill() {
  const db = localDb();
  await db.products.put({ id: 'p1' } as never);
  await db.customers.bulkPut([{ id: 'ancien' }, { id: 'nouveau' }] as never[]);
  await db.history.put({ userId: 'u1', entity: 'sales', id: 's1', at: 1, open: false, data: {} });
  await db.outbox.bulkPut([op('nouveau', 'customer.create', 'pending'), op('v1', 'sale.create', 'conflict')]);
  await db.meta.put({ key: 'cursor:b1', value: { xid: '9', seq: 9 } });
}

afterEach(async () => {
  await Promise.all([localDb().delete(), Dexie.delete(LEGACY_DB)]);
  closeLocalDbs();
});

describe('copie locale et droits', () => {
  it('ne change rien tant que les droits sont les mêmes', async () => {
    await acceptProfile(profile('seller products.view'));
    await fill();
    await acceptProfile(profile('seller products.view'));
    expect(await localDb().products.count()).toBe(1);
  });

  it('efface la copie quand un droit change, jamais la file ni le client à envoyer', async () => {
    await acceptProfile(profile('seller customers.view products.view'));
    await fill();
    await acceptProfile(profile('seller products.view'));
    const db = localDb();
    expect([await db.products.count(), await db.history.count()]).toEqual([0, 0]);
    expect((await db.customers.toArray()).map((c) => c.id)).toEqual(['nouveau']);
    expect(await db.outbox.count()).toBe(2);
    expect(await db.meta.get('cursor:b1')).toBeUndefined();
  });

  it('retire aussi le profil quand l’accès est retiré, pour cette personne seulement', async () => {
    await acceptProfile(profile('seller products.view'));
    await fill();
    await revokeAccess('autre');
    expect(await getProfile()).toBeDefined();
    await revokeAccess('u1');
    expect(await getProfile()).toBeUndefined();
    expect(await localDb().outbox.count()).toBe(2);
  });
});

describe('code PIN et copie de secours', () => {
  it('reconnaît le bon code sans le garder en clair', async () => {
    const record = await createPin('4821');
    expect(JSON.stringify(record)).not.toContain('4821');
    expect((await checkPin(record, '4821', 0)).ok).toBe(true);
    expect((await checkPin(record, '0000', 0)).ok).toBe(false);
    expect(PIN_FORMAT.test('12a4')).toBe(false);
  });

  it('fait attendre après cinq essais ratés, même avec le bon code', async () => {
    let record = await createPin('4821');
    for (let i = 0; i < 5; i++) record = (await checkPin(record, '1111', 1000)).record;
    expect(record.until).toBe(1000 + 30_000);
    expect((await checkPin(record, '4821', 2000)).ok).toBe(false);
    expect((await checkPin(record, '4821', 40_000)).ok).toBe(true);
    expect([waitAfter(4), waitAfter(6), waitAfter(30)]).toEqual([0, 60_000, 900_000]);
  });

  it('exporte ce qui n’est pas appliqué, avec les reçus concernés', () => {
    const backup = buildBackup(
      [op('v1', 'sale.create', 'pending'), op('v2', 'sale.create', 'synced')],
      [{ opId: 'v1', receipt: { number: 'A1-1' } }, { opId: 'v2', receipt: { number: 'A1-2' } }] as never,
      0,
    );
    expect(backup.operations.map((o) => o.opId)).toEqual(['v1']);
    expect(backup.receipts).toEqual([{ number: 'A1-1' }]);
  });
});
