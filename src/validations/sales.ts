import { z } from 'zod';
import { parseAmount, toDecimalString } from '@/lib/money';

// Contrôles de saisie des ventes et de la caisse. La base refait tous les
// contrôles (droits, prix, stock, caisse ouverte, total) ; ceux-ci guident la
// personne et nettoient les valeurs avant l'envoi.

const money = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const minor = parseAmount(value);
    if (minor === null) {
      ctx.addIssue({ code: 'custom', message: 'Montant invalide : chiffres, virgule ou point, deux décimales au plus.' });
      return z.NEVER;
    }
    return toDecimalString(minor);
  });

const positiveMoney = money.refine((value) => /[1-9]/.test(value), 'Le montant doit être supérieur à zéro.');

const optionalMoney = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const minor = parseAmount(value);
    if (minor === null) {
      ctx.addIssue({ code: 'custom', message: 'Montant invalide.' });
      return z.NEVER;
    }
    return toDecimalString(minor);
  });

const quantity = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s/g, '').replace(',', '.'))
  .refine((value) => /^\d{1,11}(\.\d{1,3})?$/.test(value) && /[1-9]/.test(value), 'Quantité invalide.');

const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texte trop long.')
    .optional()
    .transform((value) => value || undefined);

export const currencySchema = z.enum(['CDF', 'USD'], 'Choisissez la devise.');
export const methodSchema = z.enum(['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other']);

const paymentLine = z.object({
  kind: z.enum(['payment', 'change']),
  method: methodSchema,
  currency: currencySchema,
  amount: positiveMoney,
  reference: note(80),
});

const saleLine = z.object({
  productId: z.uuid(),
  unitId: z.uuid().optional(),
  quantity,
  unitPrice: money,
});

export const saleSchema = z.object({
  saleId: z.uuid(),
  idempotencyKey: z.uuid(),
  draftId: z.uuid().optional(),
  branchId: z.uuid(),
  currency: currencySchema,
  customerId: z.uuid().optional(),
  /** Nom libre pour la facture, sans fiche client. */
  customerName: note(120),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.')
    .optional(),
  discount: optionalMoney,
  note: note(200),
  items: z.array(saleLine).min(1, 'Le panier est vide.').max(200, 'Au plus 200 lignes par vente.'),
  payments: z.array(paymentLine).max(10, 'Au plus 10 paiements.'),
});
export type SaleInput = z.input<typeof saleSchema>;

export const draftSchema = z.object({
  branchId: z.uuid(),
  label: note(80),
  payload: z.object({
    currency: currencySchema,
    customerName: note(120),
    lines: z
      .array(
        z.object({
          productId: z.uuid(),
          unitId: z.uuid().optional(),
          name: z.string().max(160),
          unitLabel: z.string().max(40),
          quantity: z.string().max(20),
          unitPrice: z.string().max(30),
        }),
      )
      .min(1, 'Le panier est vide.')
      .max(200),
  }),
});

export const idSchema = z.object({ id: z.uuid() });

export const salePaymentSchema = z.object({
  saleId: z.uuid(),
  idempotencyKey: z.uuid(),
  method: methodSchema,
  currency: currencySchema,
  amount: positiveMoney,
  reference: note(80),
});

export const cancelSaleSchema = z.object({
  saleId: z.uuid(),
  reason: z.string().trim().min(3, 'Indiquez le motif (3 caractères au moins).').max(200, 'Motif trop long.'),
  refundMethod: methodSchema,
});

// --- Caisse ---------------------------------------------------------------

export const openCashSchema = z.object({
  branchId: z.uuid('Choisissez la boutique.'),
  currency: currencySchema,
  opening: z
    .string()
    .trim()
    .transform((value, ctx) => {
      const minor = parseAmount(value || '0');
      if (minor === null) {
        ctx.addIssue({ code: 'custom', message: 'Montant invalide.' });
        return z.NEVER;
      }
      return toDecimalString(minor);
    }),
  label: z
    .string()
    .trim()
    .max(40, 'Nom trop long.')
    .optional()
    .transform((value) => value || 'Principale'),
});

export const cashMovementSchema = z.object({
  sessionId: z.uuid(),
  direction: z.enum(['in', 'out'], 'Choisissez le sens.'),
  amount: positiveMoney,
  description: z.string().trim().min(3, 'Indiquez le motif (3 caractères au moins).').max(200, 'Motif trop long.'),
});

export const closeCashSchema = z.object({
  sessionId: z.uuid(),
  counted: money,
  note: note(200),
});

export const rateSchema = z.object({
  rate: z
    .string()
    .trim()
    .transform((value) => value.replace(/\s/g, '').replace(',', '.'))
    .refine((value) => /^\d{1,12}(\.\d{1,6})?$/.test(value) && /[1-9]/.test(value), 'Taux invalide : un nombre positif, six décimales au plus.'),
  note: note(120),
});
