'use server';

// Boutiques : création et modification. Ce fichier n'exporte que des actions
// (appelables depuis le navigateur) ; la base vérifie le droit `branches.manage`.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { branchSchema, branchUpdateSchema } from '@/validations/organization';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

export async function createBranch(_: FormState, form: FormData): Promise<FormState> {
  const values = Object.fromEntries(['code', 'name', 'address', 'phone'].map((n) => [n, String(form.get(n) ?? '')]));
  const parsed = branchSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { error } = await supabase.from('branches').insert({
    organization_id: shop.organization.id,
    code: parsed.data.code,
    name: parsed.data.name,
    address: parsed.data.address ?? null,
    phone: parsed.data.phone ?? null,
  });
  if (error) {
    return {
      error: error.code === '23505'
        ? undefined
        : rpcMessage(error, 'Création impossible pour le moment.'),
      fields: error.code === '23505' ? { code: 'Ce code est déjà utilisé par une autre boutique.' } : undefined,
      values,
    };
  }
  revalidatePath('/branches');
  return { success: `Boutique « ${parsed.data.name} » créée.` };
}

export async function updateBranch(_: FormState, form: FormData): Promise<FormState> {
  const parsed = branchUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  // Une entreprise garde toujours une boutique en service.
  if (parsed.data.status === 'disabled') {
    const { count, error } = await supabase
      .from('branches')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', shop.organization.id)
      .eq('status', 'active')
      .neq('id', parsed.data.id);
    if (error) return { error: 'Modification impossible pour le moment.' };
    if (!count) return { error: 'Gardez au moins une boutique en service.' };
  }

  const { error } = await supabase
    .from('branches')
    .update({
      name: parsed.data.name,
      address: parsed.data.address ?? null,
      phone: parsed.data.phone ?? null,
      status: parsed.data.status,
    })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  revalidatePath('/branches');
  return { success: 'Boutique enregistrée.' };
}
