// Base PostgreSQL en mémoire (PGlite) qui imite le strict nécessaire de
// Supabase : rôles anon / authenticated, auth.users, auth.uid(), storage, et
// surtout les droits par défaut permissifs que nos migrations doivent retirer.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables    to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;

  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;

  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to authenticated;
  grant select, insert on storage.objects to authenticated;
`;

export const uuid = randomUUID;

export async function createDatabase({ until = '9999' } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const run = async (file) => {
    try {
      await db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
    } catch (e) {
      throw new Error(`${file} : ${e.message} (position ${e.position ?? '?'}) ${e.where ?? ''}`);
    }
  };
  for (const file of files.filter((f) => f.slice(0, 4) <= until)) await run(file);
  /** Applique ensuite une migration, sur une base qui contient déjà des données. */
  const apply = (number) => run(files.find((f) => f.startsWith(number)));

  /** Exécute une requête avec les droits d'un compte connecté (null = anonyme). */
  async function as(userId, sql, params = []) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
    await db.exec(userId ? 'set role authenticated' : 'set role anon');
    try {
      return (await db.query(sql, params)).rows;
    } finally {
      await db.exec('reset role');
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  }

  /** Appelle une fonction de l'API et renvoie sa valeur. */
  async function rpc(userId, name, ...args) {
    const marks = args.map((_, i) => `$${i + 1}`).join(', ');
    const values = args.map((a) =>
      a !== null && typeof a === 'object' && !isUuidArray(a) ? JSON.stringify(a) : a);
    const rows = await as(userId, `select public.${name}(${marks}) as r`, values);
    return rows[0]?.r;
  }

  /** Requête d'administration (contourne le RLS) pour vérifier l'état réel. */
  async function admin(sql, params = []) {
    return (await db.query(sql, params)).rows;
  }

  /** Nouveau compte, comme à l'inscription : en attente, sauf invitation ou `active`. */
  async function createUser(email, fullName, { active = false, metadata = {} } = {}) {
    const id = randomUUID();
    await admin(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
      [id, email, JSON.stringify({ full_name: fullName, ...metadata })]);
    if (active) await admin(`update profiles set status = 'active' where id = $1`, [id]);
    return id;
  }

  return { db, as, rpc, admin, createUser, apply };
}

const isUuidArray = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string');

/** Une quincaillerie complète : 2 boutiques, 1 employé par rôle, 2 produits. */
export async function seedShop(h, prefix = 'a') {
  const owner = await h.createUser(`${prefix}-owner@test.cd`, 'Patron', { active: true });
  // Une entreprise naît de la validation d'une inscription.
  const [{ org }] = await h.admin(
    `select app.create_organization($1, $2, 'Centre', $3) as org`, [owner, `Quincaillerie ${prefix}`, `${prefix}C1`]);
  const O = org.organization_id;
  const B = org.branch_id;
  const [{ id: B2 }] = await h.as(owner,
    `insert into branches (organization_id, code, name) values ($1, $2, 'Marché') returning id`,
    [O, `${prefix.toUpperCase()}M2`]);

  const staff = {};
  for (const role of ['manager', 'cashier', 'seller']) {
    const email = `${prefix}-${role}@test.cd`;
    // L'invitation précède l'inscription : le compte est actif d'emblée.
    const invite = await h.rpc(owner, 'invite_member', O, email, role, [B]);
    staff[role] = await h.createUser(email, role);
    await h.rpc(staff[role], 'accept_invitation', invite.token);
  }

  const product = async (name, price, cost) => {
    const [{ id }] = await h.as(owner,
      `insert into products (organization_id, name, unit, sale_price, sale_currency)
       values ($1, $2, 'pièce', $3, 'CDF') returning id`, [O, name, price]);
    await h.as(owner,
      `insert into product_costs (product_id, organization_id, purchase_price, purchase_currency)
       values ($1, $2, $3, 'CDF')`, [id, O, cost]);
    return id;
  };
  const cement = await product('Ciment 50 kg', 30000, 24000);
  const hammer = await product('Marteau', 12000, 8000);
  for (const p of [cement, hammer]) {
    await h.rpc(owner, 'adjust_stock',
      { branch_id: B, product_id: p, type: 'initial', quantity: 20, idempotency_key: uuid() });
  }
  const [{ id: customer }] = await h.as(owner,
    `insert into customers (organization_id, name) values ($1, 'Chantier Kasa') returning id`, [O]);

  const [{ id: rate }] = await h.as(owner,
    `insert into exchange_rates (organization_id, cdf_per_usd) values ($1, 2850) returning id`, [O]);

  const stock = async (p, branch = B) => Number((await h.admin(
    `select quantity from branch_products where branch_id = $1 and product_id = $2`, [branch, p]))[0].quantity);

  return { owner, ...staff, O, B, B2, cement, hammer, customer, rate, stock };
}

/** Panier standard : n sacs de ciment payés comptant en CDF. */
export function cashSale(shop, qty = 2, extra = {}) {
  return {
    sale_id: uuid(), idempotency_key: uuid(), branch_id: shop.B, currency: 'CDF',
    items: [{ product_id: shop.cement, quantity: qty, unit_price: 30000 }],
    payments: [{ amount: 30000 * qty, currency: 'CDF', method: 'cash' }],
    ...extra,
  };
}
