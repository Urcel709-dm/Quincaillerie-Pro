import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop, cashSale } from './harness.mjs';

let h, s, earlier;
const invoice = async (sale) =>
  (await h.admin('select snapshot from invoices where sale_id = $1', [sale.sale_id]))[0].snapshot;

before(async () => {
  // La base telle qu'elle est chez vous : une facture existe AVANT la migration 0012.
  h = await createDatabase({ until: '0011' });
  s = await seedShop(h, 'n');
  await h.rpc(s.cashier, 'open_cash_session', s.B, 'CDF', 0);
  earlier = cashSale(s, 1, { customer_name: 'Trop tôt' });
  await h.rpc(s.cashier, 'create_sale', earlier);
  await h.apply('0012');
});

test('La facture d\'avant la migration ne change pas', async () => {
  assert.equal((await invoice(earlier)).customer, null);
});

test('Le nom saisi à la caisse figure sur la facture, sans créer de fiche client', async () => {
  const count = async () => (await h.admin('select count(*)::int as n from customers'))[0].n;
  const before = await count();
  const sale = cashSale(s, 1, { customer_name: '  Maman Nzuzi  ' });
  await h.rpc(s.cashier, 'create_sale', sale);
  assert.deepEqual((await invoice(sale)).customer, { name: 'Maman Nzuzi' });
  assert.equal(await count(), before);
});

test('Sans nom, la facture reste sans client ; la fiche client l\'emporte sur un nom libre', async () => {
  const empty = cashSale(s, 1, { customer_name: '   ' });
  await h.rpc(s.cashier, 'create_sale', empty);
  assert.equal((await invoice(empty)).customer, null);

  const known = cashSale(s, 1, { customer_id: s.customer, customer_name: 'Autre nom' });
  await h.rpc(s.cashier, 'create_sale', known);
  assert.equal((await invoice(known)).customer.name, 'Chantier Kasa');
});

test('Un nom seul ne permet pas de vendre à crédit', async () => {
  await assert.rejects(
    h.rpc(s.manager, 'create_sale', cashSale(s, 1, { payments: [], customer_name: 'Maman Nzuzi' })),
    /client est obligatoire/,
  );
});
