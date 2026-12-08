// Calculs du panier, côté navigateur. La base recalcule tout et fait foi : ces
// fonctions arrondissent exactement comme elle (round() de PostgreSQL) pour que
// le total affiché soit celui qui sera enregistré.

import { convert, fromDatabase, parseAmount, parseRate, type Currency, type Minor, type Rate } from '@/lib/money';

export type PaymentMethod = 'cash' | 'mobile_money' | 'bank_card' | 'bank_transfer' | 'other';

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other'];

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  mobile_money: 'Mobile money',
  bank_card: 'Carte bancaire',
  bank_transfer: 'Virement',
  other: 'Autre',
};

/** Quantité en millièmes (trois décimales). « 2,5 » → 2500n ; nul pour une saisie invalide ou nulle. */
export function parseQty(input: string): bigint | null {
  const match = /^(\d{1,11})(?:[.,](\d{0,3}))?$/.exec(input.replace(/\s/g, ''));
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  const value = BigInt(whole + fraction.padEnd(3, '0'));
  return value > 0n ? value : null;
}

/** Total d'une ligne : quantité × prix, arrondi au centime comme la base (demi vers le haut). */
export function lineTotal(quantity: bigint, price: Minor): Minor {
  return (quantity * price + 500n) / 1000n;
}

export type CartLine = { quantity: bigint; price: Minor };

export function subtotalOf(lines: readonly CartLine[]): Minor {
  return lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.price), 0n);
}

/**
 * Prix proposé pour la devise de la vente : le prix du catalogue, converti au
 * taux en vigueur si besoin. Nul s'il n'y a pas de prix ou pas de taux.
 */
export function suggestedPrice(
  catalog: { price: string | null; currency: Currency },
  saleCurrency: Currency,
  rate: Rate | null,
): Minor | null {
  if (catalog.price === null) return null;
  const minor = fromDatabase(catalog.price);
  if (catalog.currency === saleCurrency) return minor;
  return rate === null ? null : convert(minor, catalog.currency, saleCurrency, rate);
}

export type PaymentLine = { kind: 'payment'; currency: Currency; amount: Minor };

/** Total encaissé, converti dans la devise de la vente. Sans taux, seule la devise de la vente compte. */
export function paidIn(payments: readonly PaymentLine[], saleCurrency: Currency, rate: Rate | null): Minor {
  return payments.reduce((sum, payment) => {
    if (payment.currency === saleCurrency) return sum + payment.amount;
    return rate === null ? sum : sum + convert(payment.amount, payment.currency, saleCurrency, rate);
  }, 0n);
}

export function rateFrom(text: string | null): Rate | null {
  return text ? parseRate(text) : null;
}

export { parseAmount };

/** Menu déroulant de la caisse : toute la liste sans saisie, moins de lignes en recherche. */
export const LIST_LIMIT = 1000;
export const SEARCH_LIMIT = 50;
