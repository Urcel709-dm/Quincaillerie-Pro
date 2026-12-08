'use client';

// Base locale (IndexedDB, via Dexie). Réservée au navigateur : `localDb()` est
// appelée à la demande, jamais au chargement du module.
//
// La file d'attente (`outbox`) et les ventes locales ne sont JAMAIS vidées par une
// mise à jour de schéma ni par une déconnexion : ce sont des ventes réelles.

import { LIST_LIMIT, SEARCH_LIMIT } from '@/lib/sales';
import Dexie, { type Table } from 'dexie';
import type { Currency } from '@/lib/money';
import type { Receipt } from '@/lib/printer/receipt';
import {
  fold,
  mapRows,
  toLocalCustomer,
  toLocalProduct,
  toLocalRate,
  toLocalStock,
  toLocalUnit,
  type LocalCustomer,
  type LocalProduct,
  type LocalRate,
  type LocalStock,
  type LocalUnit,
} from '@/lib/offline/rows';
import { historyRows, isExpired, type HistoryEntity, type HistoryPage, type HistoryRow } from '@/lib/offline/history';
import type { PinRecord } from '@/lib/offline/pin';
import { currentSpace, databaseName, LEGACY_DB } from '@/lib/offline/space';
import type { Cursor, PullPage, PullStore, SyncStore } from '@/lib/sync/engine';
import { estimatedStock, type OutboxOp } from '@/lib/sync/model';
import type { CustomerChoice, SaleProduct } from '@/services/sales';

export type LocalSaleRecord = {
  saleId: string;
  opId: string;
  userId: string;
  branchId: string;
  number: string;
  createdAt: number;
  currency: Currency;
  total: number;
  receipt: Receipt;
};

/** Ce qu'il faut savoir hors ligne : qui, quelle boutique, quels droits, quelle entreprise. */
export type OfflineProfile = {
  userId: string;
  userName: string;
  organizationId: string;
  company: Receipt['company'];
  branch: { id: string; code: string; name: string; address: string | null; phone: string | null };
  branches: { id: string; code: string; name: string }[];
  /** Empreinte des droits : si elle change, l'historique est retéléchargé. */
  rights?: string;
  flags: { canPay: boolean; canOverride: boolean; canDiscount: boolean; canCredit: boolean };
  savedAt: number;
};

export type DeviceInfo = { id: string; code: string; branchId: string };

type MetaRow = { key: string; value: unknown };

class LocalDb extends Dexie {
  products!: Table<LocalProduct, string>;
  productUnits!: Table<LocalUnit, string>;
  branchProducts!: Table<LocalStock, string>;
  customers!: Table<LocalCustomer, string>;
  exchangeRates!: Table<LocalRate, string>;
  outbox!: Table<OutboxOp, string>;
  localSales!: Table<LocalSaleRecord, string>;
  meta!: Table<MetaRow, string>;
  categories!: Table<Record<string, unknown>, string>;
  history!: Table<HistoryRow, [string, string, string]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      products: 'id, barcode, sku',
      productUnits: 'id, productId',
      branchProducts: 'key, productId, branchId',
      customers: 'id',
      exchangeRates: 'id, effectiveAt',
      outbox: 'opId, userId, state, createdAt',
      localSales: 'saleId, userId, createdAt',
      meta: 'key',
    });
    // Version 2 : catégories et historique. Le catalogue est retéléchargé une fois
    // (curseur à zéro) ; la file d'attente et les reçus ne bougent pas.
    this.version(2)
      .stores({ categories: 'id', history: '[userId+entity+id], [userId+entity], userId' })
      .upgrade((tx) => tx.table('meta').where('key').startsWith('cursor:').modify({ value: { xid: '0', seq: 0 } }));
    // Version 3 : catégorie des produits et seuils de stock. Mêmes tables, catalogue retéléchargé.
    this.version(3)
      .stores({})
      .upgrade((tx) => tx.table('meta').where('key').startsWith('cursor:').modify({ value: { xid: '0', seq: 0 } }));
  }
}

const instances = new Map<string, LocalDb>();

/** La base de l'entreprise en cours (une base par entreprise). */
export function localDb(): LocalDb {
  const organizationId = currentSpace();
  const name = databaseName(organizationId);
  let db = instances.get(name);
  if (!db) {
    db = new LocalDb(name);
    // Dexie fait attendre toute lecture ou écriture jusqu'à la fin de la reprise.
    if (organizationId) db.on('ready', (opened) => adoptLegacy(opened as LocalDb, organizationId));
    instances.set(name, db);
  }
  return db;
}

