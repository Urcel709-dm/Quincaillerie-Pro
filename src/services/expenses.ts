'use server';

// Dépenses et catégories de dépenses. Ce fichier n'exporte que des actions ; la
// base vérifie les droits (`expenses.create`, `expenses.cancel`, `settings.manage`)
// et, pour les espèces, qu'une caisse est ouverte dans la devise. Une dépense ne
// se supprime pas : elle s'annule avec un motif, et la caisse est recréditée.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { idSchema } from '@/validations/catalog';
import {
  attachmentExtension,
  attachmentProblem,
  cancelExpenseSchema,
  expenseCategorySchema,
  expenseCategoryUpdateSchema,
  expenseSchema,
} from '@/validations/expenses';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';
const DUPLICATE = 'Une catégorie porte déjà ce nom.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));
const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

export async function createExpense(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['categoryId', 'description', 'amount', 'currency', 'method', 'spentOn']);
  const parsed = expenseSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  if (!shop.organization.branches.some((branch) => branch.id === d.branchId)) {
    return { error: 'Cette boutique ne vous est pas ouverte.', values };
  }

  const file = form.get('attachment');
  const attachment = file instanceof File && file.size > 0 ? file : null;
  if (attachment) {
    const problem = attachmentProblem(attachment);
    if (problem) return { fields: { attachment: problem }, values };
  }

  const supabase = await createClient();
  const expenseId = crypto.randomUUID();
  let attachmentPath: string | null = null;
  if (attachment) {
    // Premier dossier du chemin = l'entreprise (règle du stockage).
    attachmentPath = `${shop.organization.id}/${expenseId}.${attachmentExtension(attachment.type)}`;
    const upload = await supabase.storage
      .from('expense-attachments')
      .upload(attachmentPath, attachment, { contentType: attachment.type, upsert: false });
    if (upload.error) return { error: 'Le justificatif n’a pas pu être enregistré. Réessayez.', values };
  }

  const { error } = await supabase.rpc('create_expense', {
    p: {
      expense_id: expenseId,
      branch_id: d.branchId,
      category_id: d.categoryId,
      description: d.description,
      amount: d.amount,
      currency: d.currency,
      method: d.method,
      spent_on: d.spentOn ?? null,
      attachment_path: attachmentPath,
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) {
    // La dépense n'existe pas : le justificatif envoyé n'a plus de raison d'être.
    if (attachmentPath) await supabase.storage.from('expense-attachments').remove([attachmentPath]);
    return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.'), values };
  }
  revalidatePath('/expenses');
  revalidatePath('/cash-register');
  return { success: 'Dépense enregistrée.' };
}

export async function cancelExpense(_: FormState, form: FormData): Promise<FormState> {
  const parsed = cancelExpenseSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_expense', { p_expense: parsed.data.id, p_reason: parsed.data.reason });
  if (error) return { error: rpcMessage(error, 'Annulation impossible pour le moment.') };
  revalidatePath('/expenses');
  revalidatePath('/cash-register');
  return { success: 'Dépense annulée.' };
}

export async function createExpenseCategory(_: FormState, form: FormData): Promise<FormState> {
  const values = { name: String(form.get('name') ?? '') };
  const parsed = expenseCategorySchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const supabase = await createClient();
  const { error } = await supabase
    .from('expense_categories')
    .insert({ organization_id: shop.organization.id, name: parsed.data.name });
  if (error) {
    return error.code === '23505'
      ? { fields: { name: DUPLICATE }, values }
      : { error: rpcMessage(error, 'Création impossible pour le moment.'), values };
  }
  revalidatePath('/expenses');
  return { success: `Catégorie « ${parsed.data.name} » créée.` };
}

export async function renameExpenseCategory(_: FormState, form: FormData): Promise<FormState> {
  const parsed = expenseCategoryUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .update({ name: parsed.data.name })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id)
    .select('id');
  if (error) {
    return error.code === '23505'
      ? { fields: { name: DUPLICATE } }
      : { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  }
  if (!data || data.length === 0) return { error: 'Vous n’avez pas le droit de modifier les catégories.' };
  revalidatePath('/expenses');
  return { success: 'Catégorie enregistrée.' };
}

export async function archiveExpenseCategory(_: FormState, form: FormData): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Catégorie inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id)
    .select('id');
  if (error) return { error: rpcMessage(error, 'Archivage impossible pour le moment.') };
  if (!data || data.length === 0) return { error: 'Vous n’avez pas le droit de modifier les catégories.' };
  revalidatePath('/expenses');
  return { success: 'Catégorie archivée.' };
}
