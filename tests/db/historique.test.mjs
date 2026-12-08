import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop, cashSale, uuid } from './harness.mjs';

let h, s, other, credit;
const pull = (user, branch = s.B, xid = '0', seq = 0, limit = 500) => h.rpc(user, 'sync_history', branch, xid, seq, limit);

before(async () => {
  // La base telle qu'elle est chez vous : des données existent AVANT la migration 0011.
  h = await createDatabase({ until: '0010' });
  s = await seedShop(h, 'h');
  other = await seedShop(h, 'k');
  await h.rpc(s.cashier, 'open_cash_session', s.B, 'CDF', 0);
  await h.rpc(s.cashier, 'create_sale', cashSale(s, 2));
  await h.apply('0011');
  // Après la migration : une vente à crédit du gérant.
  credit = cashSale(s, 1, { payments: [], customer_id: s.customer });
  await h.rpc(s.manager, 'create_sale', credit);
});

test('Les ventes d\'avant la migration sont reçues, avec lignes et paiements, sans coûts', async () => {
  const page = await pull(s.manager);
  assert.equal(page.sales.length, 2);
  const cash = page.sales.find((sale) => sale.id !== credit.sale_id);
  assert.equal(cash.items.length, 1);
  assert.equal(cash.payments.length, 1);
  assert.ok(page.movements.length > 0);
  assert.ok(!JSON.stringify(page).includes('unit_cost'));
  assert.equal((await pull(s.manager, s.B, page.after_xid, page.after_seq)).count, 0);
});

test('Un caissier ne reçoit que ses ventes ; une autre entreprise est refusée', async () => {
  const page = await pull(s.cashier);
  assert.equal(page.sales.length, 1);
  assert.notEqual(page.sales[0].id, credit.sale_id);
  assert.deepEqual(page.purchases, []);
  await assert.rejects(pull(other.owner), /refusé/);
  await assert.rejects(pull(s.cashier, s.B2), /refusé/);
  await assert.rejects(pull(null), /permission denied|refusé/);
});

test('Un règlement renvoie la vente à jour', async () => {
  const before = await pull(s.manager);
  await h.rpc(s.cashier, 'record_sale_payment',
    { sale_id: credit.sale_id, idempotency_key: uuid(), payments: [{ amount: 10000, currency: 'CDF', method: 'cash' }] });
  const next = await pull(s.manager, s.B, before.after_xid, before.after_seq);
  assert.deepEqual(next.sales.map((sale) => [sale.id, Number(sale.paid_total), sale.payments.length]), [[credit.sale_id, 10000, 1]]);
});

test('La pagination par petits lots ne saute rien', async () => {
  const ids = new Set();
  let xid = '0';
  let seq = 0;
  for (let i = 0; i < 100; i++) {
    const page = await pull(s.manager, s.B, xid, seq, 2);
    if (page.count === 0) break;
    page.sales.forEach((sale) => ids.add(sale.id));
    [xid, seq] = [page.after_xid, page.after_seq];
  }
  assert.equal(ids.size, 2);
});

test('Le journal ne s\'écrit pas depuis l\'application', async () => {
  await assert.rejects(
    h.as(s.owner, `insert into history_log (organization_id, entity, row_id) values ($1, 'sales', $2)`, [s.O, uuid()]),
    /permission denied/);
});
