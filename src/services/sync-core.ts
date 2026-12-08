import 'server-only';

// Synchronisation hors connexion : enregistrement de l'appareil, envoi des
// opérations (`sync_push`), réception du catalogue (`sync_pull`). Appelé par les
// adresses /api/sync/…. Les droits, le stock, les prix et les totaux sont vérifiés
// par la base : l'appareil propose, la base décide.
//
// Une opération n'est envoyée qu'avec la session de la personne qui l'a créée.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { landingFor } from '@/lib/access';
import { SIGN_IN_MESSAGE as SIGN_IN, type ActionResult } from '@/lib/offline/api';
import type { OfflineProfile } from '@/lib/offline/db';
import { HISTORY_DAYS, type HistoryPage } from '@/lib/offline/history';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import type { PullPage } from '@/lib/sync/engine';
import type { ServerResponse } from '@/lib/sync/model';
import { logoDataUrl } from '@/services/company-queries';
import { getAccess, shopContext } from '@/services/session';

const fail = (error: string, signIn = false): { ok: false; error: string; signIn?: boolean } => ({ ok: false, error, ...(signIn ? { signIn: true } : {}) });

// ---------------------------------------------------------------------------
//  Profil de l'appareil (ce qu'il faut savoir hors ligne)
// ---------------------------------------------------------------------------

const companyRow = z.object({
  name: z.string(),
  legal_name: z.string().nullable(),
  rccm: z.string().nullable(),
  national_id: z.string().nullable(),
  tax_number: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  receipt_footer: z.string().nullable(),
  logo_path: z.string().nullable(),
});
const branchRow = z.object({ id: z.uuid(), code: z.string(), name: z.string(), address: z.string().nullable(), phone: z.string().nullable() });

export async function loadOfflineProfile(branchId: unknown): Promise<ActionResult<OfflineProfile>> {
  const parsed = z.uuid().safeParse(branchId);
  if (!parsed.success) return fail('Boutique inconnue.');
  // Droits illisibles (panne) et accès retiré sont deux choses : seul le second efface la copie.
  let access;
  try {
    access = await getAccess();
  } catch {
    return fail('Vos droits sont illisibles pour le moment.');
  }
  if (!access) return fail(SIGN_IN, true);
  const revoked = (error: string) => ({ ok: false as const, error, revoked: access.user.id });
  if (landingFor(access)) return revoked('Votre accès à cette entreprise n’est plus actif.');
  const shop = { access, organization: access.organizations[0]! };
  if (!shop.organization.permissions.includes('sales.create')) return revoked('Vous n’avez pas le droit de vendre.');
  if (!shop.organization.branches.some((branch) => branch.id === parsed.data)) return revoked('Cette boutique ne vous est pas ouverte.');

  const supabase = await createClient();
  const [company, branch] = await Promise.all([
    supabase
      .from('organizations')
      .select('name, legal_name, rccm, national_id, tax_number, phone, address, receipt_footer, logo_path')
      .eq('id', shop.organization.id)
      .maybeSingle(),
    supabase.from('branches').select('id, code, name, address, phone').eq('id', parsed.data).maybeSingle(),
  ]);
  const c = companyRow.safeParse(company.data);
  const b = branchRow.safeParse(branch.data);
  if (!c.success || !b.success) return fail('Les informations de l’entreprise sont illisibles pour le moment.');

  const permissions = shop.organization.permissions;
  return {
    ok: true,
    data: {
      userId: shop.access.user.id,
      userName: shop.access.user.full_name,
      organizationId: shop.organization.id,
      company: {
        name: c.data.name,
        legal_name: c.data.legal_name,
        rccm: c.data.rccm,
        national_id: c.data.national_id,
        tax_number: c.data.tax_number,
        phone: c.data.phone,
        address: c.data.address,
        footer: c.data.receipt_footer,
        logo_path: c.data.logo_path,
      },
      branch: b.data,
      branches: shop.organization.branches,
      rights: [shop.organization.role, ...[...permissions].sort()].join(' '),
      flags: {
        canPay: permissions.includes('payments.record'),
        canOverride: permissions.includes('sales.price_override'),
        canDiscount: permissions.includes('sales.discount'),
        canCredit: permissions.includes('sales.credit'),
      },
      savedAt: Date.now(),
    },
  };
}

// ---------------------------------------------------------------------------
//  Appareil
// ---------------------------------------------------------------------------

const deviceSchema = z.object({
  deviceId: z.uuid(),
  branchId: z.uuid(),
  label: z.string().trim().min(1).max(80),
  platform: z.string().trim().max(40).optional(),
});

