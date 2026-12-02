import { fromDatabase } from '@/lib/money';

// Libellés des achats. Les états et les soldes sont tenus par la base.

export const PURCHASE_LABELS = {
  draft: 'Brouillon',
  ordered: 'Commandé',
  partially_received: 'Reçu en partie',
  received: 'Reçu',
  cancelled: 'Annulé',
} as const;

export type PurchaseStatus = keyof typeof PURCHASE_LABELS;

/** Reste à payer par devise (centimes) sur les achats engagés d'un fournisseur. */
export function supplierDebt(
  purchases: { status: PurchaseStatus; currency: 'CDF' | 'USD'; total: number | string; paid_total: number | string }[],
): Record<'CDF' | 'USD', bigint> {
  const debt = { CDF: 0n, USD: 0n };
  for (const purchase of purchases) {
    if (purchase.status === 'draft' || purchase.status === 'cancelled') continue;
    debt[purchase.currency] += fromDatabase(purchase.total) - fromDatabase(purchase.paid_total);
  }
  return debt;
}
