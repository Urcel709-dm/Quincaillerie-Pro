// Inscription validée par un administrateur de la plateforme, et accès de
// l'utilisateur connecté (ce qui construit son menu).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, seedShop } from './harness.mjs';

let h, admin;
before(async () => {
  h = await createDatabase();
  admin = await h.createUser('plateforme@test.cd', 'Plateforme');
  await h.admin(`insert into platform_admins (user_id) values ($1)`, [admin]);
});

const register = (email, company = 'Quincaillerie Kasa') =>
  h.createUser(email, 'Marie Kasa', { metadata: { company_name: company, phone: '+243 000 000 000' } });
const denied = (promise) => assert.rejects(promise, (e) => {
  assert.ok(['42501', '23503'].includes(e.code), `${e.code} ${e.message}`);
  return true;
});

test('Une inscription crée un profil en attente et une demande', async () => {
  const user = await register('marie@test.cd');
  const [profile] = await h.admin(`select status, full_name, phone from profiles where id = $1`, [user]);
  assert.deepEqual(profile, { status: 'pending', full_name: 'Marie Kasa', phone: '+243 000 000 000' });
  const [request] = await h.admin(`select status, company_name from registration_requests where user_id = $1`, [user]);
  assert.deepEqual(request, { status: 'pending', company_name: 'Quincaillerie Kasa' });

  const access = await h.rpc(user, 'my_access');
  assert.equal(access.user.status, 'pending');
  assert.deepEqual(access.organizations, []);
  assert.equal(access.registration.status, 'pending');
  assert.equal(access.platform_admin, false);
});

test('En attente, on ne peut rien faire ni rien voir', async () => {
  const user = await register('attente@test.cd');
  for (const t of ['organizations', 'branches', 'products', 'customers', 'sales', 'organization_members']) {
    assert.deepEqual(await h.as(user, `select * from ${t}`), [], t);
  }
  await denied(h.rpc(user, 'platform_pending_registrations'));
  await denied(h.rpc(user, 'platform_review_registration', user, true, null));
  // Aucune fonction ne crée d'entreprise sans validation.
  assert.equal((await h.admin(`select to_regproc('public.create_organization') as f`))[0].f, null);
  await denied(h.as(user, `select app.create_organization($1, 'Pirate', 'X', 'XX')`, [user]));
  await denied(h.as(user, `insert into organizations (name) values ('Pirate')`));
});

test('On ne voit que sa propre demande', async () => {
  const a = await register('a-demande@test.cd', 'Entreprise A');
  const b = await register('b-demande@test.cd', 'Entreprise B');
  assert.deepEqual((await h.as(a, `select company_name from registration_requests`)).map((r) => r.company_name), ['Entreprise A']);
  assert.deepEqual((await h.as(b, `select company_name from registration_requests`)).map((r) => r.company_name), ['Entreprise B']);
  await denied(h.as(a, `update registration_requests set status = 'approved'`));
  await denied(h.as(a, `update profiles set status = 'active' where id = $1`, [a]));
  assert.ok((await h.as(admin, `select * from registration_requests`)).length >= 2);
});

test('Sans nom d\'entreprise, aucune demande n\'est créée', async () => {
  const user = await h.createUser('sans-nom@test.cd', 'Sans Nom');
  assert.equal((await h.admin(`select count(*)::int c from registration_requests where user_id = $1`, [user]))[0].c, 0);
});

test('La plateforme voit les demandes avec l\'adresse e-mail, et seulement elle', async () => {
  const user = await register('liste@test.cd', 'Entreprise Liste');
  const rows = await h.as(admin, `select * from platform_pending_registrations()`);
  const row = rows.find((r) => r.user_id === user);
  assert.deepEqual([row.email, row.company_name, row.full_name], ['liste@test.cd', 'Entreprise Liste', 'Marie Kasa']);
});

