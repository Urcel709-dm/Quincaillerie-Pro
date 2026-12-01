// Bornes des rapports journaliers, hebdomadaires, mensuels et annuels.

import { day } from './format';

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

export type Period = { from: string; to: string; label: string };

export const PERIOD_TITLES: Record<PeriodKind, string> = {
  day: 'Rapport journalier',
  week: 'Rapport hebdomadaire',
  month: 'Rapport mensuel',
  year: 'Rapport annuel',
};

const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (year: number, month: number, date: number) => new Date(Date.UTC(year, month, date));

/** @param date « 2026-12-01 », n'importe quel jour de la période voulue */
export function periodRange(kind: PeriodKind, date: string): Period {
  const [year = 0, month = 1, dayOfMonth = 1] = date.split('-').map(Number);
  let from = utc(year, month - 1, dayOfMonth);
  let to = from;
  if (kind === 'week') {
    // La semaine va du lundi au dimanche.
    from = utc(year, month - 1, dayOfMonth - ((from.getUTCDay() + 6) % 7));
    to = utc(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 6);
  } else if (kind === 'month') {
    from = utc(year, month - 1, 1);
    to = utc(year, month, 0);
  } else if (kind === 'year') {
    from = utc(year, 0, 1);
    to = utc(year, 11, 31);
  }
  const range = { from: iso(from), to: iso(to) };
  const label = kind === 'day' ? day(range.from) : `du ${day(range.from)} au ${day(range.to)}`;
  return { ...range, label };
}
