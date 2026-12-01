// Les scénarios de réception du cahier des charges (§10), joués contre les
// vraies migrations. L'impression et le stockage local du navigateur relèvent
// de l'application : ils ne sont pas couverts ici.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop, cashSale, uuid } from './harness.mjs';

let h;
let n = 0;
before(async () => { h = await createDatabase(); });

/** Nouvelle entreprise isolée, caisses CDF et USD ouvertes. */
async function shop() {
  const s = await seedShop(h, `s${++n}`);
  s.cdf = await h.rpc(s.cashier, 'open_cash_session', s.B, 'CDF', 100000);
  s.usd = await h.rpc(s.cashier, 'open_cash_session', s.B, 'USD', 50);
  return s;
}
const one = async (sql, ...p) => (await h.admin(sql, p))[0];
const num = (v) => Number(v);
const drawer = async (session) => num((await one(
  `select opening_amount + coalesce((select sum(amount) from cash_transactions where session_id = s.id), 0) v
     from cash_sessions s where id = $1`, session)).v);
const today = async (s, currency = 'CDF', user = s.owner) => (await h.as(user,
  `select * from report_summary($1, current_date - 1, current_date + 1)`, [s.O])).find((r) => r.currency === currency);
const fails = (promise, code) => assert.rejects(promise, (e) => {
  assert.equal(e.code, code, e.message);
  return true;
});

test('Vente comptant : enregistrée, facturée, stock diminué une seule fois', async () => {
  const s = await shop();
  const sale = cashSale(s, 2);
  const first = await h.rpc(s.cashier, 'create_sale', sale);
  const again = await h.rpc(s.cashier, 'create_sale', sale);   // double clic, réseau coupé…

  assert.equal(first.duplicate, false);
  assert.equal(again.duplicate, true);
  assert.equal(again.number, first.number);
  assert.match(first.number, /^S\d+C1-\d{4}-000001$/);
  assert.equal(await s.stock(s.cement), 18);
  assert.equal(num((await one(`select count(*) c from sales where organization_id = $1`, s.O)).c), 1);
  assert.equal(await drawer(s.cdf), 160000);
  const invoice = await one(`select snapshot from invoices where sale_id = $1`, sale.sale_id);
  assert.equal(invoice.snapshot.total, 60000);
  assert.equal(invoice.snapshot.lines[0].name, 'Ciment 50 kg');
});

test('La clé d\'idempotence ne peut pas servir à une autre vente', async () => {
  const s = await shop();
  const sale = cashSale(s, 1);
  await h.rpc(s.cashier, 'create_sale', sale);
  await fails(h.rpc(s.cashier, 'create_sale', { ...cashSale(s, 3), idempotency_key: sale.idempotency_key }), 'QP004');
});

test('La facture et les prix vendus ne changent pas avec la fiche produit', async () => {
  const s = await shop();
  const sale = cashSale(s, 1);
  await h.rpc(s.cashier, 'create_sale', sale);
  await h.as(s.owner, `update products set sale_price = 35000, name = 'Ciment (nouveau)' where id = $1`, [s.cement]);
  const item = await one(`select product_name, unit_price from sale_items where sale_id = $1`, sale.sale_id);
  assert.deepEqual([item.product_name, num(item.unit_price)], ['Ciment 50 kg', 30000]);
  await assert.rejects(h.admin(`update invoices set snapshot = '{}' where sale_id = $1`, [sale.sale_id]), /ne peut pas être modifiée/);
  assert.equal(num((await one(`select count(*) c from product_price_history where product_id = $1 and kind = 'sale'`, s.cement)).c), 2);
});

test('Vente à crédit : créance créée, rien compté comme encaissement', async () => {
  const s = await shop();
  await fails(h.rpc(s.cashier, 'create_sale', cashSale(s, 1, { payments: [] })), 'QP008');   // sans client
  const sale = cashSale(s, 1, { payments: [], customer_id: s.customer });
  const r = await h.rpc(s.cashier, 'create_sale', sale);
  assert.equal(r.balance, 30000);
  assert.equal(await drawer(s.cdf), 100000);
  const rep = await today(s);
  assert.deepEqual([num(rep.sales_total), num(rep.collected), num(rep.credit_granted), num(rep.receivables)],
    [30000, 0, 30000, 30000]);
  // Un vendeur n'a pas le droit de vendre à crédit.
  await fails(h.rpc(s.seller, 'create_sale', cashSale(s, 1, { payments: [], customer_id: s.customer })), '42501');
  assert.equal(await s.stock(s.cement), 19);   // la tentative refusée n'a rien modifié
});

