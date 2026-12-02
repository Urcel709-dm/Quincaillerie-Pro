'use server';

// Actions des formulaires de connexion. Ce fichier n'exporte que des actions :
// tout ce qui s'y trouve peut être appelé depuis le navigateur.

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resetMessage, signInMessage, signUpMessage } from '@/lib/auth-errors';
import { readPublicEnv } from '@/lib/env';
import { safeNext } from '@/lib/route-access';
import { createClient } from '@/lib/supabase/server';
import { fieldErrors, forgotSchema, loginSchema, registerSchema, resetSchema, type FormState } from '@/validations/auth';

const NOT_CONFIGURED = 'La connexion n’est pas encore configurée sur ce site (projet Supabase manquant).';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

/** Valeurs à remettre dans le formulaire : les champs nommés, jamais un mot de passe. */
const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

/** Adresse du site, pour les liens envoyés par e-mail. Supabase vérifie qu'elle est autorisée. */
async function siteOrigin() {
  const origin = (await headers()).get('origin');
  return origin ?? readPublicEnv().NEXT_PUBLIC_SITE_URL;
}

async function client() {
  try {
    readPublicEnv();
  } catch {
    return null;
  }
  return createClient();
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['email']);
  const parsed = loginSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const supabase = await client();
  if (!supabase) return { error: NOT_CONFIGURED, values };

  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: signInMessage(error), values };
  // La destination exacte (écran, attente de validation…) est choisie par la mise en page.
  redirect(safeNext(form.get('next')) ?? '/dashboard');
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['fullName', 'companyName', 'phone', 'email']);
  const parsed = registerSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const supabase = await client();
  if (!supabase) return { error: NOT_CONFIGURED, values };

  const { fullName, companyName, phone, email, password } = parsed.data;
  // Une personne invitée revient sur son lien d'invitation, pas sur « en attente ».
  const next = safeNext(form.get('next')) ?? '/pending';
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, company_name: companyName, phone },
      emailRedirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) return { error: signUpMessage(error), values };
  // Avec la confirmation d'adresse activée, aucune session n'est ouverte avant le clic sur le lien.
  if (data.session) redirect(next);
  return {
    success: 'Demande envoyée. Ouvrez le message que nous venons de vous envoyer pour confirmer votre adresse ; un administrateur validera ensuite votre entreprise.',
  };
}

export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['email']);
  const parsed = forgotSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const supabase = await client();
  if (!supabase) return { error: NOT_CONFIGURED, values };

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${await siteOrigin()}/auth/callback?next=/reset-password`,
  });
  const problem = error ? resetMessage(error) : null;
  if (problem) return { error: problem, values };
  return { success: 'Si cette adresse est connue, un message avec un lien de réinitialisation vient d’être envoyé.' };
}

export async function updatePassword(_: FormState, form: FormData): Promise<FormState> {
  const parsed = resetSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const supabase = await client();
  if (!supabase) return { error: NOT_CONFIGURED };

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return {
      error: error.code === 'same_password'
        ? 'Choisissez un mot de passe différent de l’ancien.'
        : error.code === 'weak_password' ? 'Mot de passe trop faible.' : 'Le lien a expiré. Demandez-en un nouveau.',
    };
  }
  redirect('/dashboard');
}

export async function signOut(): Promise<void> {
  const supabase = await client();
  // Même en cas d'échec réseau, la personne repart vers l'écran de connexion.
  await supabase?.auth.signOut().catch(() => undefined);
  redirect('/login');
}
