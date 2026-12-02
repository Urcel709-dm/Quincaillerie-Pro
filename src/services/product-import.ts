'use server';

// Import initial du catalogue : ajoute des produits, n'en modifie ni n'en
// supprime aucun. Les lignes dont la référence ou le code-barres existent déjà
// sont ignorées et comptées. Ce fichier n'exporte que des actions.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import type { FormState } from '@/validations/auth';
import { importSchema, type ImportRow } from '@/validations/catalog';

const CHUNK = 200;

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

type Existing = { skus: Set<string>; barcodes: Set<string> };

async function existingCodes(organizationId: string): Promise<Existing | null> {
  const supabase = await createClient();
  const existing: Existing = { skus: new Set(), barcodes: new Set() };
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('products')
      .select('sku, barcode')
      .eq('organization_id', organizationId)
      .is('archived_at', null)
      .range(from, from + 999);
    if (error) return null;
    for (const row of data) {
      if (row.sku) existing.skus.add(row.sku.toLowerCase());
      if (row.barcode) existing.barcodes.add(row.barcode);
    }
    if (data.length < 1000) break;
  }
  return existing;
}

export async function importProducts(rows: unknown): Promise<FormState> {
  const parsed = importSchema.safeParse(rows);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Fichier invalide.' };
  const shop = await shopContext();
  if (!shop) return { error: 'Votre session a expiré. Reconnectez-vous.' };
  const { permissions, id: organizationId } = shop.organization;

  const lines: ImportRow[] = parsed.data;
  const hasPrice = lines.some((row) => row.salePrice || row.purchasePrice);
  if (hasPrice && !permissions.includes('prices.edit')) {
    return { error: 'Votre fichier contient des prix, mais vous n’avez pas le droit de les enregistrer.' };
  }
  const withCost = permissions.includes('products.view_cost') && permissions.includes('prices.edit');

  const existing = await existingCodes(organizationId);
  if (!existing) return { error: 'Impossible de lire le catalogue actuel. Réessayez.' };

  // Lignes déjà présentes (même référence ou même code-barres) : ignorées.
  const fresh: ImportRow[] = [];
  let skipped = 0;
  for (const row of lines) {
    const sku = row.sku?.toLowerCase();
    if ((sku && existing.skus.has(sku)) || (row.barcode && existing.barcodes.has(row.barcode))) {
      skipped++;
      continue;
    }
    fresh.push(row);
  }
  if (fresh.length === 0) return { error: `Aucun produit à ajouter : les ${skipped} lignes existent déjà.` };

  const supabase = await createClient();

  // Catégories : celles qui existent déjà sont reprises, les autres créées.
  const wanted = [...new Set(fresh.map((row) => row.category).filter((name): name is string => Boolean(name)))];
  const categoryIds = new Map<string, string>();
  const known = await supabase.from('categories').select('id, name').eq('organization_id', organizationId).is('archived_at', null);
  if (known.error) return { error: rpcMessage(known.error, 'Impossible de lire les catégories.') };
  for (const category of known.data) categoryIds.set(category.name.toLowerCase(), category.id);
  const missing = wanted.filter((name) => !categoryIds.has(name.toLowerCase()));
  let created = 0;
  if (missing.length > 0) {
    const insert = await supabase
      .from('categories')
      .insert(missing.map((name) => ({ organization_id: organizationId, name })))
      .select('id, name');
    if (insert.error) return { error: rpcMessage(insert.error, 'Impossible de créer les catégories. Rien n’a été importé.') };
    for (const category of insert.data) categoryIds.set(category.name.toLowerCase(), category.id);
    created = insert.data.length;
  }

  let added = 0;
  let costs = 0;
  for (const part of chunks(fresh)) {
    const records = part.map((row) => ({
      id: crypto.randomUUID(),
      organization_id: organizationId,
      category_id: row.category ? (categoryIds.get(row.category.toLowerCase()) ?? null) : null,
      name: row.name,
      sku: row.sku ?? null,
      barcode: row.barcode ?? null,
      brand: row.brand ?? null,
      unit: row.unit,
      decimals_allowed: row.decimalsAllowed,
      sale_price: row.salePrice ?? null,
      sale_currency: row.saleCurrency,
    }));
    const insert = await supabase.from('products').insert(records);
    if (insert.error) {
      const done = added > 0 ? ` ${added} produits ont déjà été ajoutés avant cette erreur.` : '';
      return { error: `${rpcMessage(insert.error, 'Import interrompu.')}${done}` };
    }
    added += records.length;

    if (withCost) {
      const prices = part.flatMap((row, i) =>
        row.purchasePrice
          ? [{ product_id: records[i]!.id, organization_id: organizationId, purchase_price: row.purchasePrice, purchase_currency: row.purchaseCurrency }]
          : [],
      );
      if (prices.length > 0) {
        const cost = await supabase.from('product_costs').insert(prices);
        if (!cost.error) costs += prices.length;
      }
    }
  }

  revalidatePath('/products');
  revalidatePath('/categories');
  const notes = [
    created > 0 ? `${created} catégorie${created > 1 ? 's' : ''} créée${created > 1 ? 's' : ''}` : null,
    skipped > 0 ? `${skipped} ligne${skipped > 1 ? 's' : ''} ignorée${skipped > 1 ? 's' : ''} (déjà présente${skipped > 1 ? 's' : ''})` : null,
    !withCost && lines.some((row) => row.purchasePrice) ? 'prix d’achat non enregistrés (droit manquant)' : null,
  ].filter(Boolean);
  void costs;
  return { success: `${added} produit${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''}${notes.length ? ` · ${notes.join(' · ')}` : ''}.` };
}
