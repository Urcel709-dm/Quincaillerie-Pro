'use server';

// Conflits de synchronisation à arbitrer par un responsable. L'envoi et la
// réception passent par /api/sync (src/services/sync-core.ts).

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import { fieldErrors, type FormState } from '@/validations/auth';

const SIGN_IN = 'Votre session a expiré. Reconnectez-vous.';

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