/** Enregistre l'appareil (ou le reconnaît) et renvoie son code, préfixe des numéros provisoires. */
export async function registerDevice(input: unknown): Promise<ActionResult<{ code: string }>> {
  const parsed = deviceSchema.safeParse(input);
  if (!parsed.success) return fail('Appareil invalide.');
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('register_device', {
    p_id: parsed.data.deviceId,
    p_branch: parsed.data.branchId,
    p_label: parsed.data.label,
    p_platform: parsed.data.platform ?? null,
  });
  if (error) return fail(rpcMessage(error, 'Enregistrement de l’appareil impossible pour le moment.'));
  const code = z.string().min(1).safeParse(data);
  return code.success ? { ok: true, data: { code: code.data } } : fail('Réponse inattendue du serveur.');
}

// ---------------------------------------------------------------------------
//  Envoi des opérations
// ---------------------------------------------------------------------------

const pushSchema = z.object({
  deviceId: z.uuid(),
  userId: z.uuid(),
  ops: z
    .array(
      z.object({
        op_id: z.uuid(),
        type: z.enum(['sale.create', 'sale.payment', 'expense.create', 'customer.create']),
        payload: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(200),
});

const responseSchema = z.array(
  z.object({
    op_id: z.uuid(),
    status: z.enum(['applied', 'conflict', 'rejected', 'retry', 'discarded']),
    error_code: z.string().nullish(),
    message: z.string().nullish(),
    result: z.unknown().optional(),
  }),
);

export async function pushOperations(input: unknown): Promise<ActionResult<ServerResponse[]>> {
  const parsed = pushSchema.safeParse(input);
  if (!parsed.success) return fail('Lot d’opérations invalide.');
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  // Une file appartient à une personne : on n'envoie jamais ses ventes avec la session d'une autre.
  if (shop.access.user.id !== parsed.data.userId) {
    return fail('Ces opérations ont été saisies par un autre compte : reconnectez-vous avec ce compte pour les envoyer.');
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('sync_push', { p_device: parsed.data.deviceId, p_ops: parsed.data.ops });
  if (error) return fail(rpcMessage(error, 'Envoi impossible pour le moment.'));
  const result = responseSchema.safeParse(data);
  if (!result.success) return fail('Réponse inattendue du serveur : les opérations restent en attente.');
  revalidatePath('/sales');
  revalidatePath('/inventory', 'layout');
  return { ok: true, data: result.data };
}

// ---------------------------------------------------------------------------
//  Réception du catalogue
// ---------------------------------------------------------------------------

const pullSchema = z.object({ branchId: z.uuid(), xid: z.string().regex(/^\d{1,20}$/), seq: z.number().int().min(0) });

const rows = z.array(z.record(z.string(), z.unknown()));
const pageSchema = z.object({
  after_xid: z.string(),
  after_seq: z.number(),
  count: z.number(),
  categories: rows,
  products: rows,
  product_units: rows,
  branch_products: rows,
  customers: rows,
  exchange_rates: rows,
});

export async function pullCatalog(input: unknown): Promise<ActionResult<PullPage>> {
  const parsed = pullSchema.safeParse(input);
  if (!parsed.success) return fail('Curseur invalide.');
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('sync_pull', {
    p_branch: parsed.data.branchId,
    p_after_xid: parsed.data.xid,
    p_after_seq: parsed.data.seq,
    p_limit: 500,
  });
  if (error) return fail(rpcMessage(error, 'Mise à jour du catalogue impossible pour le moment.'));
  const page = pageSchema.safeParse(data);
  return page.success ? { ok: true, data: page.data } : fail('Réponse inattendue du serveur.');
}

// ---------------------------------------------------------------------------
//  Réception de l'historique (migration 0011)
// ---------------------------------------------------------------------------

const historySchema = z.object({
  after_xid: z.string(),
  after_seq: z.number(),
  count: z.number(),
  sales: rows,
  purchases: rows,
  suppliers: rows,
  expense_categories: rows,
  expenses: rows,
  movements: rows,
});

export async function pullHistory(input: unknown): Promise<ActionResult<HistoryPage | null>> {
  const parsed = pullSchema.safeParse(input);
  if (!parsed.success) return fail('Curseur invalide.');
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('sync_history', {
    p_branch: parsed.data.branchId,
    p_after_xid: parsed.data.xid,
    p_after_seq: parsed.data.seq,
    p_limit: 200,
    p_days: HISTORY_DAYS,
  });
  // Fonction absente : la migration n'est pas encore passée, le reste continue de marcher.
  if (error?.code === 'PGRST202') return { ok: true, data: null };
  if (error) return fail(rpcMessage(error, 'Mise à jour de l’historique impossible pour le moment.'));
  const page = historySchema.safeParse(data);
  return page.success ? { ok: true, data: page.data } : fail('Réponse inattendue du serveur.');
}

// ---------------------------------------------------------------------------
//  Logo de l'entreprise, pour les reçus
// ---------------------------------------------------------------------------

export async function loadLogo(path: unknown): Promise<ActionResult<string | null>> {
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  if (typeof path !== 'string') return fail('Logo inconnu.');
  return { ok: true, data: await logoDataUrl(shop.organization.id, path) };
}
