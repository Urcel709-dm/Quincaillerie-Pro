// Tous les états de sortie. Chaque fonction reçoit les lignes telles que la base
// les fournit (mêmes noms de colonnes) et décrit le document à produire.

import { formatMoney, type Currency } from '@/lib/money';
import type { Receipt } from '@/lib/printer/receipt';
import type { PdfCompany, PdfSection, PdfSpec } from './document';
import { dateTime, day, money, quantity, symbol, totalsByCurrency, type Amount, type When } from './format';
import { PERIOD_TITLES, type Period, type PeriodKind } from './period';

/** Ce que tout document porte. */
export type Context = {
  company: PdfCompany;
  branch?: string | null;
  generatedAt: Date;
  timeZone?: string;
  banner?: string;
};

const num = (header: string) => ({ header, align: 'right' as const });
const col = (header: string) => ({ header });

const METHODS: Record<string, string> = {
  cash: 'Espèces', mobile_money: 'Mobile Money', bank_card: 'Carte', bank_transfer: 'Virement', other: 'Autre',
};
const PURCHASE_STATUS: Record<string, string> = {
  draft: 'Brouillon', ordered: 'Commandé', partially_received: 'Reçu en partie', received: 'Reçu', cancelled: 'Annulé',
};
const MOVEMENTS: Record<string, string> = {
  initial: 'Stock initial', entry: 'Entrée', exit: 'Sortie', adjustment: 'Ajustement', loss: 'Perte',
  damaged: 'Endommagé', count: 'Inventaire', sale: 'Vente', sale_return: 'Retour client',
  purchase_receipt: 'Réception', transfer_out: 'Transfert envoyé', transfer_in: 'Transfert reçu',
};
const CASH_KINDS: Record<string, string> = {
  sale_payment: 'Encaissement', change: 'Monnaie rendue', refund: 'Remboursement', expense: 'Dépense',
  expense_reversal: 'Dépense annulée', supplier_payment: 'Paiement fournisseur', manual_in: 'Entrée de caisse',
  manual_out: 'Sortie de caisse',
};

// ---------------------------------------------------------------- Facture A4
export function invoiceDocument(
  receipt: Receipt,
  context: Pick<Context, 'generatedAt' | 'timeZone' | 'banner'> & { logo?: string | null },
): PdfSpec {
  const sale = receipt.currency;
  const { company } = receipt;
  const meta: [string, string][] = [['N°', receipt.number]];
  if (receipt.provisional_number && receipt.provisional_number !== receipt.number) {
    meta.push(['N° provisoire', receipt.provisional_number]);
  }
  meta.push(['Date', dateTime(receipt.sold_at, context.timeZone)], ['Caissier', receipt.cashier]);
  if (receipt.customer) {
    meta.push(['Client', [receipt.customer.name, receipt.customer.phone].filter(Boolean).join(' - ')]);
  }

  // Le taux du jour de la vente figure toujours, même payé dans la devise de la facture.
  if (receipt.cdf_per_usd) meta.push(['Taux', `1 $ = ${money(receipt.cdf_per_usd, 'CDF')}`]);

  const summary: string[][] = [];
  if (receipt.discount > 0) {
    summary.push(['Sous-total', money(receipt.subtotal, sale)], ['Remise', money(-receipt.discount, sale)]);
  }
  const totalRow = summary.length;
  summary.push([`TOTAL ${symbol(sale)}`, money(receipt.total, sale)]);
  for (const p of receipt.payments) {
    const label = p.kind === 'payment' ? `Reçu - ${METHODS[p.method]}`
      : p.kind === 'change' ? 'Monnaie rendue' : 'Remboursement';
    summary.push([label, money(p.amount, p.currency)]);
  }
  summary.push(['Reste à payer', money(receipt.balance, sale)]);

  const notes: string[] = [];
  if (company.footer) notes.push(...company.footer.split('\n'));

  const discounted = receipt.lines.some((l) => l.discount > 0);
  return {
    ...context,
    compact: true,
    title: 'FACTURE',
    company: {
      name: company.name, legalName: company.legal_name, address: receipt.branch.address ?? company.address,
      phone: receipt.branch.phone ?? company.phone, rccm: company.rccm, nationalId: company.national_id,
      taxNumber: company.tax_number,
      logo: context.logo,
    },
    branch: receipt.branch.name,
    meta,
    sections: [
      {
        // La colonne « Remise » ne prend de la place que si une ligne en porte une.
        columns: [col('Désignation'), num('Qté'), num('Prix unitaire'), ...(discounted ? [num('Remise')] : []), num('Total')],
        rows: receipt.lines.map((l) => [l.name, `${quantity(l.quantity)} ${l.unit}`, money(l.unit_price, sale),
          ...(discounted ? [l.discount > 0 ? money(l.discount, sale) : ''] : []), money(l.total, sale)]),
      },
      { columns: [col('Règlement'), num('Montant')], rows: summary, summary: true, strong: [totalRow] },
    ],
    notes,
  };
}

