import { z } from 'zod';

/** Vrai si la clé donne tous les droits et ne doit jamais atteindre le navigateur. */
export function isSecretSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const payload = key.split('.')[1];
  if (!payload) return false;
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return (JSON.parse(json) as { role?: unknown }).role === 'service_role';
  } catch {
    return false;
  }
}

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(20)
    .refine((key) => !isSecretSupabaseKey(key), 'clé secrète : utiliser la clé publique « anon »'),
  NEXT_PUBLIC_SITE_URL: z.url().default('http://localhost:3000'),
});

export type PublicEnv = z.infer<typeof publicSchema>;

/**
 * Lecture à la demande : la compilation réussit sans projet Supabase, et l'erreur
 * est explicite au premier usage. Les variables sont citées en toutes lettres
 * pour que Next.js puisse les intégrer au code du navigateur.
 */
export function readPublicEnv(
  source: Record<string, string | undefined> = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  },
): PublicEnv {
  // Une variable présente mais vide (fichier .env.example copié) vaut absente.
  // Un espace, un retour à la ligne, des guillemets ou une barre finale (erreurs
  // fréquentes en collant une valeur dans Vercel) rendraient l'adresse injoignable.
  const clean = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2').trim().replace(/\/+$/, '');
  const defined = Object.fromEntries(
    Object.entries(source)
      .map(([name, value]) => [name, value === undefined ? value : clean(value)] as const)
      .filter(([, value]) => value),
  );
  const result = publicSchema.safeParse(defined);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join('.')} (${i.message})`).join(', ');
    throw new Error(`Configuration Supabase incomplète ou invalide : ${details}. Voir .env.example.`);
  }
  return result.data;
}
