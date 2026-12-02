'use server';

// Stock : mouvements, seuils, transferts et inventaires. Ce fichier n'exporte que
// des actions (appelables depuis le navigateur). Les droits (`stock.adjust`,
// `stock.transfer`, `stock.count`…), les motifs obligatoires et le refus d'un
// stock négatif sont imposés par la base ; ici on guide et on traduit.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import {
  adjustSchema,
  advanceSchema,
  countIdSchema,
  countLineSchema,
  settingsSchema,
  startCountSchema,
  transferSchema,
} from '@/validations/stock';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

/** La personne n'agit que sur les boutiques de son entreprise qui lui sont ouvertes. */
function ownBranch(shop: NonNullable<Awaited<ReturnType<typeof shopContext>>>, branchId: string) {
  return shop.organization.branches.some((branch) => branch.id === branchId);
}

// ---------------------------------------------------------------------------
//  Recherche de produit (sélecteur des transferts et des inventaires)
// ---------------------------------------------------------------------------

export type PickedProduct = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  decimals: boolean;
  quantity: number;
};

const searchSchema = z.object({ branchId: z.uuid(), q: z.string().trim().min(1).max(80) });

export async function searchStockProducts(branchId: string, q: string): Promise<PickedProduct[]> {
  const parsed = searchSchema.safeParse({ branchId, q });
  if (!parsed.success) return [];
  const shop = await shopContext();
  if (!shop || !ownBranch(shop, parsed.data.branchId)) return [];

  const term = parsed.data.q.replace(/[,()%*\\_]/g, ' ').trim();
  if (!term) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('id, name, sku, unit, decimals_allowed')
    .eq('organization_id', shop.organization.id)
    .is('archived_at', null)
    .or(['name', 'sku', 'barcode', 'brand'].map((column) => `${column}.ilike.%${term}%`).join(','))
    .order('name')
    .limit(8);
  if (error || !data) return [];
  const rows = z
    .array(z.object({ id: z.uuid(), name: z.string(), sku: z.string().nullable(), unit: z.string(), decimals_allowed: z.boolean() }))
    .safeParse(data);
  if (!rows.success) return [];

  const stock = await supabase
    .from('branch_products')
    .select('product_id, quantity')
    .eq('branch_id', parsed.data.branchId)
    .in('product_id', rows.data.map((row) => row.id));
  const quantities = new Map<string, number>(
    (stock.data ?? []).map((row: { product_id: string; quantity: number | string }) => [row.product_id, Number(row.quantity)]),
  );
  return rows.data.map((row) => ({
    id: row.id,
    name: row.name,
    sku: row.sku,
    unit: row.unit,
    decimals: row.decimals_allowed,
    quantity: quantities.get(row.id) ?? 0,
  }));
}

// ---------------------------------------------------------------------------
//  Mouvements et seuils
// ---------------------------------------------------------------------------

