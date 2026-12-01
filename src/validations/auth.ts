import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email('Adresse e-mail invalide.'));

// 72 octets : limite du hachage des mots de passe.
const password = z
  .string()
  .min(8, 'Au moins 8 caractères.')
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Mot de passe trop long.');

const confirmed = <T extends { password: string; confirm: string }>(data: T) => data.password === data.confirm;
const confirmError = { message: 'Les deux mots de passe sont différents.', path: ['confirm'] };

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Saisissez votre mot de passe.'),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Saisissez votre nom.').max(120, 'Nom trop long.'),
    companyName: z.string().trim().min(2, 'Saisissez le nom de la quincaillerie.').max(120, 'Nom trop long.'),
    phone: z
      .string()
      .trim()
      .regex(/^(\+?[0-9][0-9 ()-]{5,19})?$/, 'Numéro invalide.')
      .optional()
      .transform((value) => value || undefined),
    email,
    password,
    confirm: z.string(),
  })
  .refine(confirmed, confirmError);

export const forgotSchema = z.object({ email });

export const resetSchema = z.object({ password, confirm: z.string() }).refine(confirmed, confirmError);

export const reviewSchema = z.object({
  userId: z.uuid(),
  note: z.string().trim().max(500).optional(),
});

/** Premier message d'erreur de chaque champ, pour l'afficher sous celui-ci. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const name = String(issue.path[0] ?? '');
    if (name && !(name in fields)) fields[name] = issue.message;
  }
  return fields;
}

/** Résultat d'une action de formulaire, rendu par le formulaire. */
export type FormState = {
  error?: string;
  fields?: Record<string, string>;
  /** Valeurs à remettre dans le formulaire après une erreur. Jamais un mot de passe. */
  values?: Record<string, string>;
  /** Action réussie sans changement de page : message à afficher. */
  success?: string;
};
