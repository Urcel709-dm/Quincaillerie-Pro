'use server';

// Caisse et taux de change : actions appelables depuis le navigateur. La base
// impose les droits (`cash.operate`, `cash.movements`, `exchange_rates.manage`)
// et les règles : une seule caisse ouverte par boutique et devise, écart de
// clôture expliqué, écritures jamais modifiées.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { cashMovementSchema, closeCashSchema, openCashSchema, rateSchema } from '@/validations/sales';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

export async function openCash(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['currency', 'opening', 'label']);
  const parsed = openCashSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  if (!shop.organization.branches.some((branch) => branch.id === d.branchId)) {
    return { error: 'Cette boutique ne vous est pas ouverte.', values };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('open_cash_session', {
    p_branch: d.branchId,
    p_currency: d.currency,
    p_opening: d.opening,
    p_label: d.label,
    p_id: crypto.randomUUID(),
  });
  if (error) return { error: rpcMessage(error, 'Ouverture impossible pour le moment.'), values };
  revalidatePath('/cash-register');
  revalidatePath('/pos');
  return { success: `Caisse ${d.currency} ouverte.` };
}

export async function recordCashMovement(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['direction', 'amount', 'description']);
  const parsed = cashMovementSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_cash_movement', {
    p: {
      session_id: parsed.data.sessionId,
      direction: parsed.data.direction,
      amount: parsed.data.amount,
      description: parsed.data.description,
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) return { error: rpcMessage(error, 'Opération impossible pour le moment.'), values };
  revalidatePath('/cash-register');
  return { success: 'Mouvement de caisse enregistré.' };
}

export async function closeCash(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['counted', 'note']);
  const parsed = closeCashSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('close_cash_session', {
    p_session: parsed.data.sessionId,
    p_counted: parsed.data.counted,
    p_note: parsed.data.note ?? null,
  });
  if (error) return { error: rpcMessage(error, 'Clôture impossible pour le moment.'), values };
  revalidatePath('/cash-register');
  revalidatePath('/pos');
  const difference = Number((data as { difference?: number | string } | null)?.difference ?? 0);
  return {
    success:
      difference === 0 ? 'Caisse clôturée : aucun écart.' : `Caisse clôturée avec un écart de ${difference > 0 ? '+' : ''}${difference}.`,
  };
}

/** Nouveau taux : il s'ajoute à l'historique, un taux enregistré ne se modifie jamais. */
export async function addExchangeRate(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['rate', 'note']);
  const parsed = rateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { error } = await supabase.from('exchange_rates').insert({
    organization_id: shop.organization.id,
    cdf_per_usd: parsed.data.rate,
    note: parsed.data.note ?? null,
  });
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.'), values };
  revalidatePath('/settings');
  revalidatePath('/pos');
  return { success: 'Taux enregistré.' };
}