/** Pour les tests : referme les bases ouvertes. */
export function closeLocalDbs(): void {
  for (const db of instances.values()) db.close();
  instances.clear();
}

/**
 * Reprend, une seule fois, ce que l'ancienne base unique gardait pour cette
 * entreprise : file d'attente, reçus, appareil et compteur. Le catalogue n'est pas
 * repris (il pouvait être mélangé) : il est retéléchargé. Rien n'est effacé.
 */
async function adoptLegacy(target: LocalDb, organizationId: string): Promise<void> {
  const meta = target.table<MetaRow, string>('meta');
  if (await meta.get('adopted')) return;
  if (!(await Dexie.exists(LEGACY_DB))) return;
  const legacy = new LocalDb(LEGACY_DB);
  try {
    const profile = (await legacy.meta.get('profile'))?.value as OfflineProfile | undefined;
    if (profile?.organizationId !== organizationId) return;
    const [ops, sales, kept] = await Promise.all([
      legacy.outbox.toArray(),
      legacy.localSales.toArray(),
      legacy.meta.bulkGet(['profile', 'device', 'counter']),
    ]);
    await target.transaction('rw', ['outbox', 'localSales', 'meta'], async () => {
      await target.table('outbox').bulkPut(ops);
      await target.table('localSales').bulkPut(sales);
      await meta.bulkPut(kept.filter((row): row is MetaRow => row !== undefined));
      await meta.put({ key: 'adopted', value: true });
    });
  } finally {
    legacy.close();
  }
}

/** Demande au navigateur de ne pas effacer la base locale quand l'espace manque. */
export async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Refusé ou indisponible : la base reste utilisable.
  }
}

// ---------------------------------------------------------------------------
//  Méta-données
// ---------------------------------------------------------------------------

async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await localDb().meta.get(key))?.value as T | undefined;
}
async function setMeta(key: string, value: unknown): Promise<void> {
  await localDb().meta.put({ key, value });
}

export const getProfile = () => getMeta<OfflineProfile>('profile');
export const saveProfile = (profile: OfflineProfile) => setMeta('profile', profile);
export const getDevice = () => getMeta<DeviceInfo>('device');
export const getCachedLogo = (path: string) => getMeta<string>(`logo:${path}`);
export const saveCachedLogo = (path: string, dataUrl: string) => setMeta(`logo:${path}`, dataUrl);
export const saveDevice = (device: DeviceInfo) => setMeta('device', device);

// ---------------------------------------------------------------------------
//  Droits : la copie suit ce que la personne peut voir
// ---------------------------------------------------------------------------

/**
 * Efface la copie téléchargée (catalogue, historique, curseurs). La file d'attente,
 * les reçus, l'appareil et les clients saisis pas encore envoyés restent.
 */
export async function purgeCopies(userId: string, { forgetProfile = false } = {}): Promise<void> {
  const db = localDb();
  await db.transaction('rw', [db.categories, db.products, db.productUnits, db.branchProducts, db.customers, db.exchangeRates, db.history, db.meta, db.outbox], async () => {
    const unsent = await db.outbox.filter((op) => op.type === 'customer.create' && op.state !== 'synced' && op.state !== 'discarded').toArray();
    const keep = (await db.customers.bulkGet(unsent.map((op) => op.opId))).filter((row) => row !== undefined);
    await Promise.all([db.categories, db.products, db.productUnits, db.branchProducts, db.customers, db.exchangeRates].map((table) => table.clear()));
    await db.customers.bulkPut(keep);
    await db.history.where('userId').equals(userId).delete();
    await db.meta.where('key').startsWith('cursor:').delete();
    await db.meta.where('key').startsWith(`history:${userId}:`).delete();
    await db.meta.delete(`synced-at:${userId}`);
    if (forgetProfile) await db.meta.delete('profile');
  });
}

/** Garde le profil reçu du serveur ; si les droits de la personne ont changé, sa copie est refaite. */
export async function acceptProfile(profile: OfflineProfile): Promise<void> {
  const stored = await getProfile();
  const key = `rights:${profile.userId}`;
  const before = (await getMeta<string>(key)) ?? (stored?.userId === profile.userId ? stored.rights : undefined);
  if (before !== undefined && before !== profile.rights) await purgeCopies(profile.userId);
  await setMeta(key, profile.rights);
  await saveProfile(profile);
}

/** Accès retiré : la copie et le profil quittent l'appareil, les opérations en attente restent. */
export async function revokeAccess(userId: string): Promise<void> {
  if ((await getProfile())?.userId === userId) await purgeCopies(userId, { forgetProfile: true });
}