test('Paiement partiel : historisé, solde exact, trop-perçu refusé', async () => {
  const s = await shop();
  const sale = cashSale(s, 2, { customer_id: s.customer, payments: [{ amount: 20000, currency: 'CDF' }] });
  assert.equal((await h.rpc(s.cashier, 'create_sale', sale)).balance, 40000);
  const pay = { sale_id: sale.sale_id, idempotency_key: uuid(), payments: [{ amount: 15000, currency: 'CDF' }] };
  assert.equal((await h.rpc(s.cashier, 'record_sale_payment', pay)).balance, 25000);
  assert.equal((await h.rpc(s.cashier, 'record_sale_payment', pay)).duplicate, true);
  await fails(h.rpc(s.cashier, 'record_sale_payment',
    { sale_id: sale.sale_id, idempotency_key: uuid(), payments: [{ amount: 30000, currency: 'CDF' }] }), 'QP009');
  const state = await one(`select paid_total, balance_due from sales where id = $1`, sale.sale_id);
  assert.deepEqual([num(state.paid_total), num(state.balance_due)], [35000, 25000]);
  assert.equal(num((await one(`select count(*) c from payments where sale_id = $1`, sale.sale_id)).c), 2);
});

test('Paiement en dollars avec monnaie rendue en francs : taux conservé, caisses séparées', async () => {
  const s = await shop();
  const sale = cashSale(s, 1, { payments: [                 // 30 000 FC, taux 2 850
    { amount: 20, currency: 'USD', method: 'cash' },        // = 57 000 FC
    { amount: 27000, currency: 'CDF', method: 'cash', kind: 'change' },
  ] });
  const r = await h.rpc(s.cashier, 'create_sale', sale);
  assert.equal(r.balance, 0);
  assert.equal(await drawer(s.usd), 70);
  assert.equal(await drawer(s.cdf), 73000);
  const p = await one(`select cdf_per_usd, amount, amount_sale_currency from payments where sale_id = $1 and currency = 'USD'`, sale.sale_id);
  assert.deepEqual([num(p.cdf_per_usd), num(p.amount), num(p.amount_sale_currency)], [2850, 20, 57000]);
  assert.equal(num((await today(s, 'USD')).collected), 20);
  assert.equal(num((await today(s, 'CDF')).collected), -27000);
});

test('Achat : le stock n\'augmente qu\'à la réception confirmée ; coût moyen recalculé', async () => {
  const s = await shop();
  const [{ id: supplier }] = await h.as(s.manager,
    `insert into suppliers (organization_id, name) values ($1, 'Cimenterie') returning id`, [s.O]);
  const po = { purchase_id: uuid(), idempotency_key: uuid(), branch_id: s.B, supplier_id: supplier,
    currency: 'CDF', items: [{ product_id: s.cement, quantity: 20, unit_cost: 26000 }] };
  await h.rpc(s.manager, 'create_purchase', po);
  assert.equal(await s.stock(s.cement), 20);                 // commandé ≠ reçu
  const item = (await one(`select id from purchase_items where purchase_id = $1`, po.purchase_id)).id;
  const receive = (qty, key = uuid()) => h.rpc(s.manager, 'receive_purchase',
    { purchase_id: po.purchase_id, idempotency_key: key, items: [{ item_id: item, quantity: qty }] });

  const key = uuid();
  assert.equal((await receive(10, key)).status, 'partially_received');
  assert.equal((await receive(10, key)).duplicate, true);
  assert.equal(await s.stock(s.cement), 30);
  await fails(receive(11), 'QP009');
  assert.equal((await receive(10)).status, 'received');
  assert.equal(await s.stock(s.cement), 40);
  // (20 × 24 000 + 20 × 26 000) / 40
  assert.equal(num((await one(`select average_cost v from branch_product_costs where branch_id = $1 and product_id = $2`, s.B, s.cement)).v), 25000);

  await h.rpc(s.manager, 'record_supplier_payment',
    { purchase_id: po.purchase_id, idempotency_key: uuid(), amount: 100, currency: 'USD', method: 'cash', cash_session_id: s.usd });
  assert.equal(await drawer(s.usd), -50);
  const debt = await one(`select debt from v_supplier_debts where purchase_id = $1`, po.purchase_id);
  assert.equal(num(debt.debt), 20 * 26000 - 285000);
});

