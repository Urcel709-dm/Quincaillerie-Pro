'use server';

// Clients et fournisseurs. Ce fichier n'exporte que des actions ; la base vérifie
// les droits (`customers.manage`, `suppliers.manage`). Rien ne se supprime :
// archiver masque la fiche des listes, son historique reste.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { idSchema } from '@/validations/catalog';
import { customerSchema, customerUpdateSchema, supplierSchema, supplierUpdateSchema } from '@/validations/parties';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';
const NO_RIGHT = 'Vous n’avez pas le droit de modifier cette fiche.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));
const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

const CUSTOMER_FIELDS = ['name', 'phone', 'email', 'address', 'note'];
const SUPPLIER_FIELDS = [...CUSTOMER_FIELDS, 'contactName'];

export async function createCustomer(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, CUSTOMER_FIELDS);
  const parsed = customerSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('customers')
    .insert({
      organization_id: shop.organization.id,
      name: d.name,
      phone: d.phone ?? null,
      email: d.email ?? null,
      address: d.address ?? null,
      note: d.note ?? null,
    })
    .select('id')
    .single();
  if (error || !data) return { error: rpcMessage(error ?? {}, 'Création impossible pour le moment.'), values };
  revalidatePath('/customers');
  redirect(`/customers/${data.id}`);
}

export async function updateCustomer(_: FormState, form: FormData): Promise<FormState> {
  const parsed = customerUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: kept(form, CUSTOMER_FIELDS) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('customers')
    .update({ name: d.name, phone: d.phone ?? null, email: d.email ?? null, address: d.address ?? null, note: d.note ?? null })
    .eq('id', d.id)
    .eq('organization_id', shop.organization.id)
    .select('id');
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.') };
  if (!data || data.length === 0) return { error: NO_RIGHT };
  revalidatePath('/customers', 'layout');
  return { success: 'Fiche enregistrée.' };
}

async function setArchived(table: 'customers' | 'suppliers', form: FormData, archived: boolean, path: string): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Fiche inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id)
    .select('id');
  if (error) return { error: rpcMessage(error, 'Opération impossible pour le moment.') };
  if (!data || data.length === 0) return { error: NO_RIGHT };
  revalidatePath(path, 'layout');
  return { success: archived ? 'Fiche archivée.' : 'Fiche rétablie.' };
}

export async function archiveCustomer(_: FormState, form: FormData): Promise<FormState> {
  return setArchived('customers', form, form.get('restore') !== '1', '/customers');
}

export async function createSupplier(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, SUPPLIER_FIELDS);
  const parsed = supplierSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('suppliers')
    .insert({
      organization_id: shop.organization.id,
      name: d.name,
      contact_name: d.contactName ?? null,
      phone: d.phone ?? null,
      email: d.email ?? null,
      address: d.address ?? null,
      note: d.note ?? null,
    })
    .select('id')
    .single();
  if (error || !data) return { error: rpcMessage(error ?? {}, 'Création impossible pour le moment.'), values };
  revalidatePath('/suppliers');
  redirect(`/suppliers/${data.id}`);
}

export async function updateSupplier(_: FormState, form: FormData): Promise<FormState> {
  const parsed = supplierUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: kept(form, SUPPLIER_FIELDS) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('suppliers')
    .update({
      name: d.name,
      contact_name: d.contactName ?? null,
      phone: d.phone ?? null,
      email: d.email ?? null,
      address: d.address ?? null,
      note: d.note ?? null,
    })
    .eq('id', d.id)
    .eq('organization_id', shop.organization.id)
    .select('id');
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.') };
  if (!data || data.length === 0) return { error: NO_RIGHT };
  revalidatePath('/suppliers', 'layout');
  return { success: 'Fiche enregistrée.' };
}

export async function archiveSupplier(_: FormState, form: FormData): Promise<FormState> {
  return setArchived('suppliers', form, form.get('restore') !== '1', '/suppliers');
}
