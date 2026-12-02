'use server';

// Achats de marchandises. Ce fichier n'exporte que des actions ; la base vérifie
// les droits (`purchases.manage`, `purchases.receive`, `supplier_payments.record`),
// les états d'un achat et le reste dû. Le stock n'augmente qu'à la réception.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { purchaseSchema, purchaseStatusSchema, supplierPaymentSchema } from '@/validations/parties';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));
const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

export async function createPurchase(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['supplierId', 'currency', 'status', 'supplierReference', 'dueDate', 'note', 'items']);
  const parsed = purchaseSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  if (!shop.organization.branches.some((branch) => branch.id === d.branchId)) {
    return { error: 'Cette boutique ne vous est pas ouverte.', values };
  }

  const supabase = await createClient();
  const purchaseId = crypto.randomUUID();
  const { error } = await supabase.rpc('create_purchase', {
    p: {
      purchase_id: purchaseId,
      branch_id: d.branchId,
      supplier_id: d.supplierId,
      currency: d.currency,
      status: d.status,
      supplier_reference: d.supplierReference ?? null,
      due_date: d.dueDate ?? null,
      note: d.note ?? null,
      items: d.items.map((item) => ({ product_id: item.productId, quantity: item.quantity, unit_cost: item.unitCost })),
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) return { error: rpcMessage(error, 'Création impossible pour le moment.'), values };
  revalidatePath('/purchases');
  redirect(`/purchases/${purchaseId}`);
}

export async function setPurchaseStatus(_: FormState, form: FormData): Promise<FormState> {
  const parsed = purchaseStatusSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Action inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_purchase_status', { p_purchase: parsed.data.id, p_status: parsed.data.to });
  if (error) return { error: rpcMessage(error, 'Opération impossible pour le moment.') };
  revalidatePath('/purchases', 'layout');
  return { success: parsed.data.to === 'ordered' ? 'Achat commandé.' : 'Achat annulé.' };
}

export async function receivePurchase(_: FormState, form: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(form.get('id'));
  if (!id.success) return { error: 'Achat inconnu.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  // Quantités reçues saisies ligne par ligne (« received:<ligne> ») ; les cases vides ou à zéro sont ignorées.
  const items: { item_id: string; quantity: string }[] = [];
  for (const [name, value] of form) {
    if (!name.startsWith('received:') || typeof value !== 'string' || value.trim() === '') continue;
    const itemId = z.uuid().safeParse(name.slice('received:'.length));
    const quantity = value.trim().replace(/\s/g, '').replace(',', '.');
    if (!itemId.success || !/^\d{1,11}(\.\d{1,3})?$/.test(quantity)) return { error: 'Une quantité reçue est invalide.' };
    if (!/[1-9]/.test(quantity)) continue;
    items.push({ item_id: itemId.data, quantity });
  }
  if (items.length === 0) return { error: 'Saisissez au moins une quantité reçue.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('receive_purchase', {
    p: { purchase_id: id.data, items, idempotency_key: crypto.randomUUID() },
  });
  if (error) return { error: rpcMessage(error, 'Réception impossible pour le moment.') };
  revalidatePath('/purchases', 'layout');
  revalidatePath('/inventory', 'layout');
  return { success: 'Réception enregistrée : le stock a augmenté.' };
}

export async function recordSupplierPayment(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['method', 'currency', 'amount', 'reference']);
  const parsed = supplierPaymentSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_supplier_payment', {
    p: {
      purchase_id: d.purchaseId,
      method: d.method,
      currency: d.currency,
      amount: d.amount,
      reference: d.reference ?? null,
      // Généré à chaque envoi : deux règlements partiels successifs ne se confondent pas.
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) return { error: rpcMessage(error, 'Règlement impossible pour le moment.'), values };
  revalidatePath('/purchases', 'layout');
  revalidatePath('/cash-register');
  return { success: 'Règlement enregistré.' };
}
