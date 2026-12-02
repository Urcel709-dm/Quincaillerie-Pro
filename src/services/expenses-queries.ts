import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// Lectures des dépenses. Le RLS limite les lignes aux boutiques de la personne.

const amount = z.union([z.number(), z.string()]);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

const categoryRows = z.array(z.object({ id: z.uuid(), name: z.string(), archived_at: z.string().nullable() }));
export type ExpenseCategory = z.infer<typeof categoryRows>[number];

export async function listExpenseCategories(organizationId: string, { archived = false } = {}): Promise<ExpenseCategory[]> {
  const supabase = await createClient();
  let query = supabase.from('expense_categories').select('id, name, archived_at').eq('organization_id', organizationId).order('name');
  if (!archived) query = query.is('archived_at', null);
  const { data, error } = await query;
  if (error) throw unreadable('les catégories de dépenses');
  return categoryRows.parse(data);
}

const expenseRows = z.array(
  z.object({
    id: z.uuid(),
    category_id: z.uuid(),
    description: z.string(),
    amount,
    currency: z.enum(['CDF', 'USD']),
    method: z.enum(['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other']),
    spent_on: z.string(),
    attachment_path: z.string().nullable(),
    cancelled_at: z.string().nullable(),
    cancel_reason: z.string().nullable(),
  }),
);
export type ExpenseRow = z.infer<typeof expenseRows>[number] & { attachmentUrl: string | null };

export const EXPENSES_LIMIT = 500;

/** Dépenses d'une boutique entre deux dates (incluses), les plus récentes d'abord. */
export async function listExpenses(
  branchId: string,
  { from, to, categoryId }: { from: string; to: string; categoryId?: string },
): Promise<{ rows: ExpenseRow[]; truncated: boolean }> {
  const supabase = await createClient();
  let query = supabase
    .from('expenses')
    .select('id, category_id, description, amount, currency, method, spent_on, attachment_path, cancelled_at, cancel_reason')
    .eq('branch_id', branchId)
    .gte('spent_on', from)
    .lte('spent_on', to)
    .order('spent_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(EXPENSES_LIMIT + 1);
  if (categoryId) query = query.eq('category_id', categoryId);
  const { data, error } = await query;
  if (error) throw unreadable('les dépenses');
  const parsed = expenseRows.parse(data);
  const truncated = parsed.length > EXPENSES_LIMIT;
  const rows = parsed.slice(0, EXPENSES_LIMIT);

  // Adresses signées temporaires : le dossier de justificatifs est privé.
  const paths = rows.flatMap((row) => (row.attachment_path ? [row.attachment_path] : []));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const signed = await supabase.storage.from('expense-attachments').createSignedUrls(paths, 3600);
    for (const entry of signed.data ?? []) if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
  }
  return {
    rows: rows.map((row) => ({ ...row, attachmentUrl: row.attachment_path ? (urls.get(row.attachment_path) ?? null) : null })),
    truncated,
  };
}
