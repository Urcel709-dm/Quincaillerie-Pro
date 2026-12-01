// Un exemplaire de chaque état de sortie, avec des données fictives. Sert à
// juger la présentation tant que les écrans n'ont pas de vraies données.

import { SAMPLE_RECEIPT } from '@/lib/printer/sample';
import type { PdfSpec } from './document';
import * as out from './outputs';
import { periodRange, type PeriodKind } from './period';

export type ExampleId =
  | 'day' | 'week' | 'month' | 'year' | 'top' | 'least' | 'stock' | 'low' | 'movements'
  | 'purchases' | 'debts' | 'receivables' | 'expenses' | 'cash' | 'invoice';

export const REPORT_EXAMPLES: { id: ExampleId; label: string }[] = [
  { id: 'day', label: 'Rapport journalier' },
  { id: 'week', label: 'Rapport hebdomadaire' },
  { id: 'month', label: 'Rapport mensuel' },
  { id: 'year', label: 'Rapport annuel' },
  { id: 'top', label: 'Produits les plus vendus' },
  { id: 'least', label: 'Produits les moins vendus' },
  { id: 'stock', label: 'État du stock' },
  { id: 'low', label: 'Produits en stock faible' },
  { id: 'movements', label: 'Mouvements de stock' },
  { id: 'purchases', label: 'Achats' },
  { id: 'debts', label: 'Dettes fournisseurs' },
  { id: 'receivables', label: 'Créances clients' },
  { id: 'expenses', label: 'Dépenses' },
  { id: 'cash', label: 'Clôture de caisse' },
];

const DATE = '2026-12-15';

export function exampleDocument(id: ExampleId, generatedAt: Date): PdfSpec {
  const context: out.Context = {
    company: { name: 'QUINCAILLERIE EXEMPLE', address: 'Av. Exemple 12, Kinshasa', phone: '+243 000 000 000' },
    branch: 'Boutique Centre',
    generatedAt,
    banner: 'EXEMPLE - DONNÉES FICTIVES',
  };
  const month = periodRange('month', DATE);
  const products: out.ProductSalesRow[] = [
    { product_name: 'Ciment 50 kg', quantity: 124, amount_cdf: 3720000, amount_usd: 0 },
    { product_name: 'Tôle ondulée 3 m', quantity: 60, amount_cdf: 900000, amount_usd: 210 },
    { product_name: 'Clous 70 mm', quantity: 42.5, amount_cdf: 212500, amount_usd: 0 },
  ];
  const stock: out.StockRow[] = [
    { name: 'Ciment 50 kg', unit: 'pièce', quantity: 38, min_stock: 20 },
    { name: 'Clous 70 mm', unit: 'kg', quantity: 3, min_stock: 10 },
    { name: 'Tôle ondulée 3 m', unit: 'pièce', quantity: 0, min_stock: 30 },
  ];

  switch (id) {
    case 'day':
    case 'week':
    case 'month':
    case 'year': {
      const kind: PeriodKind = id;
      return out.summaryDocument([
        { currency: 'CDF', sales_count: 18, sales_total: 1300000, returns_total: 55000, net_sales: 1245000,
          collected: 980000, credit_granted: 265000, receivables: 640000, expenses: 85000, cost_of_sales: 977000,
          gross_profit: 268000, net_profit: 183000, lines_without_cost: 0 },
        { currency: 'USD', sales_count: 4, sales_total: 310, returns_total: 0, net_sales: 310, collected: 280,
          credit_granted: 30, receivables: 120, expenses: 15, cost_of_sales: 246, gross_profit: 64, net_profit: 49,
          lines_without_cost: 0 },
      ], kind, periodRange(kind, DATE), context);
    }
    case 'top':
      return out.productSalesDocument(products, false, month, context);
    case 'least':
      return out.productSalesDocument([...products].reverse(), true, month, context);
    case 'stock':
      return out.stockDocument(stock, false, context);
    case 'low':
      return out.stockDocument(stock, true, context);
    case 'movements':
      return out.movementsDocument([
        { created_at: '2026-12-15T08:10:00+01:00', product_name: 'Ciment 50 kg', type: 'purchase_receipt', quantity: 20, quantity_after: 40, reason: null, author: 'Gérant' },
        { created_at: '2026-12-15T09:30:00+01:00', product_name: 'Ciment 50 kg', type: 'sale', quantity: -2, quantity_after: 38, reason: null, author: 'Esther' },
      ], month, context);
    case 'purchases':
      return out.purchasesDocument([
        { number: 'KIN1-PU-2026-000007', supplier_name: 'Cimenterie Exemple', ordered_at: '2026-12-03', status: 'received', currency: 'CDF', total: 520000, paid_total: 300000 },
        { number: 'KIN1-PU-2026-000008', supplier_name: 'Import Exemple', ordered_at: '2026-12-09', status: 'ordered', currency: 'USD', total: 450, paid_total: 0 },
      ], month, context);
    case 'debts':
      return out.debtsDocument([
        { number: 'KIN1-PU-2026-000007', supplier_name: 'Cimenterie Exemple', currency: 'CDF', total: 520000, received_value: 520000, paid_total: 300000, debt: 220000, advance: 0, due_date: '2026-12-30' },
      ], context);
    case 'receivables':
      return out.receivablesDocument([
        { number: 'KIN1-2026-000418', customer_name: 'Chantier Exemple', phone: '+243 000 000 001', currency: 'CDF', initial_amount: 340000, paid_total: 100000, returned_total: 0, balance_due: 240000, sold_at: '2026-12-02T10:00:00+01:00', due_date: '2026-12-20' },
        { number: 'KIN1-2026-000425', customer_name: 'Atelier Exemple', phone: null, currency: 'USD', initial_amount: 150, paid_total: 30, returned_total: 0, balance_due: 120, sold_at: '2026-12-08T15:00:00+01:00', due_date: null },
      ], context);
    case 'expenses':
      return out.expensesDocument([
        { spent_on: '2026-12-04', category: 'Transport', description: 'Camion de sable', method: 'cash', currency: 'USD', amount: 15, cancelled_at: null },
        { spent_on: '2026-12-05', category: 'Divers', description: 'Nettoyage', method: 'cash', currency: 'CDF', amount: 15000, cancelled_at: null },
      ], month, context);
    case 'cash':
      return out.cashSessionDocument(
        { register_label: 'Principale', currency: 'CDF', status: 'closed', opening_amount: 100000, expected_amount: 768500, counted_amount: 767500, difference: -1000, difference_note: 'Billet manquant', opened_at: '2026-12-15T07:55:00+01:00', closed_at: '2026-12-15T18:05:00+01:00', opened_by_name: 'Esther' },
        [
          { created_at: '2026-12-15T09:30:00+01:00', kind: 'sale_payment', description: null, amount: 742000 },
          { created_at: '2026-12-15T09:31:00+01:00', kind: 'change', description: null, amount: -58500 },
          { created_at: '2026-12-15T12:00:00+01:00', kind: 'expense', description: 'Transport', amount: -15000 },
        ], context);
    case 'invoice':
      return out.invoiceDocument(SAMPLE_RECEIPT, context);
  }
}
