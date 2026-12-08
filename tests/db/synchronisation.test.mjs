import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop, cashSale, uuid } from './harness.mjs';

let h, s, device;
before(async () => {
  h = await createDatabase();
  s = await seedShop(h, 'z');
  s.cdf = await h.rpc(s.cashier, 'open_cash_session', s.B, 'CDF', 0);
  device = uuid();
  assert.equal(await h.rpc(s.cashier, 'register_device', device, s.B, 'Tablette comptoir', 'android'), 'A1');
});
const saleOp = (qty, extra = {}) => ({ op_id: uuid(), type: 'sale.create',
  payload: cashSale(s, qty, { provisional_number: 'A1-0001', sold_at: new Date(Date.now() - 3600e3).toISOString(), ...extra }) });
const count = async (table) => Number((await h.admin(`select count(*) c from ${table} where organization_id = $1`, [s.O]))[0].c);

test('Reconnexion : la vente est synchronisée sans doublon', async () => {
  const op = saleOp(2);
  const [first] = await h.rpc(s.cashier, 'sync_push', device, [op]);
  const [second] = await h.rpc(s.cashier, 'sync_push', device, [op]);      // réponse perdue, renvoi
  assert.equal(first.status, 'applied');
  assert.equal(second.status, 'applied');
  assert.equal(second.result.number, first.result.number);
  assert.equal(await count('sales'), 1);
  assert.equal(await s.stock(s.cement), 18);
});

test('Conflit de stock : signalé, rien d\'écrit, puis arbitré par un responsable', async () => {
  const big = saleOp(15);
  const bigger = saleOp(10);                  // deux appareils ont vendu le même stock
  const small = saleOp(1);
  const result = await h.rpc(s.cashier, 'sync_push', device, [big, bigger, small]);
  assert.deepEqual(result.map((r) => r.status), ['applied', 'conflict', 'applied']);
  assert.equal(result[1].error_code, 'QP001');
  assert.equal(await s.stock(s.cement), 2);
  assert.equal(await count('sales'), 3);

  await assert.rejects(h.rpc(s.cashier, 'resolve_sync_operation', bigger.op_id, 'accept', 'Je force'), /non autorisée/);
  const r = await h.rpc(s.manager, 'resolve_sync_operation', bigger.op_id, 'accept', 'Marchandise bien sortie');
  assert.equal(r.status, 'applied');
  assert.equal(await s.stock(s.cement), -8);
  const sale = (await h.admin(`select seller_id, provisional_number from sales where id = $1`, [bigger.payload.sale_id]))[0];
  assert.deepEqual([sale.seller_id, sale.provisional_number], [s.cashier, 'A1-0001']);
  await assert.rejects(h.rpc(s.manager, 'resolve_sync_operation', bigger.op_id, 'discard', 'Trop tard'), /déjà traitée/);
});

test('Un appareil ne peut pas s\'accorder lui-même une dérogation', async () => {
  const op = saleOp(5, { _accept_negative: true });
  const [r] = await h.rpc(s.cashier, 'sync_push', device, [op]);
  assert.equal(r.status, 'conflict');
  await h.rpc(s.manager, 'resolve_sync_operation', op.op_id, 'discard', 'Vente non conclue');
  assert.equal((await h.admin(`select status from sync_operations where id = $1`, [op.op_id]))[0].status, 'discarded');
});

test('Client créé hors connexion puis vente à crédit dans le même lot', async () => {
  const customer = uuid();
  const result = await h.rpc(s.cashier, 'sync_push', device, [
    { op_id: uuid(), type: 'customer.create', payload: { customer_id: customer, name: 'Maçon Ilunga' } },
    { op_id: uuid(), type: 'sale.create', payload: { ...cashSale(s, 1), payments: [], customer_id: customer,
      items: [{ product_id: s.hammer, quantity: 1, unit_price: 12000 }] } },
  ]);
  assert.deepEqual(result.map((r) => r.status), ['applied', 'applied']);
});

test('La boutique est imposée par l\'appareil enregistré', async () => {
  const op = { op_id: uuid(), type: 'sale.create', payload: { ...cashSale(s, 1), branch_id: s.B2,
    items: [{ product_id: s.hammer, quantity: 1, unit_price: 12000 }], payments: [{ amount: 12000, currency: 'CDF' }] } };
  await h.rpc(s.cashier, 'sync_push', device, [op]);
  assert.equal((await h.admin(`select branch_id from sales where id = $1`, [op.payload.sale_id]))[0].branch_id, s.B);
});