// ------------------------------------------- Rapport de période (report_summary)
export type SummaryRow = {
  currency: Currency;
  sales_count: Amount; sales_total: Amount; returns_total: Amount; net_sales: Amount; collected: Amount;
  credit_granted: Amount; receivables: Amount; expenses: Amount;
  cost_of_sales: Amount | null; gross_profit: Amount | null; net_profit: Amount | null;
  lines_without_cost: Amount | null;
};

export function summaryDocument(rows: SummaryRow[], kind: PeriodKind, period: Period, context: Context): PdfSpec {
  const of = (currency: Currency) => rows.find((r) => r.currency === currency);
  const line = (label: string, field: keyof SummaryRow) => [
    label,
    ...(['CDF', 'USD'] as const).map((currency) => {
      const value = of(currency)?.[field];
      return value === null || value === undefined ? '' : money(value, currency);
    }),
  ];
  // Sans le droit de voir les coûts, la base ne les fournit pas.
  const costs = rows.some((r) => r.cost_of_sales !== null);
  const missing = rows.reduce((n, r) => n + Number(r.lines_without_cost ?? 0), 0);
  const columns = [col('Indicateur'), num('Francs (CDF)'), num('Dollars (USD)')];
  const sections: PdfSection[] = [
    {
      heading: 'Activité de la période',
      columns,
      rows: [
        ['Nombre de ventes', String(of('CDF')?.sales_count ?? 0), String(of('USD')?.sales_count ?? 0)],
        line('Ventes émises', 'sales_total'),
        line('Retours et annulations', 'returns_total'),
        line('Ventes nettes', 'net_sales'),
        line('Paiements encaissés', 'collected'),
        line('Crédits accordés', 'credit_granted'),
        line('Dépenses', 'expenses'),
      ],
    },
    { heading: 'Situation à la date d’édition', columns, rows: [line('Créances en cours', 'receivables')] },
  ];
  if (costs) {
    sections.push({
      heading: 'Résultat estimé',
      columns,
      rows: [
        line('Coût des marchandises vendues', 'cost_of_sales'),
        line('Bénéfice brut', 'gross_profit'),
        line('Bénéfice net estimé', 'net_profit'),
      ],
    });
  }
  const notes = ['Les francs et les dollars sont présentés séparément et ne sont pas additionnés.'];
  if (missing > 0) notes.push(`Attention : ${missing} ligne(s) vendue(s) sans coût connu ; le bénéfice est incomplet.`);
  return { ...context, title: PERIOD_TITLES[kind], meta: [['Période', period.label]], sections, notes };
}

// ------------------------------- Produits les plus ou les moins vendus
export type ProductSalesRow = { product_name: string; quantity: Amount; amount_cdf: Amount; amount_usd: Amount };

export function productSalesDocument(rows: ProductSalesRow[], least: boolean, period: Period, context: Context): PdfSpec {
  return {
    ...context,
    title: least ? 'Produits les moins vendus' : 'Produits les plus vendus',
    meta: [['Période', period.label]],
    sections: [{
      columns: [num('Rang'), col('Produit'), num('Quantité'), num('Montant CDF'), num('Montant USD')],
      rows: rows.map((r, i) => [String(i + 1), r.product_name, quantity(r.quantity),
        money(r.amount_cdf, 'CDF'), money(r.amount_usd, 'USD')]),
    }],
    notes: ['Montants des lignes de vente, avant remise globale ; retours déduits.'],
  };
}

// ------------------------------------------------------------ État du stock
export type StockRow = { name: string; unit: string; quantity: Amount; min_stock: Amount };