test('Dépense multidevise : devise d\'origine conservée, bonne caisse mise à jour', async () => {
  const s = await shop();
  const [{ id: cat }] = await h.as(s.cashier, `select id from expense_categories where organization_id = $1 and name = 'Transport'`, [s.O]);
  const e = { expense_id: uuid(), idempotency_key: uuid(), branch_id: s.B, category_id: cat,
    description: 'Camion de sable', amount: 15, currency: 'USD', method: 'cash' };
  await h.rpc(s.cashier, 'create_expense', e);
  assert.equal(await drawer(s.usd), 35);
  assert.equal(await drawer(s.cdf), 100000);
  assert.equal((await one(`select currency from expenses where id = $1`, e.expense_id)).currency, 'USD');
  await fails(h.rpc(s.cashier, 'cancel_expense', e.expense_id, 'Erreur'), '42501');
  await h.rpc(s.manager, 'cancel_expense', e.expense_id, 'Course annulée');
  assert.equal(await drawer(s.usd), 50);
  assert.equal(num((await today(s, 'USD')).expenses), 0);
});

test('Transfert : source débitée à l\'expédition, destination créditée à la réception', async () => {
  const s = await shop();
  const t = { transfer_id: uuid(), idempotency_key: uuid(), from_branch_id: s.B, to_branch_id: s.B2,
    items: [{ product_id: s.hammer, quantity: 8 }] };
  await h.rpc(s.owner, 'create_transfer', t);
  await h.rpc(s.owner, 'advance_transfer', t.transfer_id, 'prepared', null, null);
  assert.deepEqual([await s.stock(s.hammer), await s.stock(s.hammer, s.B2)], [20, 0]);
  await h.rpc(s.owner, 'advance_transfer', t.transfer_id, 'shipped', null, null);
  await h.rpc(s.owner, 'advance_transfer', t.transfer_id, 'shipped', null, null);   // rejoué
  assert.deepEqual([await s.stock(s.hammer), await s.stock(s.hammer, s.B2)], [12, 0]);
  await assert.rejects(h.rpc(s.owner, 'advance_transfer', t.transfer_id, 'received',
    [{ product_id: s.hammer, quantity: 7 }], null), /motif obligatoire/);
  await h.rpc(s.owner, 'advance_transfer', t.transfer_id, 'received',
    [{ product_id: s.hammer, quantity: 7 }], 'Un marteau cassé');
  assert.deepEqual([await s.stock(s.hammer), await s.stock(s.hammer, s.B2)], [12, 7]);
});

test('Stock négatif interdit, sauf dérogation tracée', async () => {
  const s = await shop();
  await fails(h.rpc(s.cashier, 'create_sale', cashSale(s, 25)), 'QP001');
  assert.equal(await s.stock(s.cement), 20);
  assert.equal(await drawer(s.cdf), 100000);   // transaction entièrement annulée
  await fails(h.rpc(s.cashier, 'create_sale', cashSale(s, 25, { allow_negative_stock: true })), '42501');
  await h.rpc(s.manager, 'create_sale', cashSale(s, 25, { allow_negative_stock: true }));
  assert.equal(await s.stock(s.cement), -5);
  assert.equal(num((await one(`select count(*) c from inventory_movements where organization_id = $1 and negative_override`, s.O)).c), 1);
});

test('Prix et remises contrôlés côté serveur', async () => {
  const s = await shop();
  const cheap = cashSale(s, 1);
  cheap.items[0].unit_price = 25000;
  cheap.payments[0].amount = 25000;
  await fails(h.rpc(s.cashier, 'create_sale', cheap), 'QP002');
  await h.rpc(s.manager, 'create_sale', { ...cheap, idempotency_key: uuid(), sale_id: uuid() });

  const discounted = (d) => cashSale(s, 1, { discount: d, payments: [{ amount: 30000 - d, currency: 'CDF' }] });
  await h.rpc(s.cashier, 'create_sale', discounted(3000));               // 10 % : permis
  await fails(h.rpc(s.cashier, 'create_sale', discounted(6000)), '42501'); // 20 % : plafond
});

