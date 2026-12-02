import 'server-only';
import { z } from 'zod';
import { fromDatabase } from '@/lib/money';
import { periodRange } from '@/lib/pdf/period';
import { createClient } from '@/lib/supabase/server';
import { summaryFor, todayInKinshasa } from '@/services/reports';

// Tableau de bord : des chiffres tirés de la base (fonction de rapport et vues
// soumises au RLS), jamais recalculés ici. Les francs et les dollars restent séparés.

const amount = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

export type Money = Record<'CDF' | 'USD', bigint>;
const zero = (): Money => ({ CDF: 0n, USD: 0n });

export type PeriodFigures = {
  salesCount: number;
  net: Money;
  collected: Money;
  expenses: Money;
  credit: Money;
};

async function figures(organizationId: string, from: string, to: string): Promise<PeriodFigures | null> {
  try {
    const rows = await summaryFor(organizationId, from, to, null);
    const result: PeriodFigures = { salesCount: 0, net: zero(), collected: zero(), expenses: zero(), credit: zero() };
    for (const row of rows) {
      result.salesCount += Number(row.sales_count);
      result.net[row.currency] = fromDatabase(row.net_sales);
      result.collected[row.currency] = fromDatabase(row.collected);
      result.expenses[row.currency] = fromDatabase(row.expenses);
      result.credit[row.currency] = fromDatabase(row.credit_granted);
    }
    return result;
  } catch {
    // Sans le droit « rapports », le tableau de bord montre le reste.
    return null;
  }
}

export type Dashboard = {
  today: PeriodFigures | null;
  month: PeriodFigures | null;
  receivables: { count: number; overdue: number; total: Money };
  debts: { count: number; total: Money };
  stockValue: Money | null;
  lowStock: { count: number; items: { name: string; unit: string; quantity: number | string; min_stock: number | string; branch: string }[] };
};

export async function loadDashboard(organizationId: string, branches: { id: string; code: string }[]): Promise<Dashboard> {
  const today = todayInKinshasa();
  const month = periodRange('month', today);
  const supabase = await createClient();
  const ids = branches.map((branch) => branch.id);
  const codes = new Map(branches.map((branch) => [branch.id, branch.code]));

  const [todayFigures, monthFigures, receivables, debts, low, value] = await Promise.all([
    figures(organizationId, today, today),
    figures(organizationId, month.from, month.to),
    supabase.from('v_receivables').select('currency, balance_due, overdue').in('branch_id', ids).limit(2000),
    supabase.from('v_supplier_debts').select('currency, debt').in('branch_id', ids).gt('debt', 0).limit(2000),
    supabase.from('v_low_stock').select('branch_id, name, unit, quantity, min_stock', { count: 'exact' }).in('branch_id', ids).order('quantity').limit(8),
    supabase.from('v_stock_value').select('currency, value').in('branch_id', ids),
  ]);
  if (receivables.error) throw unreadable('les créances');
  if (debts.error) throw unreadable('les dettes');
  if (low.error) throw unreadable('les stocks faibles');

  const owed = z.array(z.object({ currency, balance_due: amount, overdue: z.boolean().nullable() })).parse(receivables.data);
  const receivableTotal = zero();
  for (const row of owed) receivableTotal[row.currency] += fromDatabase(row.balance_due);

  const due = z.array(z.object({ currency, debt: amount })).parse(debts.data);
  const debtTotal = zero();
  for (const row of due) debtTotal[row.currency] += fromDatabase(row.debt);

  const stock = z.array(z.object({ currency, value: amount })).safeParse(value.data);
  const stockTotal = zero();
  if (stock.success) for (const row of stock.data) stockTotal[row.currency] += fromDatabase(row.value);

  const items = z
    .array(z.object({ branch_id: z.uuid(), name: z.string(), unit: z.string(), quantity: amount, min_stock: amount }))
    .parse(low.data)
    .map((row) => ({ name: row.name, unit: row.unit, quantity: row.quantity, min_stock: row.min_stock, branch: codes.get(row.branch_id) ?? '' }));

  return {
    today: todayFigures,
    month: monthFigures,
    receivables: { count: owed.length, overdue: owed.filter((row) => row.overdue).length, total: receivableTotal },
    debts: { count: due.length, total: debtTotal },
    // La valeur du stock dépend du droit « voir les coûts » : vide = non autorisé.
    stockValue: !value.error && stock.success && stock.data.length > 0 ? stockTotal : null,
    lowStock: { count: low.count ?? items.length, items },
  };
}
