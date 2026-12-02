'use server';

// Catégories de produits. Ce fichier n'exporte que des actions (appelables
// depuis le navigateur) ; la base vérifie le droit `products.manage`. Rien ne se
// supprime : une catégorie archivée disparaît des listes, ses produits restent.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { categorySchema, categoryUpdateSchema, idSchema } from '@/validations/catalog';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';
const DUPLICATE = 'Une catégorie porte déjà ce nom.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

export async function createCategory(_: FormState, form: FormData): Promise<FormState> {
  const values = { name: String(form.get('name') ?? '') };
  const parsed = categorySchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { error } = await supabase
    .from('categories')
    .insert({ organization_id: shop.organization.id, name: parsed.data.name });
  if (error) {
    return error.code === '23505'
      ? { fields: { name: DUPLICATE }, values }
      : { error: rpcMessage(error, 'Création impossible pour le moment.'), values };
  }
  revalidatePath('/categories');
  return { success: `Catégorie « ${parsed.data.name} » créée.` };
}

export async function renameCategory(_: FormState, form: FormData): Promise<FormState> {
  const parsed = categoryUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase
    .from('categories')
    .update({ name: parsed.data.name })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) {
    return error.code === '23505'
      ? { fields: { name: DUPLICATE } }
      : { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  }
  revalidatePath('/categories');
  return { success: 'Catégorie enregistrée.' };
}

export async function archiveCategory(_: FormState, form: FormData): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Catégorie inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase
    .from('categories')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Archivage impossible pour le moment.') };
  revalidatePath('/categories');
  revalidatePath('/products');
  return { success: 'Catégorie archivée.' };
}
