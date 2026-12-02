import 'server-only';
import { z } from 'zod';
import type { PdfSpec } from '@/lib/pdf/document';
import * as out from '@/lib/pdf/outputs';
import { periodRange, type Period } from '@/lib/pdf/period';
import type { ReportParams } from '@/lib/reports';
import { createClient } from '@/lib/supabase/server';
import { companyHeader } from '@/services/company-queries';

// Données des rapports. Les chiffres viennent de la base : fonctions
// `report_summary` / `report_product_sales` et vues `v_*`, toutes soumises au RLS
// de la personne connectée. Ce fichier ne calcule aucun montant.

const TIME_ZONE = 'Africa/Kinshasa';
const OFFSET = '+01:00'; // Kinshasa : pas d'heure d'été
const amount = z.union([z.number(), z.string()]);
const currency = z.enum(['CDF', 'USD']);
const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

/** Aujourd'hui à Kinshasa, « AAAA-MM-JJ ». */
export const todayInKinshasa = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE }).format(new Date());

type Scope = { organizationId: string; organizationName: string; branches: { id: string; name: string }[]; branchId: string | null };

// -------------------------------------------------------------- Rapport de ventes
const summaryRows = z.array(
  z.object({
    currency,
    sales_count: amount,
    sales_total: amount,
    returns_total: amount,
    net_sales: amount,
    collected: amount,
    credit_granted: amount,
    receivables: amount,
    expenses: amount,
    cost_of_sales: amount.nullable(),
    gross_profit: amount.nullable(),
    net_profit: amount.nullable(),
    lines_without_cost: amount.nullable(),
  }),
);

export async function summaryFor(organizationId: string, from: string, to: string, branchId: string | null) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_summary', { p_org: organizationId, p_from: from, p_to: to, p_branch: branchId });
  if (error) throw unreadable('le rapport');
  return summaryRows.parse(data);
}

const productRows = z.array(z.object({ product_name: z.string(), quantity: amount, amount_cdf: amount, amount_usd: amount }));

async function productSales(scope: Scope, period: Period, least: boolean) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('report_product_sales', {
    p_org: scope.organizationId,
    p_from: period.from,
    p_to: period.to,
    p_branch: scope.branchId,
    p_least: least,
    p_limit: 20,
  });
  if (error) throw unreadable('le classement des produits');
  return productRows.parse(data);
}

// ------------------------------------------------------------------------ Aides
const ids = (scope: Scope) => (scope.branchId ? [scope.branchId] : scope.branches.map((branch) => branch.id));

/** Lecture par paquets : une longue liste d'identifiants ne tient pas dans une adresse. */
async function namesOf(table: 'products' | 'suppliers' | 'expense_categories', wanted: string[], columns: string) {
  const supabase = await createClient();
  const unique = [...new Set(wanted)];
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await supabase.from(table).select(`id, ${columns}`).in('id', unique.slice(i, i + 100));
    if (error) throw unreadable('les libellés');
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
  }
  return new Map(rows.map((row) => [String(row.id), row]));
}

const bounds = (period: Period) => ({ start: `${period.from}T00:00:00${OFFSET}`, end: `${period.to}T23:59:59.999${OFFSET}` });

// ------------------------------------------------------------------------ Stock
const stockRows = z.array(z.object({ product_id: z.uuid(), quantity: amount, min_stock: amount }));

