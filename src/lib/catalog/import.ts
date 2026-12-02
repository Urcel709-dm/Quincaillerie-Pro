// Préparation de l'import initial du catalogue : lecture des colonnes d'un
// tableau, contrôle de chaque ligne et repérage des doublons dans le fichier.
// Ne touche à aucune donnée : le résultat sert d'aperçu avant l'envoi.

import { csvCell } from '@/lib/catalog/csv';
import { importRowSchema, MAX_IMPORT_ROWS, type ImportRow } from '@/validations/catalog';

type Field =
  | 'name' | 'category' | 'sku' | 'barcode' | 'brand' | 'unit' | 'decimals'
  | 'price' | 'currency' | 'cost' | 'costCurrency';

// Noms de colonnes acceptés, une fois sans accents ni majuscules.
const ALIASES: Record<string, Field> = {
  nom: 'name', produit: 'name', designation: 'name', libelle: 'name', name: 'name',
  categorie: 'category', category: 'category', famille: 'category',
  sku: 'sku', reference: 'sku', ref: 'sku', code_article: 'sku',
  code_barres: 'barcode', code_barre: 'barcode', codebarres: 'barcode', ean: 'barcode', barcode: 'barcode', gtin: 'barcode',
  marque: 'brand', brand: 'brand',
  unite: 'unit', unit: 'unit',
  decimales: 'decimals', decimal: 'decimals', vente_decimale: 'decimals',
  prix_vente: 'price', prix: 'price', price: 'price', pv: 'price',
  devise: 'currency', monnaie: 'currency', devise_vente: 'currency', currency: 'currency',
  prix_achat: 'cost', cout: 'cost', cost: 'cost', pa: 'cost',
  devise_achat: 'costCurrency', monnaie_achat: 'costCurrency',
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const YES = new Set(['oui', 'o', 'yes', 'y', 'true', '1', 'x', 'vrai']);
const NO = new Set(['', 'non', 'n', 'no', 'false', '0', 'faux']);

function toCurrency(value: string): 'CDF' | 'USD' | null {
  const key = normalize(value);
  if (['', 'cdf', 'fc', 'fr', 'franc', 'francs'].includes(key)) return 'CDF';
  if (['usd', 'dollar', 'dollars', 'us'].includes(key) || value.trim() === '$') return 'USD';
  return null;
}

export type ImportProblem = { line: number; message: string };
export type ImportPreview = {
  rows: { line: number; row: ImportRow }[];
  problems: ImportProblem[];
  /** Colonnes reconnues dans le fichier, pour que la personne voie ce qui a été compris. */
  columns: string[];
};

/**
 * `table` : la première ligne donne les noms de colonnes. Les numéros de ligne
 * rendus sont ceux du tableur (la ligne 1 est l'en-tête).
 */
export function previewImport(table: string[][]): ImportPreview {
  const [header = [], ...body] = table;
  const index = new Map<Field, number>();
  header.forEach((title, position) => {
    const field = ALIASES[normalize(title)];
    if (field && !index.has(field)) index.set(field, position);
  });

  const columns = [...index.keys()].map((field) => header[index.get(field) ?? 0] ?? field);
  if (!index.has('name')) {
    return {
      rows: [],
      columns,
      problems: [{ line: 1, message: 'Colonne « nom » introuvable. Utilisez le modèle proposé.' }],
    };
  }
  if (body.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      columns,
      problems: [{ line: 1, message: `Au plus ${MAX_IMPORT_ROWS} lignes par import (le fichier en contient ${body.length}).` }],
    };
  }

  const cell = (line: string[], field: Field) => (line[index.get(field) ?? -1] ?? '').trim();
  const rows: ImportPreview['rows'] = [];
  const problems: ImportProblem[] = [];
  const seen = new Map<string, number>();

  body.forEach((line, offset) => {
    const lineNumber = offset + 2;
    const fail = (message: string) => problems.push({ line: lineNumber, message });

    const currency = toCurrency(cell(line, 'currency'));
    const costCurrency = toCurrency(cell(line, 'costCurrency')) ?? currency;
    const decimals = normalize(cell(line, 'decimals'));
    if (!currency) return fail('Devise inconnue : écrivez CDF ou USD.');
    if (!costCurrency) return fail('Devise d’achat inconnue : écrivez CDF ou USD.');
    if (!YES.has(decimals) && !NO.has(decimals)) return fail('« décimales » : écrivez oui ou non.');

    const parsed = importRowSchema.safeParse({
      name: cell(line, 'name'),
      category: cell(line, 'category'),
      sku: cell(line, 'sku'),
      barcode: cell(line, 'barcode'),
      brand: cell(line, 'brand'),
      unit: cell(line, 'unit') || 'pièce',
      decimalsAllowed: YES.has(decimals),
      salePrice: cell(line, 'price'),
      saleCurrency: currency,
      purchasePrice: cell(line, 'cost'),
      purchaseCurrency: costCurrency,
    });
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Ligne invalide.');

    // Doublons dans le fichier : la base refuse deux produits avec le même code.
    for (const key of [
      parsed.data.sku ? `sku:${parsed.data.sku.toLowerCase()}` : null,
      parsed.data.barcode ? `barcode:${parsed.data.barcode}` : null,
    ]) {
      if (!key) continue;
      const first = seen.get(key);
      if (first) return fail(`Même ${key.startsWith('sku') ? 'référence' : 'code-barres'} que la ligne ${first}.`);
      seen.set(key, lineNumber);
    }
    rows.push({ line: lineNumber, row: parsed.data });
  });

  return { rows, problems, columns };
}

/** Fichier modèle : en-têtes et deux lignes d'exemple, à remplacer. */
export function importTemplate(): string {
  const header = ['nom', 'categorie', 'reference', 'code_barres', 'marque', 'unite', 'decimales', 'prix_vente', 'devise', 'prix_achat', 'devise_achat'];
  const examples = [
    ['Ciment CPJ 42,5 (sac de 50 kg)', 'Ciment et béton', 'CIM-425', '', 'Cimenterie', 'sac', 'non', '28000', 'CDF', '24000', 'CDF'],
    ['Câble électrique 2,5 mm²', 'Électricité', 'CAB-25', '', '', 'mètre', 'oui', '1,20', 'USD', '0,90', 'USD'],
  ];
  return [header, ...examples].map((line) => line.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
