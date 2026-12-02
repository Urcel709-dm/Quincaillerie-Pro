'use server';

import { z } from 'zod';
import { getInvoiceBySale, type InvoiceDocument } from '@/services/invoices';
import { shopContext } from '@/services/session';

/**
 * Facture d'une vente qui vient d'être enregistrée, pour proposer l'impression.
 * Le RLS ne laisse voir que les ventes autorisées à l'utilisateur.
 */
export async function loadInvoice(saleId: string): Promise<InvoiceDocument | null> {
  const id = z.uuid().safeParse(saleId);
  if (!id.success) return null;
  const shop = await shopContext();
  if (!shop) return null;
  return getInvoiceBySale(shop.organization.id, id.data);
}