async function stockRowsFor(branchId: string): Promise<out.StockRow[]> {
  const supabase = await createClient();
  const rows: z.infer<typeof stockRows> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('branch_products')
      .select('product_id, quantity, min_stock')
      .eq('branch_id', branchId)
      .order('product_id')
      .range(from, from + 999);
    if (error) throw unreadable('le stock');
    const page = stockRows.parse(data);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const products = await namesOf('products', rows.map((row) => row.product_id), 'name, unit, archived_at');
  return rows
    .flatMap((row) => {
      const product = products.get(row.product_id);
      if (!product || product.archived_at) return [];
      return [{ name: String(product.name), unit: String(product.unit), quantity: row.quantity, min_stock: row.min_stock }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

const movementRows = z.array(
  z.object({ product_id: z.uuid(), type: z.string(), quantity: amount, quantity_after: amount, reason: z.string().nullable(), created_at: z.string() }),
);

async function movementsFor(branchId: string, period: Period): Promise<out.MovementRow[]> {
  const supabase = await createClient();
  const { start, end } = bounds(period);
  const { data, error } = await supabase
    .from('inventory_movements')
    .select('product_id, type, quantity, quantity_after, reason, created_at')
    .eq('branch_id', branchId)
    .gte('created_at', start)
    .lte('created_at', end)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw unreadable('les mouvements');
  const rows = movementRows.parse(data);
  const products = await namesOf('products', rows.map((row) => row.product_id), 'name');
  return rows.map((row) => ({
    created_at: row.created_at,
    product_name: String(products.get(row.product_id)?.name ?? 'Produit'),
    type: row.type,
    quantity: row.quantity,
    quantity_after: row.quantity_after,
    reason: row.reason,
    author: '',
  }));
}

// ------------------------------------------------------------------ Tiers, achats
async function receivablesFor(scope: Scope): Promise<out.ReceivableRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('v_receivables')
    .select('number, customer_name, phone, currency, initial_amount, paid_total, returned_total, balance_due, sold_at, due_date')
    .in('branch_id', ids(scope))
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(1000);
  if (error) throw unreadable('les créances');
  return z
    .array(z.object({
      number: z.string(), customer_name: z.string(), phone: z.string().nullable(), currency,
      initial_amount: amount, paid_total: amount, returned_total: amount, balance_due: amount,
      sold_at: z.string(), due_date: z.string().nullable(),
    }))
    .parse(data);
}

async function debtsFor(scope: Scope): Promise<out.DebtRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('v_supplier_debts')
    .select('number, supplier_name, currency, total, received_value, paid_total, debt, advance, due_date')
    .in('branch_id', ids(scope))
    .order('due_date', { ascending: true, nullsFirst: false })
    .limit(1000);
  if (error) throw unreadable('les dettes');
  return z
    .array(z.object({
      number: z.string(), supplier_name: z.string(), currency, total: amount, received_value: amount,
      paid_total: amount, debt: amount, advance: amount, due_date: z.string().nullable(),
    }))
    .parse(data);
}

async function purchasesFor(scope: Scope, period: Period): Promise<out.PurchaseRow[]> {
  const supabase = await createClient();
  const { start, end } = bounds(period);
  const { data, error } = await supabase
    .from('purchases')
    .select('number, supplier_id, ordered_at, status, currency, total, paid_total')
    .in('branch_id', ids(scope))
    .gte('ordered_at', start)
    .lte('ordered_at', end)
    .order('ordered_at', { ascending: false })
    .limit(1000);
  if (error) throw unreadable('les achats');
  const rows = z
    .array(z.object({ number: z.string(), supplier_id: z.uuid(), ordered_at: z.string(), status: z.string(), currency, total: amount, paid_total: amount }))
    .parse(data);
  const suppliers = await namesOf('suppliers', rows.map((row) => row.supplier_id), 'name');
  return rows.map((row) => ({ ...row, supplier_name: String(suppliers.get(row.supplier_id)?.name ?? 'Fournisseur') }));
}

async function expensesFor(scope: Scope, period: Period): Promise<out.ExpenseRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expenses')
    .select('spent_on, category_id, description, method, currency, amount, cancelled_at')
    .in('branch_id', ids(scope))
    .gte('spent_on', period.from)
    .lte('spent_on', period.to)
    .order('spent_on', { ascending: false })
    .limit(1000);
  if (error) throw unreadable('les dépenses');
  const rows = z
    .array(z.object({ spent_on: z.string(), category_id: z.uuid(), description: z.string(), method: z.string(), currency, amount, cancelled_at: z.string().nullable() }))
    .parse(data);
  const categories = await namesOf('expense_categories', rows.map((row) => row.category_id), 'name');
  return rows.map((row) => ({ ...row, category: String(categories.get(row.category_id)?.name ?? 'Catégorie') }));
}

// ------------------------------------------------------------------------ Assemblage
/** Le rapport demandé, sous forme d'état prêt pour l'écran, le PDF et le CSV. */
export async function buildReport(params: ReportParams, scope: Omit<Scope, 'branchId'>, generatedAt: Date): Promise<PdfSpec> {
  const full: Scope = { ...scope, branchId: params.branchId };
  const branchName = params.branchId ? (scope.branches.find((branch) => branch.id === params.branchId)?.name ?? null) : 'Toutes les boutiques';
  const company = await companyHeader(scope.organizationId, scope.organizationName);
  const context: out.Context = { company, branch: branchName, generatedAt, timeZone: TIME_ZONE };
  const period = periodRange(params.kind, params.date);

  switch (params.type) {
    case 'summary':
      return out.summaryDocument(await summaryFor(scope.organizationId, period.from, period.to, params.branchId), params.kind, period, context);
    case 'top':
      return out.productSalesDocument(await productSales(full, period, false), false, period, context);
    case 'least':
      return out.productSalesDocument(await productSales(full, period, true), true, period, context);
    case 'stock':
      return out.stockDocument(await stockRowsFor(requireBranch(params)), false, context);
    case 'low':
      return out.stockDocument(await stockRowsFor(requireBranch(params)), true, context);
    case 'movements':
      return out.movementsDocument(await movementsFor(requireBranch(params), period), period, context);
    case 'purchases':
      return out.purchasesDocument(await purchasesFor(full, period), period, context);
    case 'debts':
      return out.debtsDocument(await debtsFor(full), context);
    case 'receivables':
      return out.receivablesDocument(await receivablesFor(full), context);
    case 'expenses':
      return out.expensesDocument(await expensesFor(full, period), period, context);
  }
}

function requireBranch(params: ReportParams): string {
  if (!params.branchId) throw new Error('Choisissez une boutique pour ce rapport.');
  return params.branchId;
}
