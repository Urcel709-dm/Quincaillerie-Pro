import 'server-only';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

const pendingSchema = z.array(
  z.object({
    user_id: z.uuid(),
    full_name: z.string(),
    phone: z.string().nullable(),
    email: z.string(),
    company_name: z.string(),
    requested_at: z.string(),
  }),
);

export type PendingRegistration = z.infer<typeof pendingSchema>[number];

/** Demandes d'inscription à traiter, de la plus ancienne à la plus récente. */
export async function listPendingRegistrations(): Promise<PendingRegistration[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('platform_pending_registrations');
  if (error) throw new Error('Impossible de lire les demandes d’inscription.');
  return pendingSchema.parse(data);
}
