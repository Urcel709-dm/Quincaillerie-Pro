// Isolation entre entreprises et permissions, vérifiées par appels directs à
// la base : exactement ce que pourrait tenter quelqu'un qui contourne l'écran.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop, cashSale, uuid } from './harness.mjs';

let h, a, b, saleA;
before(async () => {
  h = await createDatabase();
  a = await seedShop(h, 'a');
  b = await seedShop(h, 'b');
  a.cdf = await h.rpc(a.cashier, 'open_cash_session', a.B, 'CDF', 0);
  b.cdf = await h.rpc(b.cashier, 'open_cash_session', b.B, 'CDF', 0);
  saleA = cashSale(a, 1);
  await h.rpc(a.cashier, 'create_sale', saleA);
});
const denied = (p) => assert.rejects(p, (e) => {
  assert.ok(['42501', '23503'].includes(e.code), `${e.code} ${e.message}`);
  return true;
});

test('Toutes les tables publiques ont le RLS activé', async () => {
  const open = await h.admin(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(open, []);
});

test('Un visiteur anonyme ne lit rien et n\'exécute rien', async () => {
  const tables = await h.admin(`select tablename from pg_tables where schemaname = 'public'
     union select viewname from pg_views where schemaname = 'public'`);
  for (const { tablename } of tables) await denied(h.as(null, `select * from public."${tablename}"`));
  const leaks = await h.admin(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(leaks, []);
});

test('Les fonctions internes ne sont pas appelables par un compte connecté', async () => {
  await denied(h.as(a.owner, `select app.create_sale($1, '{}'::jsonb)`, [a.owner]));
  await denied(h.as(a.owner, `select app.move_stock($1, $2, $3, $4, 'entry', 5)`, [a.owner, a.O, a.B, a.cement]));
});

test('Isolation : l\'entreprise B ne voit aucune ligne de A', async () => {
  const tables = (await h.admin(`select table_name from information_schema.columns
     where table_schema = 'public' and column_name = 'organization_id'
       and table_name not in ('idempotency_keys', 'document_counters', 'invitations')`)).map((r) => r.table_name);
  assert.ok(tables.length > 30);
  for (const t of tables) {
    const rows = await h.as(b.owner, `select count(*)::int c from public."${t}" where organization_id = $1`, [a.O]);
    assert.equal(rows[0].c, 0, `fuite dans ${t}`);
  }
  assert.deepEqual(await h.as(b.owner, `select id from organizations`), [{ id: b.O }]);
});

test('Isolation : B ne peut ni écrire chez A ni référencer ses objets', async () => {
  await denied(h.as(b.owner, `insert into customers (organization_id, name) values ($1, 'Intrus')`, [a.O]));
  const changed = await h.as(b.owner, `update products set sale_price = 1 where id = $1 returning id`, [a.cement]);
  assert.deepEqual(changed, []);
  await denied(h.rpc(b.owner, 'create_sale', cashSale(a, 1)));
  await denied(h.rpc(b.owner, 'open_cash_session', a.B, 'USD', 0));
  await denied(h.rpc(b.owner, 'return_sale', { sale_id: saleA.sale_id, idempotency_key: uuid(), kind: 'cancellation', reason: 'Intrusion' }));
  await assert.rejects(h.as(b.owner, `select * from report_summary($1, current_date, current_date)`, [a.O]), /refusé/);
  await assert.rejects(h.rpc(b.owner, 'sync_pull', a.B, '0', 0, 100), /refusé/);
  // Vente chez B avec un produit, puis un client, de A.
  await assert.rejects(h.rpc(b.cashier, 'create_sale',
    { ...cashSale(b, 1), items: [{ product_id: a.cement, quantity: 1, unit_price: 30000 }] }), /indisponible/);
  await denied(h.rpc(b.cashier, 'create_sale', cashSale(b, 1, { customer_id: a.customer })));
  await denied(h.rpc(b.owner, 'create_transfer', { idempotency_key: uuid(), from_branch_id: b.B, to_branch_id: a.B,
    items: [{ product_id: b.cement, quantity: 1 }] }));
});

test('Ventes, paiements, stock et caisse : aucune écriture directe, même pour le propriétaire', async () => {
  const attempts = [
    [`insert into sales (id, organization_id, branch_id, number, seller_id, currency, sold_at)
      values (gen_random_uuid(), $1, $2, 'X', auth.uid(), 'CDF', now())`, [a.O, a.B]],
    [`update sales set total = 0 where id = $1`, [saleA.sale_id]],
    [`delete from sales where id = $1`, [saleA.sale_id]],
    [`delete from payments where sale_id = $1`, [saleA.sale_id]],
    [`update branch_products set quantity = 999 where branch_id = $1`, [a.B]],
    [`delete from inventory_movements where branch_id = $1`, [a.B]],
    [`delete from products where id = $1`, [a.cement]],
    [`update products set organization_id = $1 where id = $2`, [b.O, a.cement]],
    [`delete from audit_logs where organization_id = $1`, [a.O]],
    [`insert into role_permissions values ($1, 'seller', 'audit.view')`, [a.O]],
    [`update organizations set status = 'active' where id = $1`, [a.O]],
  ];
  for (const [sql, params] of attempts) await denied(h.as(a.owner, sql, params));
});

test('Les journaux restent en ajout seul, même pour l\'administrateur de la base', async () => {
  for (const t of ['audit_logs', 'inventory_movements', 'payments', 'cash_transactions', 'sale_items']) {
    await assert.rejects(h.admin(`delete from ${t}`), /ajout seul/);
  }
});

test('Un vendeur ne voit ni les coûts, ni l\'audit, ni les ventes des autres', async () => {
  for (const t of ['product_costs', 'branch_product_costs', 'sale_item_costs', 'product_price_history',
    'audit_logs', 'purchases', 'expenses', 'cash_sessions', 'sales', 'sale_items', 'payments', 'invoices']) {
    assert.deepEqual(await h.as(a.seller, `select * from ${t}`), [], t);
  }
  assert.ok((await h.as(a.seller, `select * from products`)).length === 2);
  assert.ok((await h.as(a.cashier, `select * from sales`)).length === 1);
  assert.deepEqual(await h.as(a.cashier, `select * from product_costs`), []);
  assert.ok((await h.as(a.manager, `select * from audit_logs`)).length > 0);
});

test('Un vendeur ne peut effectuer aucune action interdite par appel direct', async () => {
  await denied(h.rpc(a.seller, 'create_sale', cashSale(a, 1)));              // pas le droit d'encaisser
  await denied(h.rpc(a.seller, 'adjust_stock', { branch_id: a.B, product_id: a.cement, type: 'entry', quantity: 5, idempotency_key: uuid() }));
  await denied(h.rpc(a.seller, 'open_cash_session', a.B, 'USD', 0));
  await denied(h.rpc(a.seller, 'invite_member', a.O, 'x@test.cd', 'owner', []));
  await denied(h.rpc(a.seller, 'set_role_permission', a.O, 'seller', 'sales.cancel', true));
  await denied(h.as(a.seller, `insert into products (organization_id, name) values ($1, 'Faux')`, [a.O]));
  await denied(h.as(a.seller, `insert into exchange_rates (organization_id, cdf_per_usd) values ($1, 1)`, [a.O]));
  await denied(h.as(a.seller, `select * from report_summary($1, current_date, current_date)`, [a.O]));
  const changed = await h.as(a.seller, `update products set sale_price = 1 where id = $1 returning id`, [a.cement]);
  assert.deepEqual(changed, []);
});

test('Les droits s\'arrêtent aux boutiques affectées', async () => {
  await denied(h.rpc(a.cashier, 'open_cash_session', a.B2, 'CDF', 0));
  await denied(h.rpc(a.manager, 'adjust_stock', { branch_id: a.B2, product_id: a.cement, type: 'entry', quantity: 5, idempotency_key: uuid() }));
  const rows = await h.as(a.manager, `select distinct branch_id from branch_products`);
  assert.deepEqual(rows, [{ branch_id: a.B }]);
});

test('Un gérant ne peut pas s\'élever ni toucher au propriétaire', async () => {
  const members = await h.admin(`select id, user_id from organization_members where organization_id = $1`, [a.O]);
  const id = (u) => members.find((m) => m.user_id === u).id;
  await denied(h.rpc(a.manager, 'update_member', id(a.manager), 'owner', 'active', []));
  await denied(h.rpc(a.manager, 'update_member', id(a.owner), 'seller', 'disabled', [a.B]));
  await denied(h.rpc(a.manager, 'invite_member', a.O, 'y@test.cd', 'manager', [a.B]));
  await denied(h.rpc(a.manager, 'update_member', id(a.seller), 'seller', 'active', [a.B2]));
  await h.rpc(a.manager, 'update_member', id(a.seller), 'cashier', 'active', [a.B]);
  await h.rpc(a.manager, 'update_member', id(a.seller), 'seller', 'active', [a.B]);
  await assert.rejects(h.rpc(a.owner, 'update_member', id(a.owner), 'manager', 'active', []), /propre accès/);
});

test('Une invitation ne sert qu\'à son destinataire, une seule fois', async () => {
  const invite = await h.rpc(a.owner, 'invite_member', a.O, 'nouveau@test.cd', 'seller', [a.B]);
  const stranger = await h.createUser('autre@test.cd', 'Autre');
  await denied(h.rpc(stranger, 'accept_invitation', invite.token));
  const guest = await h.createUser('Nouveau@test.cd', 'Nouveau');
  await h.rpc(guest, 'accept_invitation', invite.token);
  await denied(h.rpc(guest, 'accept_invitation', invite.token));
  await denied(h.as(a.owner, `select token_hash from invitations`));
});

test('Un membre désactivé ou une entreprise suspendue perd les écritures', async () => {
  const c = await seedShop(h, 'c');
  const [{ id }] = await h.admin(`select id from organization_members where user_id = $1`, [c.cashier]);
  await h.rpc(c.owner, 'update_member', id, 'cashier', 'disabled', [c.B]);
  assert.deepEqual(await h.as(c.cashier, `select * from products`), []);
  await denied(h.rpc(c.cashier, 'open_cash_session', c.B, 'CDF', 0));

  const admin = await h.createUser('plateforme@test.cd', 'Plateforme');
  await h.admin(`insert into platform_admins (user_id) values ($1)`, [admin]);
  await denied(h.rpc(c.owner, 'platform_set_organization_status', c.O, 'suspended'));
  await h.rpc(admin, 'platform_set_organization_status', c.O, 'suspended');
  await denied(h.rpc(c.owner, 'open_cash_session', c.B, 'CDF', 0));
  assert.equal((await h.as(c.owner, `select * from products`)).length, 2);   // consultation conservée
  await denied(h.as(c.owner, `insert into customers (organization_id, name) values ($1, 'Après suspension')`, [c.O]));
  assert.deepEqual(await h.as(c.owner, `update products set name = 'X1' where organization_id = $1 returning id`, [c.O]), []);
  assert.deepEqual(await h.as(admin, `select * from sales`), []);            // pas d'accès au détail commercial
  assert.ok((await h.rpc(admin, 'platform_overview')).organizations >= 3);
});

test('Fichiers : chacun reste dans le dossier de son entreprise', async () => {
  const put = (u, org) => h.as(u, `insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [`${org}/photo.jpg`]);
  await put(a.owner, a.O);
  await denied(put(b.owner, a.O));
  await denied(put(a.seller, a.O));
  assert.deepEqual(await h.as(b.owner, `select * from storage.objects`), []);
});

test('Un ancien taux de change est refusé ; l\'heure d\'une vente en ligne est celle du serveur', async () => {
  const d = await seedShop(h, 'd');
  d.cdf = await h.rpc(d.cashier, 'open_cash_session', d.B, 'CDF', 0);
  await h.as(d.owner, `insert into exchange_rates (organization_id, cdf_per_usd) values ($1, 2900)`, [d.O]);
  await assert.rejects(h.rpc(d.cashier, 'create_sale', cashSale(d, 1, { exchange_rate_id: d.rate })),
    (e) => e.code === 'QP006');
  const sale = cashSale(d, 1, { sold_at: '2000-01-01T00:00:00Z' });
  await h.rpc(d.cashier, 'create_sale', sale);
  const [row] = await h.admin(`select sold_at > now() - interval '1 minute' as recent from sales where id = $1`, [sale.sale_id]);
  assert.equal(row.recent, true);
});
