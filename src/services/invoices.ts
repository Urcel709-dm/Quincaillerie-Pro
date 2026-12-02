import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { receiptSchema, type Receipt } from '@/lib/printer/receipt';

// Lecture des factures émises. Le contenu est la copie figée écrite par la base
// au moment de la vente (`invoices.snapshot`) : jamais recalculée par l'application.

const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

const listRows = z.array(
  z.object({
    id: z.uuid(),
    sale_id: z.uuid(),
    number: z.string(),
    status: z.enum(['issued', 'cancelled']),
    issued_at: z.string(),
    snapshot: z.object({
      currency: z.enum(['CDF', 'USD']),
      total: z.number(),
      balance: z.number(),
      customer: z.object({ name: z.string() }).nullish(),
    }),
  }),
);
export type InvoiceRow = z.infer<typeof listRows>[number];

export const INVOICES_PER_PAGE = 30;

export async function listInvoices(branchId: string, page: number): Promise<{ rows: InvoiceRow[]; total: number }> {
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from('invoices')
    .select('id, sale_id, number, status, issued_at, snapshot', { count: 'exact' })
    .eq('branch_id', branchId)
    .order('issued_at', { ascending: false })
    .range((page - 1) * INVOICES_PER_PAGE, page * INVOICES_PER_PAGE - 1);
  if (error) throw unreadable('les factures');
  return { rows: listRows.parse(data), total: count ?? 0 };
}

export type InvoiceDocument = {
  id: string;
  saleId: string;
  number: string;
  cancelled: boolean;
  branchId: string;
  receipt: Receipt;
};

const invoiceRow = z.object({
  id: z.uuid(),
  sale_id: z.uuid(),
  number: z.string(),
  status: z.enum(['issued', 'cancelled']),
  branch_id: z.uuid(),
  snapshot: receiptSchema,
});

/** Facture d'une vente, ou null si elle n'existe pas ou n'est pas visible. */
export async function getInvoiceBySale(organizationId: string, saleId: string): Promise<InvoiceDocument | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('invoices')
    .select('id, sale_id, number, status, branch_id, snapshot')
    .eq('organization_id', organizationId)
    .eq('sale_id', saleId)
    .maybeSingle();
  if (error) throw unreadable('la facture');
  if (!data) return null;
  const row = invoiceRow.safeParse(data);
  if (!row.success) throw unreadable('la facture');
  return {
    id: row.data.id,
    saleId: row.data.sale_id,
    number: row.data.number,
    cancelled: row.data.status === 'cancelled',
    branchId: row.data.branch_id,
    receipt: row.data.snapshot,
  };
}
