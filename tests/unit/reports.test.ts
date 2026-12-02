import { describe, expect, it } from 'vitest';
import type { PdfSpec } from '@/lib/pdf/document';
import { parseReportParams, specToCsv } from '@/lib/reports';

const branches = [{ id: 'b1' }, { id: 'b2' }];
const today = '2026-12-02';

describe('paramètres de rapport', () => {
  it('prend des valeurs sûres par défaut', () => {
    expect(parseReportParams({}, today, branches)).toEqual({ type: 'summary', kind: 'day', date: today, branchId: null });
  });

  it('refuse un type, une période, une date ou une boutique inconnus', () => {
    const parsed = parseReportParams({ type: 'x', period: 'decade', date: '2026-13-45', branch: 'zzz' }, today, branches);
    expect(parsed).toEqual({ type: 'summary', kind: 'day', date: today, branchId: null });
    expect(parseReportParams({ date: '12/01/2026' }, today, branches).date).toBe(today);
  });

  it('impose une boutique aux rapports de stock', () => {
    expect(parseReportParams({ type: 'stock' }, today, branches).branchId).toBe('b1');
    expect(parseReportParams({ type: 'movements', branch: 'b2' }, today, branches).branchId).toBe('b2');
    expect(parseReportParams({ type: 'debts', branch: 'b2' }, today, branches).branchId).toBe('b2');
  });
});

describe('export CSV', () => {
  const spec: PdfSpec = {
    title: 'Dépenses',
    company: { name: 'Quincaillerie' },
    branch: 'Boutique Centre',
    meta: [['Période', 'du 01/12/2026 au 31/12/2026']],
    generatedAt: new Date('2026-12-02T10:00:00Z'),
    sections: [
      {
        columns: [{ header: 'Libellé' }, { header: 'Montant', align: 'right' }],
        rows: [['Transport; sable', '15,00 $'], ['=SOMME(A1)', '1 000 FC'], ['Note "x"', '-5']],
        totals: [['Total $', '15,00 $']],
      },
    ],
    notes: ['Montants séparés par devise.'],
  };
  const csv = specToCsv(spec);

  it('commence par la marque UTF-8 et sépare par des points-virgules', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('Libellé;Montant');
    expect(csv).toContain('Boutique;Boutique Centre');
  });

  it('protège les séparateurs, les guillemets et les formules', () => {
    expect(csv).toContain('"Transport; sable";15,00 $');
    expect(csv).toContain("'=SOMME(A1);1 000 FC");
    expect(csv).toContain('"Note ""x""";-5');
  });

  it('inclut totaux et notes', () => {
    expect(csv).toContain('Total $;15,00 $');
    expect(csv).toContain('Montants séparés par devise.');
  });
});
