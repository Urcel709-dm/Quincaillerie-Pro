import { describe, expect, it } from 'vitest';
import { csvCell, detectDelimiter, parseCsv } from '@/lib/catalog/csv';
import { importTemplate, previewImport } from '@/lib/catalog/import';
import { MAX_IMPORT_ROWS, categorySchema, importSchema, productSchema, unitSchema } from '@/validations/catalog';

const id = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';

describe('CSV', () => {
  it('détecte le séparateur', () => {
    expect(detectDelimiter('nom;prix\n')).toBe(';');
    expect(detectDelimiter('nom,prix\n')).toBe(',');
    expect(detectDelimiter('nom\tprix\n')).toBe('\t');
    expect(detectDelimiter('nom\n')).toBe(';');
  });

  it('lit guillemets, retours à la ligne, BOM et lignes vides', () => {
    const bom = String.fromCharCode(0xfeff);
    const text = `${bom}nom;note\r\n"Vis ""inox""";"a;b"\r\n"Deux\nlignes";x\r\n\r\n;\r\n`;
    expect(parseCsv(text)).toEqual([
      ['nom', 'note'],
      ['Vis "inox"', 'a;b'],
      ['Deux\nlignes', 'x'],
    ]);
  });

  it('écrit une cellule avec guillemets quand il le faut', () => {
    expect(csvCell('simple')).toBe('simple');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('dit "oui"')).toBe('"dit ""oui"""');
  });
});

describe('import', () => {
  const header = 'nom;categorie;reference;code_barres;unite;decimales;prix_vente;devise;prix_achat';

  it('relit le modèle proposé sans aucune erreur', () => {
    const preview = previewImport(parseCsv(importTemplate()));
    expect(preview.problems).toEqual([]);
    expect(preview.rows).toHaveLength(2);
    expect(preview.rows[1]?.row).toMatchObject({ salePrice: '1.20', saleCurrency: 'USD', purchasePrice: '0.90', decimalsAllowed: true });
  });

  it('reconnaît les noms de colonnes avec accents et majuscules', () => {
    const preview = previewImport(parseCsv('Désignation;Catégorie;Prix vente\nMarteau;Outils;12500'));
    expect(preview.problems).toEqual([]);
    expect(preview.rows[0]?.row).toMatchObject({ name: 'Marteau', category: 'Outils', salePrice: '12500.00', saleCurrency: 'CDF', unit: 'pièce' });
  });

  it('exige la colonne nom', () => {
    const preview = previewImport(parseCsv('prix\n10'));
    expect(preview.rows).toEqual([]);
    expect(preview.problems[0]?.message).toMatch(/nom/);
  });

  it('signale les lignes fausses avec leur numéro de ligne', () => {
    const preview = previewImport(
      parseCsv(`${header}\nVis;;V1;;;non;abc;CDF;\n;;;;;non;;CDF;\nClou;;C1;;;non;5;EUR;\nBois;;B1;;;peut-être;;CDF;`),
    );
    expect(preview.rows).toEqual([]);
    expect(preview.problems.map((problem) => problem.line)).toEqual([2, 3, 4, 5]);
  });

  it('repère les doublons de référence ou de code-barres dans le fichier', () => {
    const preview = previewImport(
      parseCsv(`${header}\nA;;ref-1;111;;non;;CDF;\nB;;REF-1;;;non;;CDF;\nC;;;111;;non;;CDF;\nD;;ref-2;;;non;;CDF;`),
    );
    expect(preview.rows.map((entry) => entry.row.name)).toEqual(['A', 'D']);
    expect(preview.problems).toEqual([
      { line: 3, message: 'Même référence que la ligne 2.' },
      { line: 4, message: 'Même code-barres que la ligne 2.' },
    ]);
  });

  it('refuse un fichier trop long', () => {
    const lines = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Produit ${i}`);
    const preview = previewImport(parseCsv(`nom\n${lines.join('\n')}`));
    expect(preview.rows).toEqual([]);
    expect(preview.problems[0]?.message).toMatch(/1000/);
  });
});

describe('validations du catalogue', () => {
  it('catégorie : nom obligatoire', () => {
    expect(categorySchema.safeParse({ name: '  ' }).success).toBe(false);
    expect(categorySchema.parse({ name: ' Outils ' })).toEqual({ name: 'Outils' });
  });

  it('produit : montants normalisés, champs vides ignorés', () => {
    const parsed = productSchema.parse({
      name: ' Marteau ',
      categoryId: '',
      sku: ' ',
      barcode: '',
      unit: 'pièce',
      decimalsAllowed: 'on',
      salePrice: '1 250,5',
      saleCurrency: 'USD',
      purchasePrice: '',
    });
    expect(parsed).toMatchObject({
      name: 'Marteau',
      categoryId: undefined,
      sku: undefined,
      decimalsAllowed: true,
      salePrice: '1250.50',
      saleCurrency: 'USD',
      purchasePrice: undefined,
    });
  });

  it('produit : refuse un prix négatif, trop précis ou une devise inconnue', () => {
    const base = { name: 'A', unit: 'pièce', saleCurrency: 'CDF' };
    expect(productSchema.safeParse({ ...base, salePrice: '-5' }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, salePrice: '1,234' }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, saleCurrency: 'EUR' }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, categoryId: 'pas-un-uuid' }).success).toBe(false);
  });

  it('produit : la case décimales décochée vaut non', () => {
    expect(productSchema.parse({ name: 'A', unit: 'pièce', saleCurrency: 'CDF' }).decimalsAllowed).toBe(false);
  });

  it('unité de vente : quantité strictement positive, trois décimales au plus', () => {
    const base = { productId: id, label: 'Carton', currency: 'CDF' };
    expect(unitSchema.parse({ ...base, factor: '12,5' }).factor).toBe('12.5');
    expect(unitSchema.safeParse({ ...base, factor: '0' }).success).toBe(false);
    expect(unitSchema.safeParse({ ...base, factor: '1,2345' }).success).toBe(false);
    expect(unitSchema.safeParse({ ...base, factor: 'abc' }).success).toBe(false);
  });

  it('import : au moins une ligne', () => {
    expect(importSchema.safeParse([]).success).toBe(false);
  });
});
