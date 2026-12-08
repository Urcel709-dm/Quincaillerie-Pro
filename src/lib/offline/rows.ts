// Lignes reçues de `sync_pull` → lignes de la base locale. Fonctions pures : elles
// refusent une ligne mal formée au lieu de la copier. Aucun prix d'achat n'arrive
// ici (il vit dans une table à part, que `sync_pull` ne renvoie pas).

import { z } from 'zod';
import { fromDatabase, toDecimalString, type Currency } from '@/lib/money';

export type LocalProduct = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  decimals: boolean;
  price: string | null;
  currency: Currency;
  archived: boolean;
  categoryId?: string | null;
  /** Texte en minuscules pour la recherche (nom, marque, référence, code-barres). */
  search: string;
};

export type LocalUnit = {
  id: string;
  productId: string;
  label: string;
  factor: string;
  price: string | null;
  currency: Currency;
  archived: boolean;
};

export type LocalStock = {
  /** `boutique:produit` */
  key: string;
  branchId: string;
  productId: string;
  quantity: number;
  /** Seuil d'alerte. */
  minStock?: number | null;
  price: string | null;
  currency: Currency | null;
};

export type LocalCustomer = { id: string; name: string; phone: string | null; archived: boolean; search: string };

export type LocalRate = { id: string; cdfPerUsd: string; effectiveAt: string };

const num = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const text = z.string().nullish();

const decimal = (value: number | string | null | undefined): string | null =>
  value === null || value === undefined ? null : toDecimalString(fromDatabase(value));

export const fold = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const productRow = z.object({
  id: z.uuid(),
  name: z.string(),
  sku: text,
  barcode: text,
  brand: text,
  category_id: text,
  unit: z.string(),
  decimals_allowed: z.boolean(),
  sale_price: num.nullish(),
  sale_currency: currency,
  archived_at: text,
});

export function toLocalProduct(row: unknown): LocalProduct | null {
  const parsed = productRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    name: r.name,
    sku: r.sku ?? null,
    barcode: r.barcode ?? null,
    unit: r.unit,
    decimals: r.decimals_allowed,
    price: decimal(r.sale_price),
    currency: r.sale_currency,
    archived: Boolean(r.archived_at),
    categoryId: r.category_id ?? null,
    search: fold([r.name, r.brand, r.sku, r.barcode].filter(Boolean).join(' ')),
  };
}

const unitRow = z.object({
  id: z.uuid(),
  product_id: z.uuid(),
  label: z.string(),
  factor: num,
  sale_price: num.nullish(),
  sale_currency: currency,
  archived_at: text,
});

export function toLocalUnit(row: unknown): LocalUnit | null {
  const parsed = unitRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    productId: r.product_id,
    label: r.label,
    factor: String(Number(r.factor)),
    price: decimal(r.sale_price),
    currency: r.sale_currency,
    archived: Boolean(r.archived_at),
  };
}

const stockRow = z.object({
  product_id: z.uuid(),
  branch_id: z.uuid(),
  quantity: num,
  min_stock: num.nullish(),
  sale_price: num.nullish(),
  sale_currency: currency.nullish(),
});

export function toLocalStock(row: unknown): LocalStock | null {
  const parsed = stockRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  const own = r.sale_price != null && r.sale_currency != null;
  return {
    key: `${r.branch_id}:${r.product_id}`,
    branchId: r.branch_id,
    productId: r.product_id,
    quantity: Number(r.quantity),
    minStock: r.min_stock == null ? null : Number(r.min_stock),
    price: own ? decimal(r.sale_price) : null,
    currency: own ? (r.sale_currency ?? null) : null,
  };
}

const customerRow = z.object({ id: z.uuid(), name: z.string(), phone: text, archived_at: text });

export function toLocalCustomer(row: unknown): LocalCustomer | null {
  const parsed = customerRow.safeParse(row);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    name: r.name,
    phone: r.phone ?? null,
    archived: Boolean(r.archived_at),
    search: fold(`${r.name} ${r.phone ?? ''}`),
  };
}

const rateRow = z.object({ id: z.uuid(), cdf_per_usd: num, effective_at: z.string() });

export function toLocalRate(row: unknown): LocalRate | null {
  const parsed = rateRow.safeParse(row);
  if (!parsed.success) return null;
  return { id: parsed.data.id, cdfPerUsd: String(parsed.data.cdf_per_usd), effectiveAt: parsed.data.effective_at };
}

/** Garde les lignes valides ; les autres sont ignorées plutôt que copiées de travers. */
export function mapRows<T>(rows: readonly unknown[], convert: (row: unknown) => T | null): T[] {
  return rows.flatMap((row) => {
    const value = convert(row);
    return value === null ? [] : [value];
  });
}
