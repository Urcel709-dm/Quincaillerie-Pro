// Hors ligne de bout en bout : le vrai code de l'appareil (base locale, file,
// synchronisation), les vraies adresses /api/sync et leur code serveur, sur la
// vraie base (toutes les migrations, PGlite). Seuls Supabase (le transport) et le
// réseau sont remplacés. Les scénarios sont ceux du plan (docs/11, 11.4).
//
// Un « appareil » est un espace local distinct (selectSpace).

import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase, seedShop, type Harness, type Shop } from '../db/harness.mjs';

const world = vi.hoisted(() => ({ h: null as unknown, user: '', network: 'up' as 'up' | 'down' | 'answer-lost' }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/services/company-queries', () => ({ logoDataUrl: async () => null }));
vi.mock('@/services/session', async () => {
  const { accessSchema, landingFor } = await import('@/lib/access');
  const getAccess = async () => accessSchema.parse(await (world.h as Harness).rpc(world.user, 'my_access'));
  const shopContext = async () => {
    const access = await getAccess();
    return landingFor(access) ? null : { access, organization: access.organizations[0]! };
  };
  return { getAccess, shopContext };
});
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    const h = world.h as Harness;
    const answer = async <T,>(run: () => Promise<T>) => {
      try {
        return { data: await run(), error: null };
      } catch (e) {
        return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
      }
    };
    return {
      rpc: (name: string, args: Record<string, unknown>) =>
        answer(async () => {
          const names = Object.keys(args);
          const values = names.map((n) => (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n]));
          const rows = await h.as<{ r: unknown }>(world.user, `select public.${name}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, values);
          return rows[0]?.r;
        }),
      from: (table: string) => ({
        select: (columns: string) => ({
          eq: (column: string, value: string) => ({
            maybeSingle: () => answer(async () => (await h.as(world.user, `select ${columns} from ${table} where ${column} = $1`, [value]))[0] ?? null),
          }),
        }),
      }),
    };
  },
}));

const { POST } = await import('@/app/api/sync/[action]/route');
const db = await import('@/lib/offline/db');
const { selectSpace } = await import('@/lib/offline/space');
const { prepareDevice, runSync } = await import('@/lib/offline/sync-client');
const { buildLocalSale } = await import('@/lib/offline/local-sale');
const { buildCustomer, buildExpense, buildPayment } = await import('@/lib/offline/local-writes');
const { buildView } = await import('@/lib/offline/views');
const { HISTORY_ENTITIES } = await import('@/lib/offline/history');
const { NO_NETWORK } = await import('@/lib/sync/model');

vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
  if (world.network === 'down') throw new TypeError('fetch failed');
  const request = new Request(`https://qp.test${path}`, { ...init, headers: { ...(init.headers as object), origin: 'https://qp.test', host: 'qp.test' } });
  const response = await POST(request as never, { params: Promise.resolve({ action: path.split('/').pop()! }) });
  if (world.network === 'answer-lost' && path.endsWith('/push')) throw new TypeError('fetch failed');
  return response;
});

let h: Harness;
let shop: Shop & { hammer: string; manager: string; seller: string; stock: (product: string) => Promise<number> };

beforeAll(async () => {
  h = await createDatabase();
  world.h = h;
  shop = (await seedShop(h, 'q')) as typeof shop;
  await h.rpc(shop.cashier, 'open_cash_session', shop.B, 'CDF', 0);
});

const count = async (table: string) => Number((await h.admin<{ c: string }>(`select count(*) c from ${table} where organization_id = $1`, [shop.O]))[0]!.c);
const writer = () => ({ userId: shop.cashier, now: Date.now(), newId: () => crypto.randomUUID() });
const must = <T,>(built: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!built.ok) throw new Error(built.error);
  return built.value;
};

/** Ce que l'écran « Données de l'appareil » lit. */
async function screen(userId: string, branchId: string) {
  const local = db.localDb();
  const [products, stocks, customers, categories, ops, localSales, ...history] = await Promise.all([
    local.products.toArray(),
    local.branchProducts.toArray(),
    local.customers.toArray(),
    local.categories.toArray(),
    local.outbox.toArray(),
    db.listLocalSales(userId),
    ...HISTORY_ENTITIES.map((entity) => db.listHistory(userId, entity)),
  ]);
  return {
    userId, branchId, products, stocks, customers, categories, ops, localSales,
    history: Object.fromEntries(HISTORY_ENTITIES.map((entity, i) => [entity, history[i]!.map((r) => r.data)])) as Parameters<typeof buildView>[1]['history'],
  };
}

/** Comme la caisse hors ligne : reçu et ligne de file écrits ensemble. */
async function sell(userId: string, quantity: number, options: { customer?: { id: string; name: string; phone: string | null }; paid?: boolean; name?: string } = {}) {
  const saleId = crypto.randomUUID();
  const device = (await db.getDevice())!;
  const profile = (await db.getProfile())!;
  const rate = await db.latestRate();
  const [product] = await db.searchProductsLocal(device.branchId, 'ciment');
  await db.commitLocalSale((counter) => {
    const built = buildLocalSale({
      saleId, idempotencyKey: saleId, deviceCode: device.code, counter, soldAt: new Date(), currency: 'CDF',
      customer: options.customer ?? null,
      customerName: options.name,
      items: [{ productId: product!.id, name: product!.name, unitLabel: product!.unit, quantity: String(quantity), unitPrice: product!.price!, factor: 1 }],
      payments: options.paid === false ? [] : [{ kind: 'payment', method: 'cash', currency: 'CDF', amount: String(30000 * quantity) }],
      rate: rate ? { id: rate.id, cdfPerUsd: rate.cdfPerUsd } : null,
      company: profile.company, branch: profile.branch, cashier: profile.userName,
    });
    return {
      op: { opId: saleId, userId, type: 'sale.create', payload: built.payload, state: 'pending', attempts: 0, errorCode: null, lastError: null, createdAt: Date.now(), label: built.number },
      sale: { saleId, opId: saleId, userId, branchId: device.branchId, number: built.number, createdAt: Date.now(), currency: 'CDF', total: built.receipt.total, receipt: built.receipt },
    };
  });
  return saleId;
}

async function openDevice(name: string, userId: string) {
  selectSpace(name);
  world.user = userId;
  world.network = 'up';
  if (!(await db.getDevice())) {
    const prepared = await prepareDevice(shop.B, name);
    expect(prepared.ok ? null : prepared.error).toBeNull();
  }
}

describe('hors ligne de bout en bout', () => {
  let credit: string;

  it('copie le catalogue et l’historique sur l’appareil', async () => {
    await openDevice('telephone-1', shop.cashier);
    const outcome = await runSync(shop.cashier);
    expect(outcome.error).toBeNull();
    const data = await screen(shop.cashier, shop.B);
    expect(buildView('inventory', data).rows.map((r) => r.value)).toEqual(['20 pièce', '20 pièce']);
    expect(buildView('products', data).rows[0]!.value.replace(/\s/g, ' ')).toBe('30 000 FC / pièce');
    expect(data.history.expense_categories.length).toBeGreaterThan(0);
  });

  it('garde tout sans réseau, puis n’envoie rien deux fois malgré une réponse perdue', async () => {
    await openDevice('telephone-1', shop.cashier);
    world.network = 'down';

    await sell(shop.cashier, 2);
    const marie = must(buildCustomer({ name: 'Marie', phone: '081', address: '' }, writer()));
    await db.queueOp(marie.op, marie.customer);
    credit = await sell(shop.cashier, 1, { customer: marie.customer, paid: false });

    const debt = buildView('credits', await screen(shop.cashier, shop.B)).rows[0]!.debt!;
    await db.queueOp(must(buildPayment(debt, { amount: '10000', currency: 'CDF', method: 'cash', reference: '' }, await db.latestRate(), writer())));
    const category = String((await screen(shop.cashier, shop.B)).history.expense_categories[0]!.id);
    await db.queueOp(must(buildExpense({ branchId: shop.B, categoryId: category, description: 'Moto', amount: '2000', currency: 'CDF', method: 'cash', spentOn: '' }, writer())));

    expect((await runSync(shop.cashier)).error).toBe(NO_NETWORK);
    expect((await db.listOutbox()).map((op) => op.state)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
    expect(buildView('inventory', await screen(shop.cashier, shop.B)).rows[0]!.value).toBe('17 pièce');
    expect(await count('sales')).toBe(0);

    // Le serveur applique le premier lot, mais la réponse se perd.
    world.network = 'answer-lost';
    expect((await runSync(shop.cashier)).error).toBe(NO_NETWORK);
    expect(await count('sales')).toBe(1);

    world.network = 'up';
    expect((await runSync(shop.cashier)).error).toBeNull();
    // Triées : deux saisies de la même milliseconde n'ont pas d'ordre garanti dans la liste.
    expect((await db.listOutbox()).map((op) => `${op.type} ${op.state} ${op.lastError}`).sort()).toEqual(
      ['customer.create', 'expense.create', 'sale.create', 'sale.create', 'sale.payment'].map((type) => `${type} synced null`),
    );
    expect([await count('sales'), await count('expenses')]).toEqual([2, 1]);
    expect(await shop.stock(shop.cement)).toBe(17);
  });

  it('affiche ensuite les chiffres du serveur', async () => {
    await openDevice('telephone-1', shop.cashier);
    const data = await screen(shop.cashier, shop.B);
    expect(buildView('inventory', data).rows[0]!.value).toBe('17 pièce');
    expect(buildView('sales', data).rows).toHaveLength(2);
    const [row, ...others] = buildView('credits', data).rows;
    expect(others).toEqual([]);
    expect(row!.debt).toMatchObject({ saleId: credit, remaining: 2_000_000n });
    expect(row!.flag).toBeUndefined();
    expect(buildView('expenses', data).rows).toMatchObject([{ title: 'Moto' }]);
  });

  it('deux appareils vendent le dernier stock : une vente passe, l’autre est en conflit', async () => {
    await openDevice('telephone-1', shop.cashier);
    await runSync(shop.cashier);
    await openDevice('telephone-2', shop.manager);
    await h.rpc(shop.manager, 'open_cash_session', shop.B, 'CDF', 0).catch(() => {});
    await runSync(shop.manager);

    // Chacun, sans réseau, vend 12 des 17 sacs.
    selectSpace('telephone-1');
    const first = await sell(shop.cashier, 12);
    selectSpace('telephone-2');
    const second = await sell(shop.manager, 12);

    selectSpace('telephone-1');
    world.user = shop.cashier;
    await runSync(shop.cashier);
    selectSpace('telephone-2');
    world.user = shop.manager;
    await runSync(shop.manager);

    expect((await db.listOutbox()).find((op) => op.opId === second)).toMatchObject({ state: 'conflict', errorCode: 'QP001' });
    expect(await shop.stock(shop.cement)).toBe(5);
    const sold = await h.admin<{ id: string }>('select id from sales where id = any($1)', [[first, second]]);
    expect(sold.map((s) => s.id)).toEqual([first]);
    expect(buildView('sales', await screen(shop.manager, shop.B)).rows[0]!.flag).toBe('À arbitrer');
  });

  it('une décision du responsable arrive sur l’appareil, et le stock n’est pas compté deux fois', async () => {
    selectSpace('telephone-2');
    const [conflict] = (await db.listOutbox()).filter((op) => op.state === 'conflict');
    await h.rpc(shop.owner, 'resolve_sync_operation', conflict!.opId, 'accept', 'Marchandise bien sortie');
    expect(await shop.stock(shop.cement)).toBe(-7);

    world.user = shop.manager;
    await runSync(shop.manager);
    expect((await db.localDb().outbox.get(conflict!.opId))!.state).toBe('synced');
    expect(buildView('inventory', await screen(shop.manager, shop.B)).rows[0]!.value).toBe('-7 pièce');
    expect((await db.listOutbox()).filter((op) => op.state === 'conflict')).toEqual([]);
  });

  it('le nom du client saisi hors ligne arrive sur la facture ; la caisse liste tout sans saisie', async () => {
    await openDevice('telephone-1', shop.cashier);
    await runSync(shop.cashier);
    expect((await db.searchProductsLocal(shop.B, '')).length).toBe(await db.localDb().products.count());

    world.network = 'down';
    const sale = await sell(shop.cashier, 1, { name: ' Maman Nzuzi ' });
    expect((await db.listLocalSales(shop.cashier)).find((s) => s.saleId === sale)!.receipt.customer).toMatchObject({ name: 'Maman Nzuzi' });

    world.network = 'up';
    await h.admin('update branch_products set quantity = 5 where branch_id = $1 and product_id = $2', [shop.B, shop.cement]);
    expect((await runSync(shop.cashier)).error).toBeNull();
    const [invoice] = await h.admin<{ name: string }>(`select snapshot->'customer'->>'name' as name from invoices where sale_id = $1`, [sale]);
    expect(invoice!.name).toBe('Maman Nzuzi');
  });

  it('un compte désactivé perd la copie, pas ses opérations en attente', async () => {
    await openDevice('telephone-1', shop.cashier);
    await runSync(shop.cashier);
    await sell(shop.cashier, 1);
    await h.admin(`update profiles set status = 'disabled' where id = $1`, [shop.cashier]);
    const sold = await shop.stock(shop.cement);

    const outcome = await runSync(shop.cashier);
    expect(outcome).toMatchObject({ error: 'Votre accès à cette entreprise n’est plus actif.', signIn: false });
    expect(await db.getProfile()).toBeUndefined();
    expect(await db.localDb().products.count()).toBe(0);
    expect(await db.listHistory(shop.cashier, 'sales')).toEqual([]);
    expect((await db.listOutbox()).filter((op) => op.state !== 'synced')).toHaveLength(1);
    expect(await shop.stock(shop.cement)).toBe(sold);
  });
});
