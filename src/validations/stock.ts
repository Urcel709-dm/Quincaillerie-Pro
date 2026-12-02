import { z } from 'zod';

// Contrôles de saisie du stock. La base refait ces contrôles (droits, motifs,
// stock insuffisant) ; ceux-ci guident la personne avant l'envoi.

const qtyText = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s/g, '').replace(',', '.'))
  .refine((value) => /^\d{1,11}(\.\d{1,3})?$/.test(value), 'Saisissez un nombre (trois décimales au plus).');

/** Quantité strictement positive. */
export const positiveQty = qtyText.refine((value) => /[1-9]/.test(value), 'La quantité doit être supérieure à zéro.');

/** Quantité pouvant valoir zéro (seuil, comptage). */
export const zeroOrMoreQty = qtyText;

const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texte trop long.')
    .optional()
    .transform((value) => value || undefined);

const checkbox = z
  .union([z.literal('on'), z.literal('true'), z.boolean()])
  .optional()
  .transform((value) => value === 'on' || value === 'true' || value === true);

export const ADJUST_KINDS = ['initial', 'entry', 'exit', 'loss', 'damaged', 'adjustment_up', 'adjustment_down'] as const;

export const ADJUST_LABELS: Record<(typeof ADJUST_KINDS)[number], string> = {
  initial: 'Stock de départ',
  entry: 'Entrée',
  exit: 'Sortie',
  loss: 'Perte',
  damaged: 'Casse',
  adjustment_up: 'Correction en plus',
  adjustment_down: 'Correction en moins',
};

export const adjustSchema = z
  .object({
    branchId: z.uuid(),
    productId: z.uuid(),
    kind: z.enum(ADJUST_KINDS, 'Choisissez le type de mouvement.'),
    quantity: positiveQty,
    reason: note(200),
    allowNegative: checkbox,
  })
  .refine((value) => ['initial', 'entry'].includes(value.kind) || (value.reason?.length ?? 0) >= 3, {
    path: ['reason'],
    message: 'Indiquez le motif (3 caractères au moins).',
  });

export const settingsSchema = z.object({
  branchId: z.uuid(),
  productId: z.uuid(),
  minStock: zeroOrMoreQty,
  shelf: note(60),
});

const transferItems = z
  .string()
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Liste de produits illisible.' });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(z.object({ productId: z.uuid(), quantity: positiveQty }))
      .min(1, 'Ajoutez au moins un produit.')
      .max(200, 'Au plus 200 produits par transfert.'),
  );

export const transferSchema = z
  .object({
    fromBranchId: z.uuid('Choisissez la boutique d’origine.'),
    toBranchId: z.uuid('Choisissez la boutique de destination.'),
    note: note(200),
    items: transferItems,
  })
  .refine((value) => value.fromBranchId !== value.toBranchId, {
    path: ['toBranchId'],
    message: 'La destination doit être une autre boutique.',
  })
  .refine((value) => new Set(value.items.map((item) => item.productId)).size === value.items.length, {
    path: ['items'],
    message: 'Un produit ne peut figurer qu’une fois.',
  });

export const advanceSchema = z.object({
  id: z.uuid(),
  to: z.enum(['prepared', 'shipped', 'received', 'cancelled']),
  reason: note(200),
});

export const startCountSchema = z.object({ branchId: z.uuid('Choisissez la boutique.'), note: note(200) });

export const countLineSchema = z.object({ countId: z.uuid(), productId: z.uuid(), counted: zeroOrMoreQty });

export const countIdSchema = z.object({ countId: z.uuid() });
