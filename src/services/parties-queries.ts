import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// Lectures des clients, fournisseurs, crédits et achats. Le RLS limite les lignes
// à l'entreprise et aux boutiques de la personne connectée.

const amount = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

/** Terme de recherche sans les caractères qui casseraient le filtre PostgREST. */
const safeTerm = (q: string) => q.replace(/[,()%*\\_]/g, ' ').trim().slice(0, 80);

const partyRow = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  note: z.string().nullable(),
  archived_at: z.string().nullable(),
});
export type CustomerRow = z.infer<typeof partyRow>;

const supplierRow = partyRow.extend({ contact_name: z.string().nullable() });
export type SupplierRow = z.infer<typeof supplierRow>;

export const PARTIES_PER_PAGE = 50;

export async function listCustomers(organizationId: string, { q, archived }: { q: string; archived: boolean }): Promise<CustomerRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from('customers')
    .select('id, name, phone, email, address, note, archived_at')
    .eq('organization_id', organizationId)
    .order('name')
    .limit(PARTIES_PER_PAGE);
  query = archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
  const term = safeTerm(q);
  if (term) query = query.or(['name', 'phone', 'email'].map((column) => `${column}.ilike.%${term}%`).join(','));
  const { data, error } = await query;
  if (error) throw unreadable('les clients');
  return z.array(partyRow).parse(data);
}

export async function getCustomer(organizationId: string, id: string): Promise<CustomerRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('customers')
    .select('id, name, phone, email, address, note, archived_at')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('le client');
  return data ? partyRow.parse(data) : null;
}

const creditRows = z.array(
  z.object({
    id: z.uuid(),
    number: z.string(),
    currency,
    total: amount,
    paid_total: amount,
    balance_due: amount,
    sold_at: z.string(),
    due_date: z.string().nullable(),
    customer_id: z.uuid().nullable(),
    status: z.enum(['completed', 'cancelled']),
  }),
);
export type CreditSale = z.infer<typeof creditRows>[number];

const CREDIT_COLUMNS = 'id, number, currency, total, paid_total, balance_due, sold_at, due_date, customer_id, status';

/** Dernières ventes d'un client (les plus récentes d'abord). */
export async function customerSales(customerId: string): Promise<CreditSale[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sales')
    .select(CREDIT_COLUMNS)
    .eq('customer_id', customerId)
    .order('sold_at', { ascending: false })
    .limit(50);
  if (error) throw unreadable('les ventes du client');
  return creditRows.parse(data);
}

export type Credit = CreditSale & { customerName: string };

/** Ventes à solder, échéances les plus proches d'abord (sans échéance en dernier). */
export async function listCredits(organizationId: string): Promise<Credit[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sales')
    .select(CREDIT_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('status', 'completed')
    .gt('balance_due', 0)
    .order('due_date', { ascending: true, nullsFirst: false })
    .order('sold_at', { ascending: true })
    .limit(300);
  if (error) throw unreadable('les crédits');
  const sales = creditRows.parse(data);
  const ids = [...new Set(sales.flatMap((sale) => (sale.customer_id ? [sale.customer_id] : [])))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const customers = await supabase.from('customers').select('id, name').in('id', ids);
    if (customers.error) throw unreadable('les clients');
    for (const row of z.array(z.object({ id: z.uuid(), name: z.string() })).parse(customers.data)) names.set(row.id, row.name);
  }
  return sales.map((sale) => ({ ...sale, customerName: (sale.customer_id && names.get(sale.customer_id)) || 'Client non renseigné' }));
}

// ---------------------------------------------------------------- Fournisseurs

export async function listSuppliers(organizationId: string, { q, archived }: { q: string; archived: boolean }): Promise<SupplierRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from('suppliers')
    .select('id, name, contact_name, phone, email, address, note, archived_at')
    .eq('organization_id', organizationId)
    .order('name')
    .limit(PARTIES_PER_PAGE);
  query = archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
  const term = safeTerm(q);
  if (term) query = query.or(['name', 'contact_name', 'phone'].map((column) => `${column}.ilike.%${term}%`).join(','));
  const { data, error } = await query;
  if (error) throw unreadable('les fournisseurs');
  return z.array(supplierRow).parse(data);
}

