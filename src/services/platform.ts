'use server';

// Administration de la plateforme : traitement des demandes d'inscription.
// Ce fichier n'exporte que des actions (appelables depuis le navigateur) ; la
// base refuse de toute façon quiconque n'est pas administrateur.

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fieldErrors, reviewSchema, type FormState } from '@/validations/auth';

async function review(form: FormData, approve: boolean): Promise<FormState> {
  const parsed = reviewSchema.safeParse({ userId: form.get('userId'), note: form.get('note') || undefined });
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  if (!approve && (parsed.data.note?.length ?? 0) < 3) {
    return { fields: { note: 'Indiquez le motif du refus.' } };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('platform_review_registration', {
    p_user: parsed.data.userId,
    p_approve: approve,
    p_note: parsed.data.note ?? null,
  });
  if (error) {
    return {
      error: error.code === '42501'
        ? 'Action réservée à l’administrateur de la plateforme.'
        : error.code === 'QP010' ? 'Cette demande a déjà été traitée.' : 'Opération impossible pour le moment.',
    };
  }
  revalidatePath('/platform-admin');
  return { success: approve ? 'Entreprise créée et compte activé.' : 'Demande refusée.' };
}

export async function approveRegistration(_: FormState, form: FormData): Promise<FormState> {
  return review(form, true);
}

export async function rejectRegistration(_: FormState, form: FormData): Promise<FormState> {
  return review(form, false);
}
