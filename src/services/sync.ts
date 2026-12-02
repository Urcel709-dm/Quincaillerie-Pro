'use server';

// Synchronisation hors connexion : enregistrement de l'appareil, envoi des
// opérations (`sync_push`), réception du catalogue (`sync_pull`), conflits à
// arbitrer. Ce fichier n'exporte que des actions. Les droits, le stock, les prix
// et les totaux sont vérifiés par la base : l'appareil propose, la base décide.
//
// Une opération n'est envoyée qu'avec la session de la personne qui l'a créée.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import type { OfflineProfile } from '@/lib/offline/db';
import type { PullPage } from '@/lib/sync/engine';
import type { ServerResponse } from '@/lib/sync/model';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; signIn?: boolean };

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

export async function loadOfflineProfile(branchId: string): Promise<ActionResult<OfflineProfile>> {
  const parsed = z.uuid().safeParse(branchId);
  if (!parsed.success) return fail('Boutique inconnue.');
  const shop = await shopContext();
  if (!shop) return fail(SIGN_IN, true);
  if (!shop.organization.permissions.includes('sales.create')) return fail('Vous n’avez pas le droit de vendre.');
  if (!shop.organization.branches.some((branch) => branch.id === parsed.data)) return fail('Cette boutique ne vous est pas ouverte.');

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
//  Conflits côté serveur, à arbitrer par un responsable
// ---------------------------------------------------------------------------

export type ServerConflict = {
  id: string;
  type: string;
  status: 'conflict' | 'rejected';
  errorCode: string | null;
  message: string | null;
  receivedAt: string;
  author: string;
  summary: string;
};

const conflictRows = z.array(
  z.object({
    id: z.uuid(),
    user_id: z.uuid(),
    type: z.string(),
    status: z.enum(['conflict', 'rejected']),
    error_code: z.string().nullable(),
    error_message: z.string().nullable(),
    received_at: z.string(),
    payload: z.record(z.string(), z.unknown()),
  }),
);

const TYPE_LABELS: Record<string, string> = {
  'sale.create': 'Vente',
  'sale.payment': 'Règlement de crédit',
  'expense.create': 'Dépense',
  'customer.create': 'Nouveau client',
};

export async function listServerConflicts(): Promise<ServerConflict[]> {
  const shop = await shopContext();
  if (!shop || !shop.organization.permissions.includes('sync.resolve')) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sync_operations')
    .select('id, user_id, type, status, error_code, error_message, received_at, payload')
    .eq('organization_id', shop.organization.id)
    .in('status', ['conflict', 'rejected'])
    .order('received_at', { ascending: false })
    .limit(100);
  if (error || !data) return [];
  const parsed = conflictRows.safeParse(data);
  if (!parsed.success) return [];
  const ids = [...new Set(parsed.data.map((row) => row.user_id))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const profiles = await supabase.from('profiles').select('id, full_name').in('id', ids);
    for (const row of (profiles.data ?? []) as { id: string; full_name: string }[]) names.set(row.id, row.full_name);
  }
  return parsed.data.map((row) => {
    const number = typeof row.payload.provisional_number === 'string' ? row.payload.provisional_number : null;
    const label = TYPE_LABELS[row.type] ?? row.type;
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      errorCode: row.error_code,
      message: row.error_message,
      receivedAt: row.received_at,
      author: names.get(row.user_id) ?? 'Utilisateur',
      summary: number ? `${label} ${number}` : label,
    };
  });
}

const resolveSchema = z.object({
  op: z.uuid(),
  action: z.enum(['retry', 'accept', 'discard']),
  note: z.string().trim().min(3, 'Expliquez votre décision en quelques mots (3 caractères au moins).').max(500),
});

export async function resolveOperation(_: FormState, form: FormData): Promise<FormState> {
  const values = { note: String(form.get('note') ?? '') };
  const parsed = resolveSchema.safeParse(Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')));
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const shop = await shopContext();
  if (!shop) return { error: SIGN_IN, values };
  if (!shop.organization.permissions.includes('sync.resolve')) return { error: 'Réservé aux responsables.', values };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('resolve_sync_operation', {
    p_op: parsed.data.op,
    p_action: parsed.data.action,
    p_note: parsed.data.note,
  });
  if (error) return { error: rpcMessage(error, 'Arbitrage impossible pour le moment.'), values };
  revalidatePath('/sync');
  revalidatePath('/sales');
  revalidatePath('/inventory', 'layout');
  const status = z.object({ status: z.string(), message: z.string().nullish() }).safeParse(data);
  if (status.success && status.data.status === 'conflict') {
    return { error: status.data.message ?? 'L’opération pose toujours un problème.', values };
  }
  return { success: parsed.data.action === 'discard' ? 'Opération abandonnée.' : 'Opération appliquée.' };
}
