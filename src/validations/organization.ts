import { z } from 'zod';
import { PERMISSIONS, ROLES } from '@/lib/permissions';
import type { FormState } from '@/validations/auth';

// Contrôles de saisie des écrans « Boutiques », « Employés » et « Paramètres ».
// La base refait ces contrôles : ceux-ci servent à guider la personne.

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'Texte trop long.')
    .optional()
    .transform((value) => value || undefined);

const phone = z
  .string()
  .trim()
  .regex(/^(\+?[0-9][0-9 ()-]{5,19})?$/, 'Numéro invalide.')
  .optional()
  .transform((value) => value || undefined);

const email = z.string().trim().toLowerCase().pipe(z.email('Adresse e-mail invalide.'));

const role = z.enum(ROLES, 'Choisissez un rôle.');
const status = z.enum(['active', 'disabled'], 'Choisissez un état.');

export const branchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, '2 à 8 lettres ou chiffres, sans espace.'),
  name: z.string().trim().min(2, 'Saisissez le nom de la boutique.').max(120, 'Nom trop long.'),
  address: text(200),
  phone,
});

export const branchUpdateSchema = branchSchema.omit({ code: true }).extend({
  id: z.uuid(),
  status,
});

/** Un propriétaire peut n'être affecté à aucune boutique ; les autres rôles, à au moins une. */
const withBranches = <T extends { role: string; branches: string[] }>(data: T) =>
  data.role === 'owner' || data.branches.length > 0;
const branchesError = { message: 'Choisissez au moins une boutique.', path: ['branches'] };

export const inviteSchema = z
  .object({ email, role, branches: z.array(z.uuid()) })
  .refine(withBranches, branchesError);

export const memberUpdateSchema = z
  .object({ memberId: z.uuid(), role, status, branches: z.array(z.uuid()) })
  .refine(withBranches, branchesError);

export const revokeSchema = z.object({ invitationId: z.uuid() });

/** Le jeton d'invitation : deux identifiants sans tirets collés (64 caractères hexadécimaux). */
export const invitationTokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const rolePermissionSchema = z.object({
  role: z.enum(['manager', 'cashier', 'seller']),
  permission: z.enum(PERMISSIONS),
  allowed: z.boolean(),
});

/** Résultat de l'envoi d'une invitation : le lien n'est montré qu'une fois, à qui invite. */
export type InviteState = FormState & { link?: string };
