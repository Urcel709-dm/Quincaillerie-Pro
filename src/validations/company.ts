import { z } from 'zod';

// Fiche de l'entreprise : elle forme l'en-tête de tous les documents (factures, tickets, états).
// La base refait les contrôles de longueur ; ceux-ci servent à guider la personne.

const text = (max: number, message = 'Texte trop long.') =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((value) => value || undefined);

export const companySchema = z.object({
  name: z.string().trim().min(2, 'Saisissez le nom de l’entreprise (2 caractères au moins).').max(120, 'Nom trop long.'),
  legalName: text(160),
  rccm: text(60),
  nationalId: text(60),
  taxNumber: text(60),
  address: text(200),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[0-9][0-9 ()-]{5,19})?$/, 'Numéro invalide.')
    .optional()
    .transform((value) => value || undefined),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.union([z.literal(''), z.email('Adresse e-mail invalide.')]))
    .optional()
    .transform((value) => value || undefined),
  receiptFooter: text(300, 'Message trop long (300 caractères au plus).'),
});

/** Le logo, déjà réduit par l'écran : 600 Ko au plus, PNG ou JPEG. */
export const LOGO_MAX_BYTES = 600 * 1024;
export const LOGO_TYPES = ['image/png', 'image/jpeg'] as const;
