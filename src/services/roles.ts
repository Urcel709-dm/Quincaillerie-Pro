'use server';

// Droits des rôles : réservé au propriétaire, ce que la base vérifie.

import { revalidatePath } from 'next/cache';
import { rpcMessage } from '@/lib/rpc-errors';
import { createClient } from '@/lib/supabase/server';
import { shopContext } from '@/services/session';
import type { FormState } from '@/validations/auth';
import { rolePermissionSchema } from '@/validations/organization';

export async function setRolePermission(role: string, permission: string, allowed: boolean): Promise<FormState> {
  const parsed = rolePermissionSchema.safeParse({ role, permission, allowed });
  if (!parsed.success) return { error: 'Droit inconnu.' };
  const shop = await shopContext();
  if (!shop) return { error: 'Votre session a expiré. Reconnectez-vous.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_role_permission', {
    p_org: shop.organization.id,
    p_role: parsed.data.role,
    p_permission: parsed.data.permission,
    p_allowed: parsed.data.allowed,
  });
  if (error) return { error: rpcMessage(error, 'Modification impossible pour le moment.') };
  revalidatePath('/settings');
  return { success: 'Droit enregistré.' };
}
