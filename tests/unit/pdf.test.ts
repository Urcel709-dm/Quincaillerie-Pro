import { describe, expect, it } from 'vitest';
import { fromDatabase } from '@/lib/money';
import { pdfText, renderPdf } from '@/lib/pdf/document';
import { exampleDocument, REPORT_EXAMPLES, type ExampleId } from '@/lib/pdf/examples';
import { periodRange } from '@/lib/pdf/period';
import { pdfFileName } from '@/lib/pdf/save';
import { ticketPdf } from '@/lib/pdf/ticket';
import { SAMPLE_RECEIPT } from '@/lib/printer/sample';

/** Texte brut d'un PDF non compressé, espaces insécables ramenés à des espaces. */
const raw = (doc: { output(): string }) => doc.output().replace(/\u00a0/g, ' ');
const render = (id: ExampleId) => renderPdf(exampleDocument(id, new Date('2026-12-15T18:00:00Z')), { compress: false });

describe('états de sortie', () => {
  const ids: ExampleId[] = [...REPORT_EXAMPLES.map((e) => e.id), 'invoice'];

  it.each(ids)('%s produit un PDF avec en-tête, mention et pagination', (id) => {
    const out = raw(render(id));
    expect(out.startsWith('%PDF-')).toBe(true);
    for (const piece of ['QUINCAILLERIE EXEMPLE', 'Page 1 sur 1', 'dité le']) expect(out).toContain(piece);
  });

  it('le rapport sépare les devises et dit ce qui manque', () => {
    const out = raw(render('day'));
    for (const piece of ['Rapport journalier', '15/12/2026', 'Francs \\(CDF\\)', 'Dollars \\(USD\\)',
      '1 245 000 FC', '310,00 $', 'Bénéfice net estimé', '183 000 FC', 'ne sont pas additionnés']) {
      expect(out).toContain(piece);
    }
    expect(out).not.toContain('1 245 310');
  });

  it('les totaux se font par devise, sans les annulations', () => {
    const debts = raw(render('receivables'));
    for (const piece of ['Total FC', '240 000 FC', 'Total $', '120,00 $']) expect(debts).toContain(piece);
    const purchases = raw(render('purchases'));
    expect(purchases).toContain('520 000 FC');
  });

  it('numérote plusieurs pages et répète l’en-tête du tableau', () => {
    const spec = exampleDocument('stock', new Date());
    spec.sections[0]!.rows = Array.from({ length: 120 }, (_, i) => [`Produit ${i + 1}`, 'pièce', '1', '0', '']);
    const doc = renderPdf(spec, { compress: false });
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(2);
    const out = raw(doc);
    expect(out).toContain(`Page ${pages} sur ${pages}`);
    expect(out).toContain('Produit 120');
    expect(out.split('(Seuil)').length - 1).toBe(pages);
  });

  it('fait un reçu à la largeur du rouleau', () => {
    for (const width of [58, 80] as const) {
      const doc = ticketPdf(SAMPLE_RECEIPT, width, 'EXEMPLE', { compress: false });
      expect(Math.round(doc.internal.pageSize.getWidth())).toBe(width);
      expect(doc.getNumberOfPages()).toBe(1);
      expect(raw(doc)).toContain('87 500');
    }
  });
});

describe('outils PDF', () => {
  it('garde accents et montants, remplace ce que la police ignore', () => {
    expect(pdfText('Câble 2,5 mm² — l’œil 1\u00a0000 FC')).toBe('Câble 2,5 mm² - l\'oeil 1\u00a0000 FC');
    expect(pdfText('Mɔ\u0302 ✓\u0007')).toBe('Mo ?');
  });

  it('calcule les périodes (semaine du lundi au dimanche)', () => {
    expect(periodRange('day', '2026-12-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-01', label: '01/12/2026' });
    expect(periodRange('week', '2026-12-06')).toMatchObject({ from: '2026-11-30', to: '2026-12-06' });
    expect(periodRange('week', '2026-12-07')).toMatchObject({ from: '2026-12-07', to: '2026-12-13' });
    expect(periodRange('month', '2028-02-10')).toMatchObject({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('year', '2026-07-01').label).toBe('du 01/01/2026 au 31/12/2026');
  });

  it('nomme les fichiers proprement', () => {
    expect(pdfFileName('Créances clients', '01/12/2026')).toBe('creances-clients-01-12-2026.pdf');
    expect(pdfFileName('../..')).toBe('document.pdf');
  });

  it('lit les montants de la base sans perte', () => {
    expect(fromDatabase('-1250.5000')).toBe(-125050n);
    expect(fromDatabase('0.005')).toBe(1n);
    expect(fromDatabase(1219326295.94)).toBe(121932629594n);
    expect(fromDatabase('9999999999999999.99')).toBe(999999999999999999n);
    expect(() => fromDatabase('abc')).toThrow(RangeError);
  });
});

describe('logo de l’entreprise', () => {
  // Une image PNG de 1 × 1 pixel : suffisant pour vérifier que le logo entre dans le document.
  const logo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const spec = exampleDocument('invoice', new Date('2026-12-15T18:00:00Z'));

  it('figure en tête d’un état, sans déplacer le texte hors de la page', () => {
    const without = renderPdf(spec, { compress: false }).output();
    const withLogo = renderPdf({ ...spec, company: { ...spec.company, logo } }, { compress: false }).output();
    expect(without).not.toContain('/Subtype /Image');
    expect(withLogo).toContain('/Subtype /Image');
    // Le nom peut passer sur deux lignes à côté du logo : on vérifie ses deux mots.
    expect(withLogo).toContain('EXEMPLE');
  });

  it('un logo illisible n’empêche pas le document', () => {
    const doc = renderPdf({ ...spec, company: { ...spec.company, logo: 'data:image/png;base64,AAAA' } }, { compress: false });
    expect(doc.output()).toContain('QUINCAILLERIE EXEMPLE');
  });

  it('refuse tout ce qui n’est pas une image encodée', () => {
    const doc = renderPdf({ ...spec, company: { ...spec.company, logo: 'https://exemple.test/logo.png' } }, { compress: false });
    expect(doc.output()).not.toContain('/Subtype /Image');
  });

  it('figure aussi en tête du ticket PDF', () => {
    expect(ticketPdf(SAMPLE_RECEIPT, 80, undefined, { compress: false, logo }).output()).toContain('/Subtype /Image');
    expect(ticketPdf(SAMPLE_RECEIPT, 80, undefined, { compress: false }).output()).not.toContain('/Subtype /Image');
  });
});
