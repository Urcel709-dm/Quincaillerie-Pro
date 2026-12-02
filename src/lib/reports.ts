// Types de rapports, lecture de l'adresse et export CSV. Aucun calcul d'argent
// ici : les montants viennent de la base (fonctions de rapport et vues) et sont
// seulement mis en forme.

import type { PdfSpec } from '@/lib/pdf/document';
import type { PeriodKind } from '@/lib/pdf/period';

export const REPORT_TYPES = {
  summary: { label: 'Rapport de ventes', period: true, branch: 'optional' },
  top: { label: 'Produits les plus vendus', period: true, branch: 'optional' },
  least: { label: 'Produits les moins vendus', period: true, branch: 'optional' },
  stock: { label: 'État du stock', period: false, branch: 'required' },
  low: { label: 'Produits en stock faible', period: false, branch: 'required' },
  movements: { label: 'Mouvements de stock', period: true, branch: 'required' },
  purchases: { label: 'Achats', period: true, branch: 'optional' },
  debts: { label: 'Dettes fournisseurs', period: false, branch: 'optional' },
  receivables: { label: 'Créances clients', period: false, branch: 'optional' },
  expenses: { label: 'Dépenses', period: true, branch: 'optional' },
} as const;

export type ReportType = keyof typeof REPORT_TYPES;
export const REPORT_IDS = Object.keys(REPORT_TYPES) as ReportType[];

export const PERIOD_KINDS: { id: PeriodKind; label: string }[] = [
  { id: 'day', label: 'Jour' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mois' },
  { id: 'year', label: 'Année' },
];

export type ReportParams = { type: ReportType; kind: PeriodKind; date: string; branchId: string | null };

const isType = (value: string): value is ReportType => (REPORT_IDS as string[]).includes(value);
const isKind = (value: string): value is PeriodKind => PERIOD_KINDS.some((kind) => kind.id === value);
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * Paramètres d'adresse → paramètres sûrs. `branches` : boutiques de la personne.
 * Les rapports par boutique unique prennent la première boutique si rien n'est choisi.
 */
export function parseReportParams(
  raw: { type?: string; period?: string; date?: string; branch?: string },
  today: string,
  branches: readonly { id: string }[],
): ReportParams {
  const type = raw.type && isType(raw.type) ? raw.type : 'summary';
  const kind = raw.period && isKind(raw.period) ? raw.period : 'day';
  const date = raw.date && isDate(raw.date) ? raw.date : today;
  const chosen = branches.find((branch) => branch.id === raw.branch)?.id ?? null;
  const branchId = REPORT_TYPES[type].branch === 'required' ? (chosen ?? branches[0]?.id ?? null) : chosen;
  return { type, kind, date, branchId };
}

/** Marque d'ordre des octets : Excel lit alors les accents en UTF-8. */
const BOM = String.fromCharCode(0xfeff);

const csvCell = (value: string) => {
  // Une cellule qui commencerait par = + - @ serait lue comme une formule par le tableur.
  const safe = /^[=+@]/.test(value) || /^-(?!\d)/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV (séparateur « ; », accents lisibles par Excel grâce au BOM) de toutes les sections d'un état. */
export function specToCsv(spec: PdfSpec): string {
  const lines: string[] = [csvCell(spec.title)];
  for (const [label, value] of spec.meta ?? []) lines.push([label, value].map(csvCell).join(';'));
  if (spec.branch) lines.push(['Boutique', spec.branch].map(csvCell).join(';'));
  for (const section of spec.sections) {
    lines.push('');
    if (section.heading) lines.push(csvCell(section.heading));
    lines.push(section.columns.map((column) => csvCell(column.header)).join(';'));
    for (const row of section.rows) lines.push(row.map(csvCell).join(';'));
    for (const row of section.totals ?? []) lines.push(row.map(csvCell).join(';'));
  }
  for (const note of spec.notes ?? []) lines.push('', csvCell(note));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}