export async function adjustStock(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['kind', 'quantity', 'reason']);
  const parsed = adjustSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  if (!ownBranch(shop, d.branchId)) return { error: 'Cette boutique ne vous est pas ouverte.', values };

  // Un produit vendu à l'unité n'a pas de quantité décimale.
  const supabase = await createClient();
  const product = await supabase.from('products').select('decimals_allowed').eq('id', d.productId).maybeSingle();
  if (product.error || !product.data) return { error: 'Produit introuvable.', values };
  if (!product.data.decimals_allowed && !/^\d+$/.test(d.quantity)) {
    return { fields: { quantity: 'Ce produit se compte en nombres entiers.' }, values };
  }

  const type = d.kind === 'adjustment_up' || d.kind === 'adjustment_down' ? 'adjustment' : d.kind;
  const signed = d.kind === 'adjustment_down' ? `-${d.quantity}` : d.quantity;
  const { error } = await supabase.rpc('adjust_stock', {
    p: {
      branch_id: d.branchId,
      product_id: d.productId,
      type,
      quantity: signed,
      reason: d.reason ?? null,
      allow_negative: d.allowNegative,
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) return { error: rpcMessage(error, 'Mouvement impossible pour le moment.'), values };
  revalidatePath('/inventory', 'layout');
  return { success: 'Mouvement enregistré.' };
}

export async function updateStockSettings(_: FormState, form: FormData): Promise<FormState> {
  const parsed = settingsSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const d = parsed.data;
  if (!ownBranch(shop, d.branchId)) return { error: 'Cette boutique ne vous est pas ouverte.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('branch_products')
    .update({ min_stock: d.minStock, shelf_location: d.shelf ?? null })
    .eq('branch_id', d.branchId)
    .eq('product_id', d.productId)
    .select('product_id');
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.') };
  // Sans le droit « products.manage », la base ne touche aucune ligne.
  if (!data || data.length === 0) return { error: 'Vous n’avez pas le droit de modifier ces réglages.' };
  revalidatePath('/inventory');
  return { success: 'Réglages enregistrés.' };
}

// ---------------------------------------------------------------------------
//  Transferts
// ---------------------------------------------------------------------------

export async function createTransfer(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['fromBranchId', 'toBranchId', 'note', 'items']);
  const parsed = transferSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;
  if (!ownBranch(shop, d.fromBranchId)) return { error: 'La boutique d’origine ne vous est pas ouverte.', values };

  const supabase = await createClient();
  const transferId = crypto.randomUUID();
  const { error } = await supabase.rpc('create_transfer', {
    p: {
      transfer_id: transferId,
      from_branch_id: d.fromBranchId,
      to_branch_id: d.toBranchId,
      note: d.note ?? null,
      items: d.items.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
      idempotency_key: crypto.randomUUID(),
    },
  });
  if (error) return { error: rpcMessage(error, 'Création impossible pour le moment.'), values };
  revalidatePath('/inventory/transfers');
  redirect(`/inventory/transfers/${transferId}`);
}

export async function advanceTransfer(_: FormState, form: FormData): Promise<FormState> {
  const parsed = advanceSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), error: 'Action inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const d = parsed.data;

  // Réception : quantités reçues saisies ligne par ligne (« received:<produit> »), absentes = tout reçu.
  let received: { product_id: string; quantity: string }[] | null = null;
  if (d.to === 'received') {
    const lines: { product_id: string; quantity: string }[] = [];
    for (const [name, value] of form) {
      if (!name.startsWith('received:') || typeof value !== 'string' || value.trim() === '') continue;
      const productId = z.uuid().safeParse(name.slice('received:'.length));
      const quantity = value.trim().replace(',', '.');
      if (!productId.success || !/^\d{1,11}(\.\d{1,3})?$/.test(quantity)) {
        return { error: 'Une quantité reçue est invalide.' };
      }
      lines.push({ product_id: productId.data, quantity });
    }
    received = lines.length > 0 ? lines : null;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('advance_transfer', {
    p_transfer: d.id,
    p_to: d.to,
    p_received: received,
    p_reason: d.reason ?? null,
  });
  if (error) return { error: rpcMessage(error, 'Opération impossible pour le moment.') };
  revalidatePath('/inventory', 'layout');
  return { success: 'Transfert mis à jour.' };
}

// ---------------------------------------------------------------------------
//  Inventaires physiques
// ---------------------------------------------------------------------------

export async function startCount(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['branchId', 'note']);
  const parsed = startCountSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  if (!ownBranch(shop, parsed.data.branchId)) return { error: 'Cette boutique ne vous est pas ouverte.', values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('start_stock_count', {
    p_branch: parsed.data.branchId,
    p_note: parsed.data.note ?? null,
  });
  if (error || typeof data !== 'string') return { error: rpcMessage(error ?? {}, 'Ouverture impossible pour le moment.'), values };
  revalidatePath('/inventory/counts');
  redirect(`/inventory/counts/${data}`);
}

export async function recordCountLine(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['counted']);
  const parsed = countLineSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_count_line', {
    p_count: parsed.data.countId,
    p_product: parsed.data.productId,
    p_counted: parsed.data.counted,
  });
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.'), values };
  revalidatePath(`/inventory/counts/${parsed.data.countId}`);
  return { success: 'Quantité comptée enregistrée.' };
}

export async function validateCount(_: FormState, form: FormData): Promise<FormState> {
  const parsed = countIdSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Inventaire inconnu.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('validate_stock_count', { p_count: parsed.data.countId });
  if (error) return { error: rpcMessage(error, 'Validation impossible pour le moment.') };
  revalidatePath('/inventory', 'layout');
  const n = Number(data ?? 0);
  return { success: n === 0 ? 'Inventaire validé : aucun écart.' : `Inventaire validé : ${n} écart${n > 1 ? 's' : ''} corrigé${n > 1 ? 's' : ''}.` };
}
