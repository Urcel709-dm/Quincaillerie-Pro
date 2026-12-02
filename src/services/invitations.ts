'use server';

// Acceptation d'une invitation reçue par lien. La base vérifie que le jeton est
// valide et que l'invitation est destinée à l'adresse du compte connecté.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import type { FormState } from '@/validations/auth';
import { invitationTokenSchema } from '@/validations/organization';

export async function acceptInvitation(_: FormState, form: FormData): Promise<FormState> {
  const token = invitationTokenSchema.safeParse(form.get('token'));
  if (!token.success) return { error: 'Ce lien d’invitation n’est pas valide.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('accept_invitation', { p_token: token.data });
  if (error) return { error: rpcMessage(error, 'Impossible d’accepter l’invitation pour le moment.') };
  revalidatePath('/', 'layout');
  redirect('/dashboard');
}