export async function getSupplier(organizationId: string, id: string): Promise<SupplierRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('suppliers')
    .select('id, name, contact_name, phone, email, address, note, archived_at')
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('le fournisseur');
  return data ? supplierRow.parse(data) : null;
}

const purchaseRows = z.array(
  z.object({
    id: z.uuid(),
    number: z.string(),
    supplier_id: z.uuid(),
    branch_id: z.uuid(),
    status: z.enum(['draft', 'ordered', 'partially_received', 'received', 'cancelled']),
    currency,
    total: amount,
    paid_total: amount,
    ordered_at: z.string(),
    due_date: z.string().nullable(),
  }),
);
export type PurchaseRow = z.infer<typeof purchaseRows>[number];

const PURCHASE_COLUMNS = 'id, number, supplier_id, branch_id, status, currency, total, paid_total, ordered_at, due_date';

export const PURCHASES_PER_PAGE = 30;

export async function listPurchases(
  branchId: string,
  { page, supplierId }: { page: number; supplierId?: string },
): Promise<{ rows: (PurchaseRow & { supplierName: string })[]; total: number }> {
  const supabase = await createClient();
  let query = supabase
    .from('purchases')
    .select(PURCHASE_COLUMNS, { count: 'exact' })
    .eq('branch_id', branchId)
    .order('ordered_at', { ascending: false })
    .range((page - 1) * PURCHASES_PER_PAGE, page * PURCHASES_PER_PAGE - 1);
  if (supplierId) query = query.eq('supplier_id', supplierId);
  const { data, error, count } = await query;
  if (error) throw unreadable('les achats');
  const rows = purchaseRows.parse(data);
  const names = await supplierNames(rows.map((row) => row.supplier_id));
  return { rows: rows.map((row) => ({ ...row, supplierName: names.get(row.supplier_id) ?? 'Fournisseur' })), total: count ?? 0 };
}

async function supplierNames(ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return names;
  const supabase = await createClient();
  const { data, error } = await supabase.from('suppliers').select('id, name').in('id', unique);
  if (error) throw unreadable('les fournisseurs');
  for (const row of z.array(z.object({ id: z.uuid(), name: z.string() })).parse(data)) names.set(row.id, row.name);
  return names;
}

/** Achats d'un fournisseur, toutes boutiques visibles confondues. */
export async function supplierPurchases(supplierId: string): Promise<PurchaseRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('purchases')
    .select(PURCHASE_COLUMNS)
    .eq('supplier_id', supplierId)
    .order('ordered_at', { ascending: false })
    .limit(100);
  if (error) throw unreadable('les achats du fournisseur');
  return purchaseRows.parse(data);
}

const itemRows = z.array(
  z.object({
    id: z.uuid(),
    product_id: z.uuid(),
    product_name: z.string(),
    quantity: amount,
    received_qty: amount,
    unit_cost: amount,
    line_total: amount,
  }),
);
const paymentRows = z.array(
  z.object({ method: z.string(), amount, currency, amount_purchase_currency: amount, external_reference: z.string().nullable(), paid_at: z.string() }),
);

export type PurchaseDetail = PurchaseRow & {
  supplierName: string;
  supplier_reference: string | null;
  note: string | null;
  received_value: number | string;
  items: z.infer<typeof itemRows>;
  payments: z.infer<typeof paymentRows>;
};

export async function getPurchase(organizationId: string, id: string): Promise<PurchaseDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('purchases')
    .select(`${PURCHASE_COLUMNS}, supplier_reference, note, received_value`)
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('l’achat');
  if (!data) return null;
  const purchase = purchaseRows.element
    .extend({ supplier_reference: z.string().nullable(), note: z.string().nullable(), received_value: amount })
    .parse(data);
  const [items, payments, names] = await Promise.all([
    supabase.from('purchase_items').select('id, product_id, product_name, quantity, received_qty, unit_cost, line_total').eq('purchase_id', id).order('product_name'),
    supabase.from('supplier_payments').select('method, amount, currency, amount_purchase_currency, external_reference, paid_at').eq('purchase_id', id).order('paid_at'),
    supplierNames([purchase.supplier_id]),
  ]);
  if (items.error || payments.error) throw unreadable('le détail de l’achat');
  return {
    ...purchase,
    supplierName: names.get(purchase.supplier_id) ?? 'Fournisseur',
    items: itemRows.parse(items.data),
    payments: paymentRows.parse(payments.data),
  };
}
