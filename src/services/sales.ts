'use server';

// Ventes : recherche de produits, enregistrement, paniers en attente, règlement
// d'un crédit et annulation. Ce fichier n'exporte que des actions. Les droits
// (`sales.create`, `payments.record`, `sales.price_override`, `sales.credit`…),
// le stock, le prix et le total sont vérifiés par la base, qui recalcule tout :
// l'écran propose, la base décide.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { fromDatabase, toDecimalString } from '@/lib/money';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { LIST_LIMIT, SEARCH_LIMIT } from '@/lib/sales';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { cancelSaleSchema, draftSchema, idSchema, saleSchema, salePaymentSchema } from '@/validations/sales';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

// ---------------------------------------------------------------------------
//  Recherche pour la caisse
// ---------------------------------------------------------------------------

export type SaleUnit = { id: string; label: string; factor: string; price: string | null; currency: 'CDF' | 'USD' };
export type SaleProduct = {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  decimals: boolean;
  /** Prix du catalogue (de la boutique s'il en a un), en texte décimal ; nul s'il n'y en a pas. */
  price: string | null;
  currency: 'CDF' | 'USD';
  stock: number;
  units: SaleUnit[];
};

const decimal = (value: number | string | null) => (value === null ? null : toDecimalString(fromDatabase(value)));

const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export async function searchSaleProducts(branchId: string, q: string): Promise<SaleProduct[]> {
  const parsed = z.object({ branchId: z.uuid(), q: z.string().trim().max(80) }).safeParse({ branchId, q });
  if (!parsed.success) return [];
  const shop = await shopContext();
  if (!shop || !shop.organization.branches.some((branch) => branch.id === parsed.data.branchId)) return [];

  // Sans saisie : toute la liste (menu déroulant de la caisse).
  const term = parsed.data.q.replace(/[,()%*\\_]/g, ' ').trim();
  if (parsed.data.q && !term) return [];
  const supabase = await createClient();
  let request = supabase
    .from('products')
    .select('id, name, sku, barcode, unit, decimals_allowed, sale_price, sale_currency')
    .eq('organization_id', shop.organization.id)
    .is('archived_at', null);
  if (term) request = request.or(['name', 'sku', 'barcode', 'brand'].map((column) => `${column}.ilike.%${term}%`).join(','));
  const found = await request.order('name').limit(term ? SEARCH_LIMIT : LIST_LIMIT);
  if (found.error || !found.data) return [];
  const rows = z
    .array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        sku: z.string().nullable(),
        barcode: z.string().nullable(),
        unit: z.string(),
        decimals_allowed: z.boolean(),
        sale_price: z.union([z.number(), z.string()]).nullable(),
        sale_currency: z.enum(['CDF', 'USD']),
      }),
    )
    .safeParse(found.data);
  if (!rows.success) return [];
  const ids = rows.data.map((row) => row.id);

  // Par paquets : une longue liste d'identifiants ne tient pas dans une seule adresse.
  const pages = await Promise.all(
    chunks(ids, 100).map((part) =>
      Promise.all([
        supabase
          .from('branch_products')
          .select('product_id, quantity, sale_price, sale_currency')
          .eq('branch_id', parsed.data.branchId)
          .in('product_id', part),
        supabase
          .from('product_units')
          .select('id, product_id, label, factor, sale_price, sale_currency')
          .eq('organization_id', shop.organization.id)
          .is('archived_at', null)
          .in('product_id', part)
          .order('factor'),
      ]),
    ),
  );
  const stock = { data: pages.flatMap(([page]) => page.data ?? []) };
  const units = { data: pages.flatMap(([, page]) => page.data ?? []) };
  const branchRows = new Map(
    (stock.data ?? []).map((row: { product_id: string; quantity: number | string; sale_price: number | string | null; sale_currency: 'CDF' | 'USD' | null }) => [row.product_id, row]),
  );
  const unitRows = (units.data ?? []) as {
    id: string;
    product_id: string;
    label: string;
    factor: number | string;
    sale_price: number | string | null;
    sale_currency: 'CDF' | 'USD';
  }[];

  const sorted = [...rows.data].sort((a, b) => {
    // Un code-barres ou une référence exacts passent en tête (lecteur de codes).
    const exact = (row: (typeof rows.data)[number]) => (row.barcode === parsed.data.q || row.sku === parsed.data.q ? 0 : 1);
    return exact(a) - exact(b);
  });
  return sorted.map((row) => {
    const branchRow = branchRows.get(row.id);
    const ownPrice = branchRow?.sale_price != null && branchRow.sale_currency != null;
    return {
      id: row.id,
      name: row.name,
      sku: row.sku,
      unit: row.unit,
      decimals: row.decimals_allowed,
      price: decimal(ownPrice ? (branchRow?.sale_price ?? null) : row.sale_price),
      currency: ownPrice ? (branchRow!.sale_currency as 'CDF' | 'USD') : row.sale_currency,
      stock: Number(branchRow?.quantity ?? 0),
      units: unitRows
        .filter((unit) => unit.product_id === row.id)
        .map((unit) => ({
          id: unit.id,
          label: unit.label,
          factor: String(Number(unit.factor)),
          price: decimal(unit.sale_price),
          currency: unit.sale_currency,
        })),
    };
  });
}