// ---------------------------------------------------------------------------
//  Code PIN
// ---------------------------------------------------------------------------

export const getPin = (userId: string) => getMeta<PinRecord>(`pin:${userId}`);
export const savePin = (userId: string, record: PinRecord) => setMeta(`pin:${userId}`, record);
export const clearPin = async (userId: string) => {
  await localDb().meta.delete(`pin:${userId}`);
};

// ---------------------------------------------------------------------------
//  File d'attente (SyncStore)
// ---------------------------------------------------------------------------

export const outboxStore: SyncStore = {
  listOps: () => localDb().outbox.toArray(),
  putOps: async (ops) => {
    await localDb().outbox.bulkPut(ops);
  },
};

export const listOutbox = (): Promise<OutboxOp[]> => localDb().outbox.orderBy('createdAt').toArray();

/** Remet une opération en conflit ou refusée dans la file (bouton « Relancer »). */
export async function retryOp(opId: string): Promise<void> {
  const op = await localDb().outbox.get(opId);
  if (op && (op.state === 'conflict' || op.state === 'rejected')) {
    await localDb().outbox.put({ ...op, state: 'pending', errorCode: null, lastError: null });
  }
}

/** Les ventes déjà synchronisées n'ont plus besoin de rester dans la file : on garde le reçu. */
export async function pruneSynced(olderThanMs = 7 * 24 * 3600 * 1000): Promise<void> {
  const limit = Date.now() - olderThanMs;
  await localDb().outbox.where('state').equals('synced').and((op) => op.createdAt < limit).delete();
}

/** Met une saisie en file ; un nouveau client est visible aussitôt, y compris à la caisse. */
export async function queueOp(op: OutboxOp, customer?: LocalCustomer): Promise<void> {
  const db = localDb();
  await db.transaction('rw', [db.outbox, db.customers], async () => {
    await db.outbox.add(op);
    if (customer) await db.customers.put(customer);
  });
}

// ---------------------------------------------------------------------------
//  Descendant : le catalogue (PullStore)
// ---------------------------------------------------------------------------

export function pullStore(branchId: string): PullStore {
  const cursorKey = `cursor:${branchId}`;
  return {
    async getCursor(): Promise<Cursor> {
      return (await getMeta<Cursor>(cursorKey)) ?? { xid: '0', seq: 0 };
    },
    async applyPage(page: PullPage) {
      const db = localDb();
      // Lignes et curseur dans une même transaction : aucun curseur ne devance les données.
      await db.transaction('rw', [db.categories, db.products, db.productUnits, db.branchProducts, db.customers, db.exchangeRates, db.meta], async () => {
        await db.categories.bulkPut(page.categories.filter((row) => typeof row.id === 'string'));
        await db.products.bulkPut(mapRows(page.products, toLocalProduct));
        await db.productUnits.bulkPut(mapRows(page.product_units, toLocalUnit));
        await db.branchProducts.bulkPut(mapRows(page.branch_products, toLocalStock));
        await db.customers.bulkPut(mapRows(page.customers, toLocalCustomer));
        await db.exchangeRates.bulkPut(mapRows(page.exchange_rates, toLocalRate));
        await db.meta.put({ key: cursorKey, value: { xid: page.after_xid, seq: page.after_seq } satisfies Cursor });
      });
    },
  };
}

export async function catalogReady(branchId: string): Promise<boolean> {
  return (await getMeta<Cursor>(`cursor:${branchId}`)) !== undefined;
}

// ---------------------------------------------------------------------------
//  Descendant : l'historique, une copie par personne
// ---------------------------------------------------------------------------

export function historyStore(userId: string, branchId: string, rights: string): PullStore<HistoryPage> {
  const cursorKey = `history:${userId}:${branchId}`;
  const rightsKey = `history-rights:${userId}:${branchId}`;
  return {
    async getCursor(): Promise<Cursor> {
      const db = localDb();
      return db.transaction('rw', [db.history, db.meta], async () => {
        const seen = (await db.meta.get(rightsKey))?.value as string | undefined;
        if (seen !== undefined && seen !== rights) {
          // Droits changés : la copie ne correspond plus à ce que la personne peut voir.
          await db.history.where('userId').equals(userId).delete();
          await db.meta.delete(cursorKey);
        }
        await db.meta.put({ key: rightsKey, value: rights });
        return ((await db.meta.get(cursorKey))?.value as Cursor | undefined) ?? { xid: '0', seq: 0 };
      });
    },
    async applyPage(page) {
      const db = localDb();
      await db.transaction('rw', [db.history, db.meta], async () => {
        await db.history.bulkPut(historyRows(page, userId));
        await db.meta.put({ key: cursorKey, value: { xid: page.after_xid, seq: page.after_seq } satisfies Cursor });
      });
    },
  };
}

