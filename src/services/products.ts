'use server';

// Produits, prix et unités de vente. Ce fichier n'exporte que des actions
// (appelables depuis le navigateur). La base impose les droits : `products.manage`
// pour le catalogue, `prices.edit` pour tout prix de vente, et en plus
// `products.view_cost` pour le prix d'achat. Rien ne se supprime : un produit
// archivé disparaît des ventes mais garde son historique.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { idSchema, productSchema, productUpdateSchema, unitSchema, unitUpdateSchema } from '@/validations/catalog';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';
const PRICE_RIGHT = 'Vous n’avez pas le droit de modifier les prix.';

const text = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

const kept = (form: FormData, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, String(form.get(name) ?? '')]));

const FIELDS = ['name', 'categoryId', 'sku', 'barcode', 'brand', 'unit', 'salePrice', 'saleCurrency', 'purchasePrice', 'purchaseCurrency'];

/** Les codes de produit sont uniques parmi les produits en service : la base répond « doublon ». */
function duplicate(error: { code?: string; message?: string }): Record<string, string> | null {
  if (error.code !== '23505') return null;
  const message = error.message ?? '';
  return /barcode/.test(message)
    ? { barcode: 'Ce code-barres est déjà utilisé par un autre produit.' }
    : { sku: 'Cette référence est déjà utilisée par un autre produit.' };
}

export async function createProduct(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, FIELDS);
  const parsed = productSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  const { permissions } = shop.organization;
  const canPrice = permissions.includes('prices.edit');
  const d = parsed.data;
  if ((d.salePrice || d.purchasePrice) && !canPrice) return { error: PRICE_RIGHT, values };

  const id = crypto.randomUUID();
  const supabase = await createClient();
  const { error } = await supabase.from('products').insert({
    id,
    organization_id: shop.organization.id,
    category_id: d.categoryId ?? null,
    name: d.name,
    sku: d.sku ?? null,
    barcode: d.barcode ?? null,
    brand: d.brand ?? null,
    unit: d.unit,
    decimals_allowed: d.decimalsAllowed,
    sale_price: d.salePrice ?? null,
    sale_currency: d.saleCurrency,
  });
  if (error) {
    const fields = duplicate(error);
    return fields ? { fields, values } : { error: rpcMessage(error, 'Création impossible pour le moment.'), values };
  }

  if (d.purchasePrice && permissions.includes('products.view_cost')) {
    const cost = await supabase.from('product_costs').insert({
      product_id: id,
      organization_id: shop.organization.id,
      purchase_price: d.purchasePrice,
      purchase_currency: d.purchaseCurrency ?? d.saleCurrency,
    });
    // Le produit existe : on le montre, et on dit ce qui manque.
    if (cost.error) redirect(`/products/${id}?warning=cost`);
  }
  revalidatePath('/products');
  redirect(`/products/${id}`);
}

export async function updateProduct(_: FormState, form: FormData): Promise<FormState> {
  const parsed = productUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const { permissions } = shop.organization;
  const d = parsed.data;

  // Sans le droit « prices.edit », les champs de prix sont désactivés : on ne les envoie pas.
  const priceFields = permissions.includes('prices.edit')
    ? { sale_price: d.salePrice ?? null, sale_currency: d.saleCurrency }
    : {};

  const supabase = await createClient();
  const { error } = await supabase
    .from('products')
    .update({
      category_id: d.categoryId ?? null,
      name: d.name,
      sku: d.sku ?? null,
      barcode: d.barcode ?? null,
      brand: d.brand ?? null,
      unit: d.unit,
      decimals_allowed: d.decimalsAllowed,
      ...priceFields,
    })
    .eq('id', d.id)
    .eq('organization_id', shop.organization.id);
  if (error) {
    const fields = duplicate(error);
    return fields ? { fields } : { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  }

  if (permissions.includes('products.view_cost') && permissions.includes('prices.edit')) {
    const cost = d.purchasePrice
      ? await supabase.from('product_costs').upsert(
          {
            product_id: d.id,
            organization_id: shop.organization.id,
            purchase_price: d.purchasePrice,
            purchase_currency: d.purchaseCurrency ?? d.saleCurrency,
          },
          { onConflict: 'product_id' },
        )
      : null;
    if (cost?.error) return { error: rpcMessage(cost.error, 'Produit enregistré, mais pas le prix d’achat.') };
  }
  revalidatePath('/products');
  revalidatePath(`/products/${d.id}`);
  return { success: 'Produit enregistré.' };
}

async function setArchived(form: FormData, archived: boolean): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Produit inconnu.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase
    .from('products')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) {
    // Remettre en service un produit dont le code a été repris par un autre.
    const fields = duplicate(error);
    return { error: fields ? 'Son code est utilisé par un autre produit : modifiez-le d’abord.' : rpcMessage(error, 'Opération impossible pour le moment.') };
  }
  revalidatePath('/products');
  revalidatePath(`/products/${parsed.data.id}`);
  return { success: archived ? 'Produit archivé.' : 'Produit remis en service.' };
}

export async function archiveProduct(_: FormState, form: FormData): Promise<FormState> {
  return setArchived(form, true);
}

export async function restoreProduct(_: FormState, form: FormData): Promise<FormState> {
  return setArchived(form, false);
}

// ---------------------------------------------------------------------------
//  Unités de vente : « carton de 100 », « rouleau de 50 m »…
// ---------------------------------------------------------------------------

export async function addProductUnit(_: FormState, form: FormData): Promise<FormState> {
  const values = kept(form, ['label', 'factor', 'price', 'currency']);
  const parsed = unitSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  if (parsed.data.price && !shop.organization.permissions.includes('prices.edit')) return { error: PRICE_RIGHT, values };

  const supabase = await createClient();
  const { error } = await supabase.from('product_units').insert({
    organization_id: shop.organization.id,
    product_id: parsed.data.productId,
    label: parsed.data.label,
    factor: parsed.data.factor,
    sale_price: parsed.data.price ?? null,
    sale_currency: parsed.data.currency,
  });
  if (error) return { error: rpcMessage(error, 'Ajout impossible pour le moment.'), values };
  revalidatePath(`/products/${parsed.data.productId}`);
  return { success: `Unité « ${parsed.data.label} » ajoutée.` };
}

export async function updateProductUnit(_: FormState, form: FormData): Promise<FormState> {
  const parsed = unitUpdateSchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  const priceFields = shop.organization.permissions.includes('prices.edit')
    ? { sale_price: parsed.data.price ?? null, sale_currency: parsed.data.currency }
    : {};

  const supabase = await createClient();
  const { error } = await supabase
    .from('product_units')
    .update({ label: parsed.data.label, factor: parsed.data.factor, ...priceFields })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  revalidatePath('/products', 'layout');
  return { success: 'Unité enregistrée.' };
}

export async function archiveProductUnit(_: FormState, form: FormData): Promise<FormState> {
  const parsed = idSchema.safeParse(text(form));
  if (!parsed.success) return { error: 'Unité inconnue.' };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };

  const supabase = await createClient();
  const { error } = await supabase
    .from('product_units')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', parsed.data.id)
    .eq('organization_id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Archivage impossible pour le moment.') };
  revalidatePath('/products', 'layout');
  return { success: 'Unité retirée.' };
}
