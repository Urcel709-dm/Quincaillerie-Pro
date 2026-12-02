import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { listProducts, PAGE_SIZE, type ProductRow } from '@/services/catalog';

// Lectures du stock. Le RLS limite les lignes aux boutiques que la personne peut
// voir ; les écrans n'affichent que ce que la base renvoie.

const qty = z.union([z.number(), z.string()]);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

const stockRows = z.array(
  z.object({
    product_id: z.uuid(),
    quantity: qty,
    min_stock: qty,
    shelf_location: z.string().nullable(),
  }),
);

export type StockRow = {
  product: ProductRow;
  quantity: number | string;
  minStock: number | string;
  shelf: string | null;
  low: boolean;
};

const isLow = (quantity: number | string, min: number | string) => Number(quantity) <= Number(min);

async function stockFor(branchId: string, productIds: string[]) {
  if (productIds.length === 0) return new Map<string, z.infer<typeof stockRows>[number]>();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('branch_products')
    .select('product_id, quantity, min_stock, shelf_location')
    .eq('branch_id', branchId)
    .in('product_id', productIds);
  if (error) throw unreadable('le stock');
  return new Map(stockRows.parse(data).map((row) => [row.product_id, row]));
}

export type StockQuery = { q?: string; categoryId?: string; low?: boolean; page: number };

/** Produits en service d'une boutique avec leur quantité. « low » : seulement ceux au seuil ou en dessous. */
export async function listStock(
  organizationId: string,
  branchId: string,
  { q, categoryId, low = false, page }: StockQuery,
): Promise<{ rows: StockRow[]; total: number }> {
  if (!low) {
    const { rows, total } = await listProducts(organizationId, { q, categoryId, page });
    const stock = await stockFor(branchId, rows.map((product) => product.id));
    return {
      total,
      rows: rows.map((product) => {
        const row = stock.get(product.id);
        const quantity = row?.quantity ?? 0;
        const minStock = row?.min_stock ?? 0;
        return { product, quantity, minStock, shelf: row?.shelf_location ?? null, low: isLow(quantity, minStock) };
      }),
    };
  }

  // Comparer deux colonnes n'est pas possible dans une requête simple : on lit
  // les lignes de la boutique par paquets et on garde celles au seuil.
  const supabase = await createClient();
  const lowIds: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('branch_products')
      .select('product_id, quantity, min_stock, shelf_location')
      .eq('branch_id', branchId)
      .order('product_id')
      .range(from, from + 999);
    if (error) throw unreadable('le stock');
    const parsed = stockRows.parse(data);
    for (const row of parsed) if (isLow(row.quantity, row.min_stock)) lowIds.push(row.product_id);
    if (parsed.length < 1000) break;
  }
  // Les produits archivés n'apparaissent pas : on ne compte que les produits en service.
  const active: ProductRow[] = [];
  for (let i = 0; i < lowIds.length; i += 100) {
    const { data, error } = await supabase
      .from('products')
      .select('id, category_id, name, sku, barcode, brand, unit, decimals_allowed, sale_price, sale_currency, archived_at')
      .eq('organization_id', organizationId)
      .is('archived_at', null)
      .in('id', lowIds.slice(i, i + 100));
    if (error) throw unreadable('les produits');
    active.push(...(data as ProductRow[]));
  }
  active.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const slice = active.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const stock = await stockFor(branchId, slice.map((product) => product.id));
  return {
    total: active.length,
    rows: slice.map((product) => {
      const row = stock.get(product.id);
      return {
        product,
        quantity: row?.quantity ?? 0,
        minStock: row?.min_stock ?? 0,
        shelf: row?.shelf_location ?? null,
        low: true,
      };
    }),
  };
}

const movementRows = z.array(
  z.object({
    id: z.uuid(),
    product_id: z.uuid(),
    type: z.string(),
    quantity: qty,
    quantity_after: qty,
    reason: z.string().nullable(),
    negative_override: z.boolean(),
    created_at: z.string(),
  }),
);

export type MovementView = {
  id: string;
  productName: string;
  unit: string;
  type: string;
  quantity: number | string;
  after: number | string;
  reason: string | null;
  negative: boolean;
  at: string;
};

const MOVEMENTS_PER_PAGE = 50;
export { MOVEMENTS_PER_PAGE };

async function productNames(ids: string[]) {
  const names = new Map<string, { name: string; unit: string }>();
  if (ids.length === 0) return names;
  const supabase = await createClient();
  const { data, error } = await supabase.from('products').select('id, name, unit').in('id', ids);
  if (error) throw unreadable('les produits');
  for (const row of z.array(z.object({ id: z.uuid(), name: z.string(), unit: z.string() })).parse(data)) {
    names.set(row.id, { name: row.name, unit: row.unit });
  }
  return names;
}

