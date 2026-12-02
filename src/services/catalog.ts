import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// Lectures du catalogue. Le RLS limite déjà les lignes à l'entreprise de la
// personne connectée ; les prix d'achat vivent dans une table à part, que seule
// la permission « products.view_cost » permet de lire.

const currency = z.enum(['CDF', 'USD']);
const amount = z.union([z.number(), z.string()]).nullable();

const categoryRows = z.array(z.object({ id: z.uuid(), name: z.string() }));
export type CategoryRow = z.infer<typeof categoryRows>[number];

const productRows = z.array(
  z.object({
    id: z.uuid(),
    category_id: z.uuid().nullable(),
    name: z.string(),
    sku: z.string().nullable(),
    barcode: z.string().nullable(),
    brand: z.string().nullable(),
    unit: z.string(),
    decimals_allowed: z.boolean(),
    sale_price: amount,
    sale_currency: currency,
    archived_at: z.string().nullable(),
  }),
);
export type ProductRow = z.infer<typeof productRows>[number];

const unitRows = z.array(
  z.object({ id: z.uuid(), label: z.string(), factor: z.union([z.number(), z.string()]), sale_price: amount, sale_currency: currency }),
);
export type UnitRow = z.infer<typeof unitRows>[number];

const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

export async function listCategories(organizationId: string): Promise<CategoryRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('categories')
    .select('id, name')
    .eq('organization_id', organizationId)
    .is('archived_at', null)
    .order('name');
  if (error) throw unreadable('les catégories');
  return categoryRows.parse(data);
}

/** Nombre de produits en service par catégorie. */
export async function countProductsByCategory(organizationId: string): Promise<Record<string, number>> {
  const supabase = await createClient();
  const counts: Record<string, number> = {};
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('products')
      .select('category_id')
      .eq('organization_id', organizationId)
      .is('archived_at', null)
      .not('category_id', 'is', null)
      .range(from, from + 999);
    if (error) throw unreadable('les produits');
    for (const row of data) if (row.category_id) counts[row.category_id] = (counts[row.category_id] ?? 0) + 1;
    if (data.length < 1000) break;
  }
  return counts;
}

export const PAGE_SIZE = 40;

export type ProductQuery = { q?: string; categoryId?: string; archived?: boolean; page: number };

/** Caractères qui changeraient le sens d'un filtre PostgREST ou d'un motif LIKE. */
const searchTerm = (value: string) => value.replace(/[,()%*\\_]/g, ' ').trim().slice(0, 80);

export async function listProducts(
  organizationId: string,
  { q, categoryId, archived = false, page }: ProductQuery,
): Promise<{ rows: ProductRow[]; total: number }> {
  const supabase = await createClient();
  let query = supabase
    .from('products')
    .select('id, category_id, name, sku, barcode, brand, unit, decimals_allowed, sale_price, sale_currency, archived_at', {
      count: 'exact',
    })
    .eq('organization_id', organizationId)
    .order('name')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  query = archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
  if (categoryId) query = query.eq('category_id', categoryId);
  const term = q ? searchTerm(q) : '';
  if (term) {
    query = query.or(['name', 'sku', 'barcode', 'brand'].map((column) => `${column}.ilike.%${term}%`).join(','));
  }
  const { data, error, count } = await query;
  if (error) throw unreadable('les produits');
  return { rows: productRows.parse(data), total: count ?? 0 };
}

export async function getProduct(organizationId: string, id: string): Promise<ProductRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('id, category_id, name, sku, barcode, brand, unit, decimals_allowed, sale_price, sale_currency, archived_at')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('le produit');
  return data ? productRows.parse([data])[0]! : null;
}

export async function listProductUnits(organizationId: string, productId: string): Promise<UnitRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('product_units')
    .select('id, label, factor, sale_price, sale_currency')
    .eq('organization_id', organizationId)
    .eq('product_id', productId)
    .is('archived_at', null)
    .order('factor');
  if (error) throw unreadable('les unités de vente');
  return unitRows.parse(data);
}

/** Prix d'achat du produit ; vide si la personne n'a pas le droit de le voir. */
export async function getProductCost(
  organizationId: string,
  productId: string,
): Promise<{ price: number | string; currency: 'CDF' | 'USD' } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('product_costs')
    .select('purchase_price, purchase_currency')
    .eq('organization_id', organizationId)
    .eq('product_id', productId)
    .maybeSingle();
  if (error) throw unreadable('le prix d’achat');
  if (!data) return null;
  const parsed = z.object({ purchase_price: z.union([z.number(), z.string()]), purchase_currency: currency }).parse(data);
  return { price: parsed.purchase_price, currency: parsed.purchase_currency };
}