/** Date de la dernière mise à jour complète des données de cette personne. */
export const markSynced = (userId: string) => setMeta(`synced-at:${userId}`, Date.now());
export const getSyncedAt = (userId: string) => getMeta<number>(`synced-at:${userId}`);

export const listHistory = (userId: string, entity: HistoryEntity): Promise<HistoryRow[]> =>
  localDb().history.where('[userId+entity]').equals([userId, entity]).toArray();

export async function pruneHistory(now = Date.now()): Promise<void> {
  await localDb().history.filter((row) => isExpired(row, now)).delete();
}

// ---------------------------------------------------------------------------
//  Lectures pour la caisse hors ligne
// ---------------------------------------------------------------------------

export async function latestRate(): Promise<LocalRate | null> {
  const [latest] = await localDb().exchangeRates.orderBy('effectiveAt').reverse().limit(1).toArray();
  return latest ?? null;
}

export async function searchProductsLocal(branchId: string, query: string): Promise<SaleProduct[]> {
  const db = localDb();
  const term = fold(query.trim());
  // Sans saisie : toute la liste (menu déroulant de la caisse).
  const matches = await db.products
    .filter((product) => !product.archived && (!term || product.search.includes(term) || product.barcode === query.trim() || product.sku === query.trim()))
    .toArray();
  matches.sort((a, b) => Number(b.barcode === query.trim() || b.sku === query.trim()) - Number(a.barcode === query.trim() || a.sku === query.trim()) || a.name.localeCompare(b.name));
  const top = matches.slice(0, term ? SEARCH_LIMIT : LIST_LIMIT);
  const ids = top.map((product) => product.id);
  const [stocks, units, ops] = await Promise.all([
    db.branchProducts.where('key').anyOf(ids.map((id) => `${branchId}:${id}`)).toArray(),
    db.productUnits.where('productId').anyOf(ids).toArray(),
    db.outbox.toArray(),
  ]);
  const stockOf = new Map(stocks.map((row) => [row.productId, row]));
  return top.map((product) => {
    const stock = stockOf.get(product.id);
    const own = stock?.price != null && stock.currency != null;
    return {
      id: product.id,
      name: product.name,
      sku: product.sku,
      unit: product.unit,
      decimals: product.decimals,
      price: own ? (stock?.price ?? null) : product.price,
      currency: own ? (stock?.currency ?? product.currency) : product.currency,
      stock: estimatedStock(stock?.quantity ?? 0, product.id, ops),
      units: units
        .filter((unit) => unit.productId === product.id && !unit.archived)
        .sort((a, b) => Number(a.factor) - Number(b.factor))
        .map((unit) => ({ id: unit.id, label: unit.label, factor: unit.factor, price: unit.price, currency: unit.currency })),
    };
  });
}

export async function searchCustomersLocal(query: string): Promise<CustomerChoice[]> {
  const term = fold(query.trim());
  if (!term) return [];
  const rows = await localDb().customers.filter((customer) => !customer.archived && customer.search.includes(term)).limit(8).toArray();
  return rows.map((customer) => ({ id: customer.id, name: customer.name, phone: customer.phone }));
}

// ---------------------------------------------------------------------------
//  Écriture d'une vente locale (une seule transaction)
// ---------------------------------------------------------------------------

/** Prochain numéro de la série de cet appareil. À appeler dans la transaction d'écriture. */
export async function nextCounter(): Promise<number> {
  const db = localDb();
  const current = ((await db.meta.get('counter'))?.value as number | undefined) ?? 0;
  await db.meta.put({ key: 'counter', value: current + 1 });
  return current + 1;
}

/**
 * Écrit en une fois : le compteur, la ligne de file d'attente et la vente locale
 * (reçu). Si une étape échoue, rien n'est écrit.
 */
export async function commitLocalSale(
  build: (counter: number) => { op: OutboxOp; sale: LocalSaleRecord },
): Promise<{ op: OutboxOp; sale: LocalSaleRecord }> {
  const db = localDb();
  return db.transaction('rw', [db.meta, db.outbox, db.localSales], async () => {
    const counter = await nextCounter();
    const result = build(counter);
    await db.outbox.put(result.op);
    await db.localSales.put(result.sale);
    return result;
  });
}

export const listLocalSales = (userId: string): Promise<LocalSaleRecord[]> =>
  localDb().localSales.where('userId').equals(userId).reverse().sortBy('createdAt');
