import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// Lectures des ventes et des paniers en attente. Le RLS limite les lignes : un
// vendeur ne voit que ses ventes, sauf droit `sales.view_all`.

const amount = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

const saleRows = z.array(
  z.object({
    id: z.uuid(),
    number: z.string(),
    status: z.enum(['completed', 'cancelled']),
    currency,
    total: amount,
    paid_total: amount,
    returned_total: amount,
    balance_due: amount,
    sold_at: z.string(),
    customer_id: z.uuid().nullable(),
    due_date: z.string().nullable(),
    note: z.string().nullable(),
  }),
);
export type SaleRow = z.infer<typeof saleRows>[number];

const SALE_COLUMNS = 'id, number, status, currency, total, paid_total, returned_total, balance_due, sold_at, customer_id, due_date, note';

export const SALES_PER_PAGE = 30;

export async function listSales(
  branchId: string,
  { page, unpaid }: { page: number; unpaid: boolean },
): Promise<{ rows: SaleRow[]; total: number }> {
  const supabase = await createClient();
  let query = supabase
    .from('sales')
    .select(SALE_COLUMNS, { count: 'exact' })
    .eq('branch_id', branchId)
    .order('sold_at', { ascending: false })
    .range((page - 1) * SALES_PER_PAGE, page * SALES_PER_PAGE - 1);
  if (unpaid) query = query.eq('status', 'completed').gt('balance_due', 0);
  const { data, error, count } = await query;
  if (error) throw unreadable('les ventes');
  return { rows: saleRows.parse(data), total: count ?? 0 };
}

const itemRows = z.array(
  z.object({
    line_no: z.number(),
    product_name: z.string(),
    unit_label: z.string(),
    quantity: amount,
    unit_price: amount,
    discount: amount,
    line_total: amount,
  }),
);
const paymentRows = z.array(
  z.object({
    kind: z.enum(['payment', 'change', 'refund']),
    method: z.string(),
    amount,
    currency,
    amount_sale_currency: amount,
    paid_at: z.string(),
  }),
);
const returnRows = z.array(
  z.object({ kind: z.string(), reason: z.string(), total: amount, created_at: z.string() }),
);

export type SaleDetail = SaleRow & {
  branch_id: string;
  subtotal: number | string;
  discount_total: number | string;
  customerName: string | null;
  items: z.infer<typeof itemRows>;
  payments: z.infer<typeof paymentRows>;
  returns: z.infer<typeof returnRows>;
};

export async function getSale(organizationId: string, id: string): Promise<SaleDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sales')
    .select(`${SALE_COLUMNS}, branch_id, subtotal, discount_total`)
    .eq('organization_id', organizationId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw unreadable('la vente');
  if (!data) return null;
  const sale = saleRows
    .element.extend({ branch_id: z.uuid(), subtotal: amount, discount_total: amount })
    .parse(data);

  const [items, payments, returns, customer, invoice] = await Promise.all([
    supabase.from('sale_items').select('line_no, product_name, unit_label, quantity, unit_price, discount, line_total').eq('sale_id', id).order('line_no'),
    supabase.from('payments').select('kind, method, amount, currency, amount_sale_currency, paid_at').eq('sale_id', id).order('paid_at'),
    supabase.from('sale_returns').select('kind, reason, total, created_at').eq('sale_id', id).order('created_at'),
    sale.customer_id ? supabase.from('customers').select('name').eq('id', sale.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    // Sans fiche client, le nom saisi à la caisse n'est que dans la facture.
    sale.customer_id ? Promise.resolve({ data: null }) : supabase.from('invoices').select('snapshot').eq('sale_id', id).maybeSingle(),
  ]);
  if (items.error || payments.error || returns.error) throw unreadable('le détail de la vente');
  return {
    ...sale,
    customerName:
      (customer.data as { name?: string } | null)?.name ??
      (invoice.data as { snapshot?: { customer?: { name?: string } | null } } | null)?.snapshot?.customer?.name ??
      null,
    items: itemRows.parse(items.data),
    payments: paymentRows.parse(payments.data),
    returns: returnRows.parse(returns.data),
  };
}

const draftRows = z.array(
  z.object({
    id: z.uuid(),
    label: z.string().nullable(),
    created_at: z.string(),
    payload: z.object({
      currency,
      customerName: z.string().optional(),
      lines: z.array(
        z.object({
          productId: z.uuid(),
          unitId: z.uuid().optional(),
          name: z.string(),
          unitLabel: z.string(),
          quantity: z.string(),
          unitPrice: z.string(),
        }),
      ),
    }),
  }),
);
export type DraftRow = z.infer<typeof draftRows>[number];

export async function listDrafts(branchId: string): Promise<DraftRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sale_drafts')
    .select('id, label, created_at, payload')
    .eq('branch_id', branchId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw unreadable('les paniers en attente');
  const parsed = draftRows.safeParse(data);
  // Un panier illisible (ancienne version) est ignoré plutôt que de bloquer la caisse.
  return parsed.success ? parsed.data : [];
}
