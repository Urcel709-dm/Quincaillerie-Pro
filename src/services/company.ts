'use server';

// Fiche de l'entreprise : coordonnées et logo, utilisés en en-tête de tous les documents.
// Ce fichier n'exporte que des actions. Réservé à `settings.manage` : la base
// (droits sur la table et sur le stockage) le vérifie aussi.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { logoDataUrl } from '@/services/company-queries';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';
import { companySchema, LOGO_MAX_BYTES } from '@/validations/company';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';
const text = (form: FormData) => Object.fromEntries([...form].filter(([, value]) => typeof value === 'string'));

export async function saveCompany(_: FormState, form: FormData): Promise<FormState> {
  const values = Object.fromEntries(
    ['name', 'legalName', 'rccm', 'nationalId', 'taxNumber', 'address', 'phone', 'email', 'receiptFooter'].map((n) => [n, String(form.get(n) ?? '')]),
  );
  const parsed = companySchema.safeParse(text(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  if (!shop.organization.permissions.includes('settings.manage')) return { error: 'Réservé aux responsables des paramètres.', values };
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase
    .from('organizations')
    .update({
      name: d.name,
      legal_name: d.legalName ?? null,
      rccm: d.rccm ?? null,
      national_id: d.nationalId ?? null,
      tax_number: d.taxNumber ?? null,
      address: d.address ?? null,
      phone: d.phone ?? null,
      email: d.email ?? null,
      receipt_footer: d.receiptFooter ?? null,
    })
    .eq('id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Enregistrement impossible pour le moment.'), values };
  revalidatePath('/', 'layout');
  return { success: 'Fiche de l’entreprise enregistrée : elle figure en en-tête des prochains documents.' };
}

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Envoie un nouveau logo. L'ancien fichier reste dans le stockage (rien n'est supprimé), seul le lien change. */
export async function uploadLogo(form: FormData): Promise<FormState> {
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  if (!shop.organization.permissions.includes('settings.manage')) return { error: 'Réservé aux responsables des paramètres.' };
  const file = form.get('logo');
  if (!(file instanceof File) || file.size === 0) return { error: 'Choisissez une image.' };
  if (file.size > LOGO_MAX_BYTES) return { error: 'Image trop lourde (600 Ko au plus après réduction).' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = isPng(bytes) ? 'png' : isJpeg(bytes) ? 'jpg' : null;
  if (!ext) return { error: 'Format non pris en charge : utilisez une image PNG ou JPEG.' };

  const supabase = await createClient();
  // Premier dossier du chemin = l'entreprise (règle du stockage) ; un nom neuf à chaque envoi.
  const path = `${shop.organization.id}/logo-${crypto.randomUUID()}.${ext}`;
  const upload = await supabase.storage.from('org-logos').upload(path, bytes, { contentType: ext === 'png' ? 'image/png' : 'image/jpeg', upsert: false });
  if (upload.error) return { error: 'Le logo n’a pas pu être enregistré. Réessayez.' };
  const { error } = await supabase.from('organizations').update({ logo_path: path }).eq('id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Le logo n’a pas pu être associé à l’entreprise.') };
  revalidatePath('/', 'layout');
  return { success: 'Logo enregistré.' };
}

/** Retire le logo des prochains documents (le fichier reste conservé). */
export async function removeLogo(): Promise<FormState> {
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN };
  if (!shop.organization.permissions.includes('settings.manage')) return { error: 'Réservé aux responsables des paramètres.' };
  const supabase = await createClient();
  const { error } = await supabase.from('organizations').update({ logo_path: null }).eq('id', shop.organization.id);
  if (error) return { error: rpcMessage(error, 'Impossible pour le moment.') };
  revalidatePath('/', 'layout');
  return { success: 'Logo retiré.' };
}

/** Le logo d'une facture (chemin figé dans sa copie), prêt pour un PDF ; nul s'il est introuvable. */
export async function loadLogo(path: string): Promise<string | null> {
  const shop = await shopContext();
  if (!shop || typeof path !== 'string') return null;
  return logoDataUrl(shop.organization.id, path);
}