export async function listMovements(
  branchId: string,
  { page, productId }: { page: number; productId?: string },
): Promise<{ rows: MovementView[]; total: number }> {
  const supabase = await createClient();
  let query = supabase
    .from('inventory_movements')
    .select('id, product_id, type, quantity, quantity_after, reason, negative_override, created_at', { count: 'exact' })
    .eq('branch_id', branchId)
    .order('created_at', { ascending: false })
    .range((page - 1) * MOVEMENTS_PER_PAGE, page * MOVEMENTS_PER_PAGE - 1);
  if (productId) query = query.eq('product_id', productId);
  const { data, error, count } = await query;
  if (error) throw unreadable('les mouvements');
  const rows = movementRows.parse(data);
  const names = await productNames([...new Set(rows.map((row) => row.product_id))]);
  return {
    total: count ?? 0,
    rows: rows.map((row) => ({
      id: row.id,
      productName: names.get(row.product_id)?.name ?? 'Produit',
      unit: names.get(row.product_id)?.unit ?? '',
      type: row.type,
      quantity: row.quantity,
      after: row.quantity_after,
      reason: row.reason,
      negative: row.negative_override,
      at: row.created_at,
    })),
  };
}

// --- Transferts -------------------------------------------------------------

const transferRows = z.array(
  z.object({
    id: z.uuid(),
    from_branch_id: z.uuid(),
    to_branch_id: z.uuid(),
    status: z.enum(['draft', 'prepared', 'shipped', 'received', 'cancelled']),
    note: z.string().nullable(),
    created_at: z.string(),
    cancel_reason: z.string().nullable(),
  }),
);
export type TransferRow = z.infer<typeof transferRows>[number];

export async function listTransfers(organizationId: string): Promise<TransferRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('stock_transfers')
    .select('id, from_branch_id, to_branch_id, status, note, created_at, cancel_reason')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw unreadable('les transferts');
  return transferRows.parse(data);
}

export type TransferDetail = TransferRow & {
  items: { productId: string; name: string; unit: string; decimals: boolean; quantity: number | string; received: number | string | null }[];
};

export async function getTransfer(organizationId: string, id: string): Promise<TransferDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('stock_transfers')
    .select('id, from_branch_id, to_branch_id, status, note, created_at, cancel_reason')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('le transfert');
  if (!data) return null;
  const transfer = transferRows.parse([data])[0]!;
  const items = await supabase
    .from('stock_transfer_items')
    .select('product_id, quantity, received_qty')
    .eq('transfer_id', id);
  if (items.error) throw unreadable('les produits du transfert');
  const parsed = z
    .array(z.object({ product_id: z.uuid(), quantity: qty, received_qty: qty.nullable() }))
    .parse(items.data);
  const products = await supabase
    .from('products')
    .select('id, name, unit, decimals_allowed')
    .in('id', parsed.map((item) => item.product_id));
  if (products.error) throw unreadable('les produits');
  const info = new Map(
    z
      .array(z.object({ id: z.uuid(), name: z.string(), unit: z.string(), decimals_allowed: z.boolean() }))
      .parse(products.data)
      .map((row) => [row.id, row]),
  );
  return {
    ...transfer,
    items: parsed.map((item) => ({
      productId: item.product_id,
      name: info.get(item.product_id)?.name ?? 'Produit',
      unit: info.get(item.product_id)?.unit ?? '',
      decimals: info.get(item.product_id)?.decimals_allowed ?? false,
      quantity: item.quantity,
      received: item.received_qty,
    })),
  };
}

// --- Inventaires ------------------------------------------------------------

const countRows = z.array(
  z.object({
    id: z.uuid(),
    branch_id: z.uuid(),
    status: z.enum(['open', 'validated', 'cancelled']),
    note: z.string().nullable(),
    created_at: z.string(),
    validated_at: z.string().nullable(),
  }),
);
export type CountRow = z.infer<typeof countRows>[number];

export async function listCounts(organizationId: string): Promise<CountRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('stock_counts')
    .select('id, branch_id, status, note, created_at, validated_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw unreadable('les inventaires');
  return countRows.parse(data);
}

export type CountDetail = CountRow & {
  lines: { productId: string; name: string; unit: string; expected: number | string; counted: number | string }[];
};

export async function getCount(organizationId: string, id: string): Promise<CountDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('stock_counts')
    .select('id, branch_id, status, note, created_at, validated_at')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('l’inventaire');
  if (!data) return null;
  const count = countRows.parse([data])[0]!;
  const items = await supabase
    .from('stock_count_items')
    .select('product_id, expected_qty, counted_qty')
    .eq('count_id', id)
    .order('counted_at', { ascending: false });
  if (items.error) throw unreadable('les lignes de l’inventaire');
  const parsed = z
    .array(z.object({ product_id: z.uuid(), expected_qty: qty, counted_qty: qty }))
    .parse(items.data);
  const names = await productNames(parsed.map((item) => item.product_id));
  return {
    ...count,
    lines: parsed.map((item) => ({
      productId: item.product_id,
      name: names.get(item.product_id)?.name ?? 'Produit',
      unit: names.get(item.product_id)?.unit ?? '',
      expected: item.expected_qty,
      counted: item.counted_qty,
    })),
  };
}