test('La validation active le compte et crée l\'entreprise, sa boutique et son propriétaire', async () => {
  const user = await register('valide@test.cd', 'Quincaillerie Valide');
  const result = await h.rpc(admin, 'platform_review_registration', user, true, 'Dossier vérifié');
  assert.equal(result.status, 'approved');

  const [request] = await h.admin(`select status, reviewed_by, organization_id from registration_requests where user_id = $1`, [user]);
  assert.deepEqual([request.status, request.reviewed_by, request.organization_id], ['approved', admin, result.organization_id]);
  const [{ n: members }] = await h.admin(`select count(*)::int n from organization_members where organization_id = $1 and user_id = $2 and role = 'owner'`, [result.organization_id, user]);
  assert.equal(members, 1);

  const access = await h.rpc(user, 'my_access');
  assert.equal(access.user.status, 'active');
  const [org] = access.organizations;
  assert.deepEqual([org.name, org.role, org.branches.map((b) => b.code)], ['Quincaillerie Valide', 'owner', ['PRINC']]);
  const [{ n: all }] = await h.admin(`select count(*)::int n from permissions`);
  assert.equal(org.permissions.length, all);
  assert.deepEqual((await h.as(user, `select name from organizations`)).map((r) => r.name), ['Quincaillerie Valide']);

  await assert.rejects(h.rpc(admin, 'platform_review_registration', user, true, null), /déjà traitée/);
  assert.equal((await h.as(admin, `select * from platform_pending_registrations()`)).some((r) => r.user_id === user), false);
});

test('Le refus exige un motif, que la personne peut lire', async () => {
  const user = await register('refus@test.cd', 'Entreprise Refusée');
  await assert.rejects(h.rpc(admin, 'platform_review_registration', user, false, ' '), /Motif/);
  await h.rpc(admin, 'platform_review_registration', user, false, 'Dossier incomplet');
  const access = await h.rpc(user, 'my_access');
  assert.equal(access.user.status, 'rejected');
  assert.deepEqual([access.registration.status, access.registration.note], ['rejected', 'Dossier incomplet']);
  assert.deepEqual(access.organizations, []);
  assert.deepEqual(await h.as(user, `select * from organizations`), []);
});

test('Un employé invité est actif d\'emblée, sans demande', async () => {
  const shop = await seedShop(h, 'i');
  const invite = await h.rpc(shop.owner, 'invite_member', shop.O, 'employe@test.cd', 'cashier', [shop.B]);
  const employee = await h.createUser('Employe@Test.cd', 'Employé');
  assert.equal((await h.admin(`select status from profiles where id = $1`, [employee]))[0].status, 'active');
  assert.equal((await h.admin(`select count(*)::int c from registration_requests where user_id = $1`, [employee]))[0].c, 0);
  await h.rpc(employee, 'accept_invitation', invite.token);
  const [org] = (await h.rpc(employee, 'my_access')).organizations;
  assert.deepEqual([org.role, org.branches.map((b) => b.id)], ['cashier', [shop.B]]);
});

test('Le menu d\'un employé ne contient que ses droits et ses boutiques', async () => {
  const shop = await seedShop(h, 'm');
  const cashier = (await h.rpc(shop.cashier, 'my_access')).organizations[0];
  assert.ok(cashier.permissions.includes('sales.create'));
  for (const forbidden of ['members.manage', 'settings.manage', 'products.view_cost', 'reports.view']) {
    assert.ok(!cashier.permissions.includes(forbidden), forbidden);
  }
  assert.deepEqual(cashier.branches.map((b) => b.id), [shop.B]);

  const seller = (await h.rpc(shop.seller, 'my_access')).organizations[0];
  assert.deepEqual(seller.permissions, ['customers.view', 'products.view', 'sales.create', 'sales.view', 'stock.view']);

  // Le propriétaire voit toutes ses boutiques, même sans affectation.
  const owner = (await h.rpc(shop.owner, 'my_access')).organizations[0];
  assert.equal(owner.branches.length, 2);
  // Un droit retiré à un rôle disparaît du menu.
  await h.rpc(shop.owner, 'set_role_permission', shop.O, 'cashier', 'sales.credit', false);
  assert.ok(!(await h.rpc(shop.cashier, 'my_access')).organizations[0].permissions.includes('sales.credit'));
});

test('Un visiteur non connecté n\'a accès à rien', async () => {
  await denied(h.rpc(null, 'my_access'));
  await denied(h.rpc(null, 'platform_pending_registrations'));
  await denied(h.as(null, `select * from registration_requests`));
});
