import { z } from 'zod';
import { positiveAmount } from '@/validations/parties';

// Contrôles de saisie des dépenses. La base refait ces contrôles (droits, caisse
// ouverte pour les espèces, motif d'annulation) ; ceux-ci guident la personne.

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

const date = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined)
  .pipe(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.').optional());

export const expenseSchema = z.object({
  branchId: z.uuid(),
  categoryId: z.uuid('Choisissez la catégorie.'),
  description: z.string().trim().min(2, 'Décrivez la dépense (2 caractères au moins).').max(200, 'Texte trop long (200 caractères au plus).'),
  amount: positiveAmount,
  currency: z.enum(['CDF', 'USD'], 'Choisissez la devise.'),
  method: z.enum(['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other'], 'Choisissez le mode de paiement.'),
  spentOn: date,
});

export const cancelExpenseSchema = z.object({
  id: z.uuid(),
  reason: z.string().trim().min(3, 'Indiquez le motif (3 caractères au moins).').max(200, 'Motif trop long.'),
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Saisissez le nom.').max(60, 'Nom trop long (60 caractères au plus).'),
});
export const expenseCategoryUpdateSchema = expenseCategorySchema.extend({ id: z.uuid() });

/** Texte d'erreur pour un fichier joint, ou null s'il convient. */
export function attachmentProblem(file: File): string | null {
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Le justificatif dépasse 4 Mo.';
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return 'Justificatif : image (JPEG, PNG, WebP) ou PDF seulement.';
  return null;
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
export const attachmentExtension = (type: string) => EXTENSIONS[type] ?? 'bin';