test('Un appareil révoqué est refusé', async () => {
  const lost = uuid();
  await h.rpc(s.cashier, 'register_device', lost, s.B, 'Téléphone perdu', null);
  await h.rpc(s.owner, 'revoke_device', lost);
  await assert.rejects(h.rpc(s.cashier, 'sync_push', lost, [saleOp(1)]), /non autorisé/);
});

test('Tirage : par curseur, sans coûts, sans répétition', async () => {
  const first = await h.rpc(s.seller, 'sync_pull', s.B, '0', 0, 2000);
  assert.equal(first.products.length, 2);
  assert.ok(first.branch_products.every((r) => r.branch_id === s.B));
  assert.ok(!JSON.stringify(first).includes('purchase_price'));
  const empty = await h.rpc(s.seller, 'sync_pull', s.B, first.after_xid, first.after_seq, 2000);
  assert.equal(empty.count, 0);
  await h.as(s.owner, `update products set sale_price = 12500 where id = $1`, [s.hammer]);
  const next = await h.rpc(s.seller, 'sync_pull', s.B, first.after_xid, first.after_seq, 2000);
  assert.deepEqual(next.products.map((p) => Number(p.sale_price)), [12500]);
});

test('Caisse close avant la synchronisation : conflit, puis rattachement à la caisse ouverte', async () => {
  const op = { op_id: uuid(), type: 'sale.create', payload: { ...cashSale(s, 1),
    items: [{ product_id: s.hammer, quantity: 1, unit_price: 12500 }],
    payments: [{ amount: 12500, currency: 'CDF', cash_session_id: s.cdf }] } };
  const [{ expected }] = await h.admin(
    `select opening_amount + coalesce((select sum(amount) from cash_transactions where session_id = c.id), 0) as expected
       from cash_sessions c where id = $1`, [s.cdf]);
  await h.rpc(s.cashier, 'close_cash_session', s.cdf, Number(expected), null);
  const [r] = await h.rpc(s.cashier, 'sync_push', device, [op]);
  assert.equal(r.error_code, 'QP003');
  const next = await h.rpc(s.cashier, 'open_cash_session', s.B, 'CDF', 0);
  const resolved = await h.rpc(s.manager, 'resolve_sync_operation', op.op_id, 'accept', 'Argent remis en caisse');
  assert.equal(resolved.status, 'applied');
  const [p] = await h.admin(`select cash_session_id from payments where sale_id = $1`, [op.payload.sale_id]);
  assert.equal(p.cash_session_id, next);
});

test('Saisies hors ligne : client, vente à crédit, règlement et dépense, sans doublon', async () => {
  const customer = uuid();
  const sale = uuid();
  const key = uuid();
  const expense = uuid();
  const now = new Date().toISOString();
  const [{ id: category }] = await h.as(s.cashier, `select id from expense_categories where organization_id = $1 and name = 'Transport'`, [s.O]);
  // Mêmes champs que ceux préparés par src/lib/offline/local-writes.ts.
  const ops = [
    { op_id: customer, type: 'customer.create', payload: { customer_id: customer, name: 'Marie', phone: null, address: null } },
    { op_id: sale, type: 'sale.create', payload: { ...cashSale(s, 1), sale_id: sale, payments: [], customer_id: customer,
      items: [{ product_id: s.hammer, quantity: 1, unit_price: 12500 }] } },
    { op_id: key, type: 'sale.payment', payload: { sale_id: sale, idempotency_key: key, paid_at: now, exchange_rate_id: null,
      applied_amount: '5000.00', payments: [{ kind: 'payment', method: 'cash', currency: 'CDF', amount: '5000.00', reference: null }] } },
    { op_id: expense, type: 'expense.create', payload: { expense_id: expense, idempotency_key: expense, category_id: category,
      description: 'Moto', amount: '2000.00', currency: 'CDF', method: 'cash', spent_on: now.slice(0, 10) } },
  ];
  for (const attempt of [1, 2]) {
    const result = await h.rpc(s.cashier, 'sync_push', device, ops);
    assert.deepEqual(result.map((r) => r.status), ['applied', 'applied', 'applied', 'applied'], `envoi ${attempt} : ${JSON.stringify(result)}`);
  }
  const [row] = await h.admin(`select paid_total, balance_due from sales where id = $1`, [sale]);
  assert.deepEqual([Number(row.paid_total), Number(row.balance_due)], [5000, 7500]);
  assert.equal(Number((await h.admin(`select count(*) c from expenses where id = $1`, [expense]))[0].c), 1);
});
