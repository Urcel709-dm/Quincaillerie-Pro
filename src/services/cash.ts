import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// Lectures de la caisse et des taux de change. Le RLS limite les lignes aux
// boutiques que la personne peut voir.

const amount = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

const sessionRows = z.array(
  z.object({
    id: z.uuid(),
    branch_id: z.uuid(),
    currency,
    register_label: z.string(),
    status: z.enum(['open', 'closed']),
    opening_amount: amount,
    opened_by: z.uuid(),
    opened_at: z.string(),
    expected_amount: amount.nullable(),
    counted_amount: amount.nullable(),
    difference: amount.nullable(),
    difference_note: z.string().nullable(),
    closed_at: z.string().nullable(),
  }),
);
export type CashSession = z.infer<typeof sessionRows>[number];

const COLUMNS =
  'id, branch_id, currency, register_label, status, opening_amount, opened_by, opened_at, expected_amount, counted_amount, difference, difference_note, closed_at';

export async function listOpenSessions(branchId: string): Promise<CashSession[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cash_sessions')
    .select(COLUMNS)
    .eq('branch_id', branchId)
    .eq('status', 'open')
    .order('opened_at');
  if (error) throw unreadable('les caisses');
  return sessionRows.parse(data);
}

export async function listClosedSessions(branchId: string, limit = 15): Promise<CashSession[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cash_sessions')
    .select(COLUMNS)
    .eq('branch_id', branchId)
    .eq('status', 'closed')
    .order('closed_at', { ascending: false })
    .limit(limit);
  if (error) throw unreadable('les caisses clôturées');
  return sessionRows.parse(data);
}

const transactionRows = z.array(
  z.object({
    session_id: z.uuid(),
    kind: z.string(),
    amount,
    description: z.string().nullable(),
    created_at: z.string(),
  }),
);
export type CashTransaction = z.infer<typeof transactionRows>[number];

/** Écritures des caisses données, de la plus récente à la plus ancienne. */
export async function listCashTransactions(sessionIds: string[]): Promise<CashTransaction[]> {
  if (sessionIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('cash_transactions')
    .select('session_id, kind, amount, description, created_at')
    .in('session_id', sessionIds)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw unreadable('les écritures de caisse');
  return transactionRows.parse(data);
}

const rateRows = z.array(
  z.object({ id: z.uuid(), cdf_per_usd: amount, effective_at: z.string(), note: z.string().nullable() }),
);
export type RateRow = z.infer<typeof rateRows>[number];

export async function listRates(organizationId: string, limit = 10): Promise<RateRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('exchange_rates')
    .select('id, cdf_per_usd, effective_at, note')
    .eq('organization_id', organizationId)
    .order('effective_at', { ascending: false })
    .limit(limit);
  if (error) throw unreadable('les taux de change');
  return rateRows.parse(data);
}

/** Taux en vigueur (nombre de CDF pour 1 USD), ou null s'il n'y en a pas encore. */
export async function currentRate(organizationId: string): Promise<string | null> {
  const [latest] = await listRates(organizationId, 1);
  return latest ? String(latest.cdf_per_usd) : null;
}