test('Retour puis annulation : contrepassation, stock et caisse cohérents', async () => {
  const s = await shop();
  const sale = cashSale(s, 3);
  await h.rpc(s.cashier, 'create_sale', sale);
  const item = (await one(`select id from sale_items where sale_id = $1`, sale.sale_id)).id;
  const back = { sale_id: sale.sale_id, idempotency_key: uuid(), kind: 'return', reason: 'Sac percé',
    items: [{ sale_item_id: item, quantity: 1, restock: false }] };
  await fails(h.rpc(s.cashier, 'return_sale', { ...back, refunds: [{ amount: 30000, currency: 'CDF' }] }), '42501');
  await fails(h.rpc(s.manager, 'return_sale', back), 'QP009');           // remboursement oublié
  await h.rpc(s.manager, 'return_sale', { ...back, refunds: [{ amount: 30000, currency: 'CDF' }] });
  assert.equal(await s.stock(s.cement), 17);                             // abîmé : pas remis en rayon

  await h.rpc(s.manager, 'return_sale', { sale_id: sale.sale_id, idempotency_key: uuid(), kind: 'cancellation',
    reason: 'Client parti', refunds: [{ amount: 60000, currency: 'CDF' }] });
  assert.equal(await s.stock(s.cement), 19);
  assert.equal(await drawer(s.cdf), 100000);
  const state = await one(`select s.status, s.balance_due, i.status inv from sales s join invoices i on i.sale_id = s.id where s.id = $1`, sale.sale_id);
  assert.deepEqual([state.status, num(state.balance_due), state.inv], ['cancelled', 0, 'cancelled']);
  const rep = await today(s);
  assert.deepEqual([num(rep.net_sales), num(rep.collected), num(rep.cost_of_sales)], [0, 0, 24000]);
});

test('Caisse : écart calculé et commentaire obligatoire', async () => {
  const s = await shop();
  await h.rpc(s.cashier, 'create_sale', cashSale(s, 1));
  await fails(h.rpc(s.cashier, 'close_cash_session', s.cdf, 129000, null), 'QP009');
  const r = await h.rpc(s.cashier, 'close_cash_session', s.cdf, 129000, 'Billet manquant');
  assert.deepEqual([r.expected, r.difference], [130000, -1000]);
  await fails(h.rpc(s.cashier, 'create_sale', cashSale(s, 1)), 'QP003');   // caisse fermée
  assert.equal(await s.stock(s.cement), 19);
});

test('Inventaire : l\'écart compté s\'applique sans effacer les ventes intercalées', async () => {
  const s = await shop();
  const count = await h.rpc(s.manager, 'start_stock_count', s.B, null);
  await h.rpc(s.manager, 'record_count_line', count, s.cement, 18);        // 2 manquants
  await h.rpc(s.cashier, 'create_sale', cashSale(s, 3));
  await h.rpc(s.manager, 'validate_stock_count', count);
  assert.equal(await s.stock(s.cement), 15);
});

test('Rapport journalier : ventes, encaissements, crédits, dépenses et bénéfices distingués', async () => {
  const s = await shop();
  await h.rpc(s.cashier, 'create_sale', cashSale(s, 2));
  await h.rpc(s.cashier, 'create_sale', cashSale(s, 1, { customer_id: s.customer, payments: [{ amount: 10000, currency: 'CDF' }] }));
  const [{ id: cat }] = await h.as(s.owner, `select id from expense_categories where organization_id = $1 limit 1`, [s.O]);
  await h.rpc(s.cashier, 'create_expense', { expense_id: uuid(), idempotency_key: uuid(), branch_id: s.B,
    category_id: cat, description: 'Nettoyage', amount: 5000, currency: 'CDF' });
  const r = await today(s);
  assert.deepEqual(
    [r.sales_total, r.collected, r.credit_granted, r.expenses, r.cost_of_sales, r.gross_profit, r.net_profit].map(num),
    [90000, 70000, 20000, 5000, 72000, 18000, 13000]);
  assert.equal(num((await today(s, 'USD')).sales_total), 0);
  const top = await h.as(s.owner, `select * from report_product_sales($1, current_date - 1, current_date + 1)`, [s.O]);
  assert.deepEqual([top[0].product_name, num(top[0].quantity), num(top[0].amount_cdf)], ['Ciment 50 kg', 3, 90000]);
});