export type CustomerChoice = { id: string; name: string; phone: string | null };

export async function searchCustomers(q: string): Promise<CustomerChoice[]> {
  const parsed = z.string().trim().min(1).max(60).safeParse(q);
  if (!parsed.success) return [];
  const shop = await shopContext();
  if (!shop) return [];
  const term = parsed.data.replace(/[,()%*\\_]/g, ' ').trim();
  if (!term) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('customers')
    .select('id, name, phone')
    .eq('organization_id', shop.organization.id)
    .is('archived_at', null)
    .or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
    .order('name')
    .limit(8);
  if (error || !data) return [];
  const rows = z.array(z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable() })).safeParse(data);
  return rows.success ? rows.data : [];
}

// ---------------------------------------------------------------------------
//  Vente
// ---------------------------------------------------------------------------

export type SaleResult = {
  error?: string;
  fields?: Record<string, string>;
  sale?: { id: string; number: string; total: string; paid: string; balance: string; currency: 'CDF' | 'USD'; duplicate: boolean };
};

const resultSchema = z.object({
  sale_id: z.uuid(),
  number: z.string(),
  total: z.union([z.number(), z.string()]),
  paid: z.union([z.number(), z.string()]),
  balance: z.union([z.number(), z.string()]),
  currency: z.enum(['CDF', 'USD']),
  duplicate: z.boolean().optional(),
});

/**
 * Enregistre une vente. `saleId` et `idempotencyKey` sont fixés par l'écran pour
 * tout le panier : si la réponse se perd, renvoyer la même vente ne la double pas.
 */
export async function createSale(input: unknown): Promise<SaleResult> {
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Vente invalide.', fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const d = parsed.data;
  if (!shop.organization.branches.some((branch) => branch.id === d.branchId)) {
    return { error: 'Cette boutique ne vous est pas ouverte.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_sale', {
    p: {
      sale_id: d.saleId,
      idempotency_key: d.idempotencyKey,
      branch_id: d.branchId,
      currency: d.currency,
      customer_id: d.customerId ?? null,
      ...(d.customerName && !d.customerId ? { customer_name: d.customerName } : {}),
      due_date: d.dueDate ?? null,
      discount: d.discount ?? '0',
      note: d.note ?? null,
      items: d.items.map((item) => ({
        product_id: item.productId,
        unit_id: item.unitId ?? null,
        quantity: item.quantity,
        unit_price: item.unitPrice,
      })),
      payments: d.payments.map((payment) => ({
        kind: payment.kind,
        method: payment.method,
        currency: payment.currency,
        amount: payment.amount,
        reference: payment.reference ?? null,
      })),
    },
  });
  if (error) return { error: rpcMessage(error, 'La vente n’a pas pu être enregistrée. Vérifiez et réessayez.') };
  const result = resultSchema.safeParse(data);
  if (!result.success) return { error: 'Réponse inattendue du serveur. Vérifiez la liste des ventes avant de réessayer.' };

  if (d.draftId) await supabase.from('sale_drafts').delete().eq('id', d.draftId);
  revalidatePath('/sales');
  revalidatePath('/inventory', 'layout');
  revalidatePath('/cash-register');
  revalidatePath('/pos');
  const r = result.data;
  return {
    sale: {
      id: r.sale_id,
      number: r.number,
      total: String(r.total),
      paid: String(r.paid),
      balance: String(r.balance),
      currency: r.currency,
      duplicate: r.duplicate ?? false,
    },
  };
}

// ---------------------------------------------------------------------------
//  Paniers en attente (le vendeur prépare, le caissier encaisse)
// ---------------------------------------------------------------------------

export async function saveDraft(input: unknown): Promise<FormState> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Panier invalide.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  if (!shop.organization.branches.some((branch) => branch.id === parsed.data.branchId)) {
    return { error: 'Cette boutique ne vous est pas ouverte.' };
  }
  const supabase = await createClient();
  const { error } = await supabase.from('sale_drafts').insert({
    id: crypto.randomUUID(),
    organization_id: shop.organization.id,
    branch_id: parsed.data.branchId,
    label: parsed.data.label ?? null,
    payload: parsed.data.payload,
  });
  if (error) return { error: rpcMessage(error, 'Mise en attente impossible pour le moment.') };
  revalidatePath('/pos');
  return { success: 'Panier mis en attente.' };
}

