'use server';

// Employés : invitations et modification des membres. Ce fichier n'exporte que
// des actions (appelables depuis le navigateur). Les règles — qui peut inviter
// quel rôle, un propriétaire toujours présent, aucun changement de son propre
// accès — sont appliquées par les fonctions de la base.

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { readPublicEnv } from '@/lib/env';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { inviteSchema, memberUpdateSchema, revokeSchema, type InviteState } from '@/validations/organization';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

const input = (form: FormData) => ({
  ...Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')),
  branches: form.getAll('branches').filter((value): value is string => typeof value === 'string'),
});

async function origin() {
  return (await headers()).get('origin') ?? readPublicEnv().NEXT_PUBLIC_SITE_URL;
}

export async function inviteMember(_: InviteState, form: FormData): Promise<InviteState> {
  const values = { email: String(form.get('email') ?? ''), role: String(form.get('role') ?? '') };
  const parsed = inviteSchema.safeParse(input(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('invite_member', {
    p_org: shop.organization.id,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
    p_branches: parsed.data.branches,
  });
  const token = (data as { token?: unknown } | null)?.token;
  if (error || typeof token !== 'string') {
    return { error: rpcMessage(error ?? {}, 'Invitation impossible pour le moment.'), values };
  }
  revalidatePath('/employees');
  return {
    success: `Invitation créée pour ${parsed.data.email}. Envoyez-lui ce lien : il n’est affiché qu’une fois et reste valable 7 jours.`,
    link: `${await origin()}/invitation/${token}`,
  };
}

export async function revokeInvitation(_: FormState, form: FormData): Promise<FormState> {
  const parsed = revokeSchema.safeParse({ invitationId: form.get('invitationId') });
  if (!parsed.success) return { error: 'Invitation inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', parsed.data.invitationId)
    .eq('organization_id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Annulation impossible pour le moment.') };
  revalidatePath('/employees');
  return { success: 'Invitation annulée.' };
}

export async function updateMember(_: FormState, form: FormData): Promise<FormState> {
  const parsed = memberUpdateSchema.safeParse(input(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_member', {
    p_member: parsed.data.memberId,
    p_role: parsed.data.role,
    p_status: parsed.data.status,
    p_branches: parsed.data.role === 'owner' ? [] : parsed.data.branches,
  });
  if (error) return { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  revalidatePath('/employees');
  return { success: 'Employé enregistré.' };
}
