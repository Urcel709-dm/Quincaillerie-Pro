import { z } from 'zod';
import { parseAmount, toDecimalString } from '@/lib/money';

// Contrôles de saisie du catalogue. La base refait ces contrôles ; ceux-ci
// guident la personne et nettoient les valeurs avant l'envoi.

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texte trop long.')
    .optional()
    .transform((value) => value || undefined);

/** Montant saisi (« 1 250,50 »), renvoyé tel que la base l'attend (« 1250.50 »). */
const amount = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const minor = parseAmount(value);
    if (minor === null) {
      ctx.addIssue({ code: 'custom', message: 'Montant invalide : chiffres, virgule ou point, deux décimales au plus.' });
      return z.NEVER;
    }
    return toDecimalString(minor);
  });

/** Quantité en unités de stock : jusqu'à trois décimales, strictement positive. */
const factor = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s/g, '').replace(',', '.'))
  .refine((value) => /^\d{1,11}(\.\d{1,3})?$/.test(value) && /[1-9]/.test(value), 'Saisissez un nombre positif (trois décimales au plus).');

const currency = z.enum(['CDF', 'USD'], 'Choisissez la devise.');

const checkbox = z
  .union([z.literal('on'), z.literal('true'), z.boolean()])
  .optional()
  .transform((value) => value === 'on' || value === 'true' || value === true);

const optionalId = z
  .string()
  .optional()
  .transform((value) => value || undefined)
  .pipe(z.uuid('Catégorie inconnue.').optional());

export const categorySchema = z.object({
  name: z.string().trim().min(1, 'Saisissez le nom.').max(80, 'Nom trop long (80 caractères au plus).'),
});

export const categoryUpdateSchema = categorySchema.extend({ id: z.uuid() });

export const productSchema = z.object({
  name: z.string().trim().min(1, 'Saisissez le nom du produit.').max(160, 'Nom trop long (160 caractères au plus).'),
  categoryId: optionalId,
  sku: text(60),
  barcode: text(64),
  brand: text(80),
  unit: z.string().trim().min(1, 'Saisissez l’unité de stock.').max(30, 'Unité trop longue.'),
  decimalsAllowed: checkbox,
  salePrice: amount,
  saleCurrency: currency,
  purchasePrice: amount,
  purchaseCurrency: currency.optional(),
});

export const productUpdateSchema = productSchema.extend({ id: z.uuid() });

export const unitSchema = z.object({
  productId: z.uuid(),
  label: z.string().trim().min(1, 'Saisissez le nom de l’unité.').max(40, 'Nom trop long.'),
  factor,
  price: amount,
  currency,
});

export const unitUpdateSchema = unitSchema.omit({ productId: true }).extend({ id: z.uuid() });

export const idSchema = z.object({ id: z.uuid() });

/** Ligne du fichier d'import, une fois nettoyée côté navigateur puis revérifiée côté serveur. */
export const importRowSchema = z.object({
  name: z.string().trim().min(1, 'Nom manquant.').max(160, 'Nom trop long.'),
  category: text(80),
  sku: text(60),
  barcode: text(64),
  brand: text(80),
  unit: z.string().trim().min(1).max(30),
  decimalsAllowed: z.boolean(),
  salePrice: amount,
  saleCurrency: currency,
  purchasePrice: amount,
  purchaseCurrency: currency,
});
export type ImportRow = z.infer<typeof importRowSchema>;

export const MAX_IMPORT_ROWS = 1000;
export const importSchema = z.array(importRowSchema).min(1, 'Aucune ligne à importer.').max(MAX_IMPORT_ROWS, `Au plus ${MAX_IMPORT_ROWS} lignes par import.`);

/** Unités de stock courantes proposées à la saisie ; n'importe quel texte reste permis. */
export const COMMON_UNITS = ['pièce', 'mètre', 'kg', 'litre', 'sac', 'carton', 'rouleau', 'boîte', 'paire', 'lot'] as const;