export async function deleteDraft(_: FormState, form: FormData): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Panier inconnu.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const supabase = await createClient();
  const { error } = await supabase.from('sale_drafts').delete().eq('id', parsed.data.id);
  if (error) return { error: rpcMessage(error, 'Suppression impossible pour le moment.') };
  revalidatePath('/pos');
  return { success: 'Panier supprimé.' };
}

// ---------------------------------------------------------------------------
//  Règlement d'un crédit et annulation
// ---------------------------------------------------------------------------

export async function recordSalePayment(_: FormState, form: FormData): Promise<FormState> {
  const values = Object.fromEntries(['method', 'currency', 'amount', 'reference'].map((n) => [n, String(form.get(n) ?? '')]));
  // Un règlement = une clé neuve : le bouton se bloque pendant l'envoi, et plusieurs règlements partiels sont permis.
  const parsed = salePaymentSchema.safeParse({ ...text(form), idempotencyKey: crypto.randomUUID() });
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_sale_payment', {
    p: {
      sale_id: d.saleId,
      idempotency_key: d.idempotencyKey,
      payments: [{ kind: 'payment', method: d.method, currency: d.currency, amount: d.amount, reference: d.reference ?? null }],
    },
  });
  if (error) return { error: rpcMessage(error, 'Règlement impossible pour le moment.'), values };
  revalidatePath(`/sales/${d.saleId}`);
  revalidatePath('/sales');
  revalidatePath('/cash-register');
  return { success: 'Règlement enregistré.' };
}

export async function cancelSale(_: FormState, form: FormData): Promise<FormState> {
  const values = { reason: String(form.get('reason') ?? '') };
  const parsed = cancelSaleSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const d = parsed.data;

  // Les paiements déjà encaissés sont rendus dans la devise de la vente.
  const supabase = await createClient();
  const sale = await supabase.from('sales').select('currency, paid_total, status').eq('id', d.saleId).maybeSingle();
  if (sale.error || !sale.data) return { error: 'Vente introuvable.', values };
  if (sale.data.status !== 'completed') return { error: 'Cette vente est déjà annulée.', values };
  const paid = fromDatabase(sale.data.paid_total);

  const { error } = await supabase.rpc('return_sale', {
    p: {
      sale_id: d.saleId,
      kind: 'cancellation',
      reason: d.reason,
      idempotency_key: crypto.randomUUID(),
      refunds:
        paid > 0n
          ? [{ method: d.refundMethod, currency: sale.data.currency, amount: toDecimalString(paid) }]
          : [],
    },
  });
  if (error) return { error: rpcMessage(error, 'Annulation impossible pour le moment.'), values };
  revalidatePath(`/sales/${d.saleId}`);
  revalidatePath('/sales');
  revalidatePath('/inventory', 'layout');
  revalidatePath('/cash-register');
  return { success: 'Vente annulée : le stock est remis et l’argent rendu.' };
}
