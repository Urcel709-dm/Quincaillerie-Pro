// Écriture des valeurs venues de la base dans les documents.

import { formatMoney, fromDatabase, type Currency, type Minor } from '@/lib/money';

export type Amount = number | string;
/** Texte « 2026-12-01 », horodatage ISO ou objet Date. */
export type When = string | Date | null | undefined;

export const money = (value: Amount, currency: Currency) => formatMoney(fromDatabase(value), currency);

export const symbol = (currency: Currency) => (currency === 'USD' ? '$' : 'FC');

export const quantity = (value: Amount) =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(Number(value)).replace(/\u202f/g, '\u00a0');

/** Date sans heure : jamais décalée par le fuseau. */
export function day(value: When): string {
  if (!value) return '';
  const iso = (value instanceof Date ? value.toISOString() : value).slice(0, 10);
  const [year, month, date] = iso.split('-');
  return `${date}/${month}/${year}`;
}

export function dateTime(value: When, timeZone?: string): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone }).format(new Date(value));
}

/** Totaux séparés par devise : on n'additionne jamais des francs et des dollars. */
export function totalsByCurrency<T extends { currency: Currency }>(
  rows: T[],
  fields: ((row: T) => Amount)[],
): { currency: Currency; sums: Minor[] }[] {
  const totals = new Map<Currency, Minor[]>();
  for (const row of rows) {
    const sums = totals.get(row.currency) ?? fields.map(() => 0n);
    totals.set(row.currency, sums.map((sum, i) => sum + fromDatabase(fields[i]!(row))));
  }
  return (['CDF', 'USD'] as const)
    .filter((currency) => totals.has(currency))
    .map((currency) => ({ currency, sums: totals.get(currency)! }));
}