export function stockDocument(rows: StockRow[], onlyLow: boolean, context: Context): PdfSpec {
  const state = (r: StockRow) =>
    Number(r.quantity) <= 0 ? 'Rupture' : Number(r.quantity) <= Number(r.min_stock) ? 'Stock faible' : '';
  const listed = onlyLow ? rows.filter((r) => state(r) !== '') : rows;
  return {
    ...context,
    title: onlyLow ? 'Produits en stock faible' : 'État du stock',
    sections: [{
      columns: [col('Produit'), col('Unité'), num('Quantité'), num('Seuil'), col('Alerte')],
      rows: listed.map((r) => [r.name, r.unit, quantity(r.quantity), quantity(r.min_stock), state(r)]),
      empty: 'Aucun produit à signaler.',
    }],
    notes: [`${listed.length} produit(s).`],
  };
}

// ----------------------------------------------------- Mouvements de stock
export type MovementRow = {
  created_at: When; product_name: string; type: string; quantity: Amount; quantity_after: Amount;
  reason: string | null; author: string;
};

export function movementsDocument(rows: MovementRow[], period: Period, context: Context): PdfSpec {
  return {
    ...context,
    title: 'Mouvements de stock',
    meta: [['Période', period.label]],
    landscape: true,
    sections: [{
      columns: [col('Date'), col('Produit'), col('Mouvement'), num('Quantité'), num('Stock après'), col('Motif'), col('Par')],
      rows: rows.map((r) => [dateTime(r.created_at, context.timeZone), r.product_name, MOVEMENTS[r.type] ?? r.type,
        quantity(r.quantity), quantity(r.quantity_after), r.reason ?? '', r.author]),
    }],
  };
}

// --------------------------------------------- Créances clients (v_receivables)
export type ReceivableRow = {
  number: string; customer_name: string; phone: string | null; currency: Currency;
  initial_amount: Amount; paid_total: Amount; returned_total: Amount; balance_due: Amount;
  sold_at: When; due_date: When;
};

export function receivablesDocument(rows: ReceivableRow[], context: Context): PdfSpec {
  return {
    ...context,
    title: 'Créances clients',
    landscape: true,
    sections: [{
      columns: [col('Client'), col('Téléphone'), col('Facture'), col('Date'), col('Échéance'),
        num('Montant'), num('Payé'), num('Retours'), num('Reste dû')],
      rows: rows.map((r) => [r.customer_name, r.phone ?? '', r.number, day(r.sold_at), day(r.due_date),
        money(r.initial_amount, r.currency), money(r.paid_total, r.currency),
        money(r.returned_total, r.currency), money(r.balance_due, r.currency)]),
      totals: totalsByCurrency(rows, [(r) => r.initial_amount, (r) => r.paid_total, (r) => r.returned_total, (r) => r.balance_due])
        .map(({ currency, sums }) => [`Total ${symbol(currency)}`, '', '', '', '', ...sums.map((s) => formatMoney(s, currency))]),
      empty: 'Aucune créance en cours.',
    }],
  };
}

// ------------------------------------- Dettes fournisseurs (v_supplier_debts)
export type DebtRow = {
  number: string; supplier_name: string; currency: Currency; total: Amount; received_value: Amount;
  paid_total: Amount; debt: Amount; advance: Amount; due_date: When;
};

export function debtsDocument(rows: DebtRow[], context: Context): PdfSpec {
  return {
    ...context,
    title: 'Dettes fournisseurs',
    landscape: true,
    sections: [{
      columns: [col('Fournisseur'), col('Achat'), col('Échéance'), num('Commandé'), num('Reçu'), num('Payé'),
        num('Dette'), num('Avance')],
      rows: rows.map((r) => [r.supplier_name, r.number, day(r.due_date), money(r.total, r.currency),
        money(r.received_value, r.currency), money(r.paid_total, r.currency), money(r.debt, r.currency),
        money(r.advance, r.currency)]),
      totals: totalsByCurrency(rows, [(r) => r.total, (r) => r.received_value, (r) => r.paid_total, (r) => r.debt, (r) => r.advance])
        .map(({ currency, sums }) => [`Total ${symbol(currency)}`, '', '', ...sums.map((s) => formatMoney(s, currency))]),
      empty: 'Aucune dette en cours.',
    }],
  };
}

// ------------------------------------------------------------------ Achats
export type PurchaseRow = {
  number: string; supplier_name: string; ordered_at: When; status: string; currency: Currency;
  total: Amount; paid_total: Amount;
};

