import { z } from 'zod';
import { parseAmount, toDecimalString } from '@/lib/money';
import { positiveQty } from '@/validations/stock';

// Contrôles de saisie des clients, fournisseurs et achats. La base refait ces
// contrôles (droits, états d'un achat, reste dû) ; ceux-ci guident la personne.

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texte trop long.')
    .optional()
    .transform((value) => value || undefined);

const email = z
  .string()
  .trim()
  .max(160, 'Adresse trop longue.')
  .optional()
  .transform((value) => value || undefined)
  .pipe(z.email('Adresse e-mail invalide.').optional());

const name = z.string().trim().min(2, 'Saisissez le nom (2 caractères au moins).').max(120, 'Nom trop long (120 caractères au plus).');

export const customerSchema = z.object({
  name,
  phone: optional(40),
  email,
  address: optional(200),
  note: optional(300),
});
export const customerUpdateSchema = customerSchema.extend({ id: z.uuid() });

export const supplierSchema = customerSchema.extend({ contactName: optional(120) });
export const supplierUpdateSchema = supplierSchema.extend({ id: z.uuid() });

/** Montant strictement positif, deux décimales, renvoyé « 1250.50 ». */
export const positiveAmount = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const minor = parseAmount(value);
    if (minor === null || minor <= 0n) {
      ctx.addIssue({ code: 'custom', message: 'Montant invalide : un nombre positif, deux décimales au plus.' });
      return z.NEVER;
    }
    return toDecimalString(minor);
  });

/** Prix d'achat unitaire : zéro permis (échantillon, don). */
const unitCost = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const minor = parseAmount(value === '' ? '0' : value);
    if (minor === null || minor < 0n) {
      ctx.addIssue({ code: 'custom', message: 'Prix invalide.' });
      return z.NEVER;
    }
    return toDecimalString(minor);
  });

const currency = z.enum(['CDF', 'USD'], 'Choisissez la devise.');

const dueDate = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined)
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').optional());

const json = <T extends z.ZodType>(schema: T, message: string) =>
  z.string().transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
  }).pipe(schema);

export const purchaseSchema = z.object({
  branchId: z.uuid(),
  supplierId: z.uuid('Choisissez le fournisseur.'),
  currency,
  status: z.enum(['draft', 'ordered']),
  supplierReference: optional(80),
  dueDate,
  note: optional(300),
  items: json(
    z.array(z.object({ productId: z.uuid(), quantity: positiveQty, unitCost })).min(1, 'Ajoutez au moins un produit.').max(300),
    'Lignes illisibles.',
  ),
});

export const purchaseStatusSchema = z.object({ id: z.uuid(), to: z.enum(['ordered', 'cancelled']) });

export const supplierPaymentSchema = z.object({
  purchaseId: z.uuid(),
  method: z.enum(['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other'], 'Choisissez le mode.'),
  currency,
  amount: positiveAmount,
  reference: optional(80),
});
