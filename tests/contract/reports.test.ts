// Chaque état de sortie doit se fabriquer avec les lignes réellement renvoyées
// par la base : mêmes noms de colonnes, mêmes types.
import { beforeAll, describe, expect, it } from 'vitest';
import { renderPdf, type PdfSpec } from '@/lib/pdf/document';
import * as out from '@/lib/pdf/outputs';
import { periodRange } from '@/lib/pdf/period';
import { receiptSchema } from '@/lib/printer/receipt';
import { cashSale, createDatabase, seedShop, type Harness, type Shop } from '../db/harness.mjs';

let h: Harness;
let shop: Shop;
let session: string;
let saleId: string;
const today = new Date().toISOString().slice(0, 10);
const month = periodRange('month', today);
const context: out.Context = { company: { name: 'Quincaillerie' }, generatedAt: new Date() };

/** Texte du document ; échoue si une valeur n'a pas été trouvée dans la ligne. */
const text = (spec: PdfSpec) => {
  const result = renderPdf(spec, { compress: false }).output().replace(/\u00a0/g, ' ');
  for (const broken of ['undefined', 'NaN', 'Invalid', '[object']) expect(result).not.toContain(`(${broken}`);
  return result;
};
const asCashier = <T>(sql: string, params: unknown[] = []) => h.as<T>(shop.owner, sql, params);

beforeAll(async () => {
  h = await createDatabase();
  shop = await seedShop(h, 'r');
  session = (await h.rpc(shop.cashier, 'open_cash_session', shop.B, 'CDF', 100000)) as string;
  await h.rpc(shop.cashier, 'create_sale', cashSale(shop, 2));
  const credit = cashSale(shop, 1, { customer_id: shop.customer, payments: [{ amount: 10000, currency: 'CDF' }] });
  saleId = credit.sale_id;
  await h.rpc(shop.cashier, 'create_sale', credit);
  const [supplier] = await asCashier<{ id: string }>(
    `insert into suppliers (organization_id, name) values ($1, 'Cimenterie') returning id`, [shop.O]);
  const purchase = crypto.randomUUID();
  await h.rpc(shop.owner, 'create_purchase', { purchase_id: purchase, idempotency_key: crypto.randomUUID(),
    branch_id: shop.B, supplier_id: supplier!.id, currency: 'CDF',
    items: [{ product_id: shop.cement, quantity: 10, unit_cost: 25000 }] });
  const [item] = await h.admin<{ id: string }>('select id from purchase_items where purchase_id = $1', [purchase]);
  await h.rpc(shop.owner, 'receive_purchase', { purchase_id: purchase, idempotency_key: crypto.randomUUID(),
    items: [{ item_id: item!.id, quantity: 10 }] });
  const [category] = await h.admin<{ id: string }>(
    `select id from expense_categories where organization_id = $1 and name = 'Transport'`, [shop.O]);
  await h.rpc(shop.cashier, 'create_expense', { expense_id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(),
    branch_id: shop.B, category_id: category!.id, description: 'Camion', amount: 5000, currency: 'CDF' });
});

describe('contrat base ↔ états PDF', () => {
  it('rapport de période', async () => {
    const rows = await asCashier<out.SummaryRow>('select * from report_summary($1, $2, $3)', [shop.O, month.from, month.to]);
    const result = text(out.summaryDocument(rows, 'month', month, context));
    for (const piece of ['90 000 FC', '70 000 FC', '20 000 FC', '5 000 FC', 'Bénéfice net estimé']) {
      expect(result).toContain(piece);
    }
  });

  it('produits vendus', async () => {
    const rows = await asCashier<out.ProductSalesRow>('select * from report_product_sales($1, $2, $3)', [shop.O, month.from, month.to]);
    const result = text(out.productSalesDocument(rows, false, month, context));
    expect(result).toContain('Ciment 50 kg');
    expect(result).toContain('90 000 FC');
  });

  it('stock et mouvements', async () => {
    const stock = await asCashier<out.StockRow>(
      `select p.name, p.unit, bp.quantity, bp.min_stock from branch_products bp
         join products p on p.id = bp.product_id where bp.branch_id = $1 order by p.name`, [shop.B]);
    expect(text(out.stockDocument(stock, false, context))).toContain('Marteau');
    const movements = await asCashier<out.MovementRow>(
      `select m.created_at, p.name as product_name, m.type, m.quantity, m.quantity_after, m.reason, pr.full_name as author
         from inventory_movements m join products p on p.id = m.product_id
         join profiles pr on pr.id = m.created_by where m.branch_id = $1 order by m.created_at`, [shop.B]);
    const result = text(out.movementsDocument(movements, month, context));
    expect(result).toContain('Réception');
    expect(result).toContain('Stock initial');
  });

  it('créances et dettes', async () => {
    const receivables = await asCashier<out.ReceivableRow>('select * from v_receivables where branch_id = $1', [shop.B]);
    const owed = text(out.receivablesDocument(receivables, context));
    expect(owed).toContain('Chantier Kasa');
    expect(owed).toContain('20 000 FC');
    const debts = await asCashier<out.DebtRow>('select * from v_supplier_debts where branch_id = $1', [shop.B]);
    const result = text(out.debtsDocument(debts, context));
    expect(result).toContain('Cimenterie');
    expect(result).toContain('250 000 FC');
  });

  it('achats et dépenses', async () => {
    const purchases = await asCashier<out.PurchaseRow>(
      `select p.number, s.name as supplier_name, p.ordered_at, p.status, p.currency, p.total, p.paid_total
         from purchases p join suppliers s on s.id = p.supplier_id where p.branch_id = $1`, [shop.B]);
    expect(text(out.purchasesDocument(purchases, month, context))).toContain('250 000 FC');
    const expenses = await asCashier<out.ExpenseRow>(
      `select e.spent_on, c.name as category, e.description, e.method, e.currency, e.amount, e.cancelled_at
         from expenses e join expense_categories c on c.id = e.category_id where e.branch_id = $1`, [shop.B]);
    expect(text(out.expensesDocument(expenses, month, context))).toContain('Transport');
  });

  it('caisse et facture', async () => {
    const [row] = await asCashier<out.CashSessionRow>(
      `select s.*, p.full_name as opened_by_name from cash_sessions s join profiles p on p.id = s.opened_by where s.id = $1`, [session]);
    const entries = await asCashier<out.CashRow>(
      'select created_at, kind, description, amount from cash_transactions where session_id = $1 order by created_at', [session]);
    const result = text(out.cashSessionDocument(row!, entries, context));
    expect(result).toContain('Encaissement');
    expect(result).toContain('70 000 FC');

    const [invoice] = await asCashier<{ snapshot: unknown }>('select snapshot from invoices where sale_id = $1', [saleId]);
    const pdf = text(out.invoiceDocument(receiptSchema.parse(invoice!.snapshot), context));
    for (const piece of ['FACTURE', 'Chantier Kasa', 'Reste à payer', '20 000 FC']) expect(pdf).toContain(piece);
  });
});