export function purchasesDocument(rows: PurchaseRow[], period: Period, context: Context): PdfSpec {
  // Un achat annulé reste listé mais ne compte pas.
  const counted = rows.filter((r) => r.status !== 'cancelled');
  return {
    ...context,
    title: 'Achats',
    meta: [['Période', period.label]],
    sections: [{
      columns: [col('Date'), col('Achat'), col('Fournisseur'), col('État'), num('Montant'), num('Payé')],
      rows: rows.map((r) => [day(r.ordered_at), r.number, r.supplier_name, PURCHASE_STATUS[r.status] ?? r.status,
        money(r.total, r.currency), money(r.paid_total, r.currency)]),
      totals: totalsByCurrency(counted, [(r) => r.total, (r) => r.paid_total])
        .map(({ currency, sums }) => [`Total ${symbol(currency)}`, '', '', '', ...sums.map((s) => formatMoney(s, currency))]),
    }],
  };
}

// ---------------------------------------------------------------- Dépenses
export type ExpenseRow = {
  spent_on: When; category: string; description: string; method: string; currency: Currency;
  amount: Amount; cancelled_at: When;
};

export function expensesDocument(rows: ExpenseRow[], period: Period, context: Context): PdfSpec {
  const counted = rows.filter((r) => !r.cancelled_at);
  return {
    ...context,
    title: 'Dépenses',
    meta: [['Période', period.label]],
    sections: [{
      columns: [col('Date'), col('Catégorie'), col('Libellé'), col('Paiement'), num('Montant')],
      rows: rows.map((r) => [day(r.spent_on), r.category,
        r.cancelled_at ? `${r.description} (annulée)` : r.description, METHODS[r.method] ?? r.method,
        money(r.amount, r.currency)]),
      totals: totalsByCurrency(counted, [(r) => r.amount])
        .map(({ currency, sums }) => [`Total ${symbol(currency)}`, '', '', '', formatMoney(sums[0] ?? 0n, currency)]),
    }],
    notes: ['Les dépenses annulées figurent pour mémoire et ne sont pas comptées.'],
  };
}

// -------------------------------------------------------- Clôture de caisse
export type CashSessionRow = {
  register_label: string; currency: Currency; status: string; opening_amount: Amount;
  expected_amount: Amount | null; counted_amount: Amount | null; difference: Amount | null;
  difference_note: string | null; opened_at: When; closed_at: When; opened_by_name: string;
};
export type CashRow = { created_at: When; kind: string; description: string | null; amount: Amount };

export function cashSessionDocument(session: CashSessionRow, rows: CashRow[], context: Context): PdfSpec {
  const currency = session.currency;
  const closed = session.status === 'closed';
  const show = (value: Amount | null) => (value === null ? '' : money(value, currency));
  const byKind = new Map<string, Amount[]>();
  for (const row of rows) byKind.set(row.kind, [...(byKind.get(row.kind) ?? []), row.amount]);
  const sum = (amounts: Amount[]) =>
    totalsByCurrency(amounts.map((amount) => ({ currency, amount })), [(r) => r.amount])[0]?.sums[0] ?? 0n;

  const summary = [
    ['Fond initial', money(session.opening_amount, currency)],
    ...[...byKind].map(([kind, amounts]) => [CASH_KINDS[kind] ?? kind, formatMoney(sum(amounts), currency)]),
  ];
  if (closed) {
    summary.push(['Solde théorique', show(session.expected_amount)], ['Montant compté', show(session.counted_amount)],
      ['Écart', show(session.difference)]);
  }
  return {
    ...context,
    title: closed ? 'Clôture de caisse' : 'Caisse en cours',
    meta: [
      ['Caisse', `${session.register_label} (${currency})`],
      ['Ouverte le', `${dateTime(session.opened_at, context.timeZone)} par ${session.opened_by_name}`],
      ...(closed ? [['Clôturée le', dateTime(session.closed_at, context.timeZone)] as [string, string]] : []),
    ],
    sections: [
      { heading: 'Résumé', columns: [col('Élément'), num('Montant')], rows: summary },
      {
        heading: 'Détail des écritures',
        columns: [col('Heure'), col('Opération'), col('Libellé'), num('Montant')],
        rows: rows.map((r) => [dateTime(r.created_at, context.timeZone), CASH_KINDS[r.kind] ?? r.kind,
          r.description ?? '', money(r.amount, currency)]),
        empty: 'Aucune écriture.',
      },
    ],
    notes: [
      ...(session.difference_note ? [`Explication de l’écart : ${session.difference_note}`] : []),
      'Signature du caissier :                                        Signature du responsable :',
    ],
  };
}
