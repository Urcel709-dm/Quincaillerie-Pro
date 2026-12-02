import 'server-only';
import { z } from 'zod';
import { ROLES } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';

// Lectures de l'entreprise (boutiques, membres, invitations, droits). Le RLS
// limite déjà les lignes à l'entreprise de la personne connectée.

const status = z.enum(['active', 'disabled']);

const branchRows = z.array(
  z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    status,
  }),
);
export type BranchRow = z.infer<typeof branchRows>[number];

const memberRows = z.array(
  z.object({
    id: z.uuid(),
    user_id: z.uuid(),
    role: z.enum(ROLES),
    status,
    profiles: z.object({ full_name: z.string(), phone: z.string().nullable() }).nullable(),
    member_branches: z.array(z.object({ branch_id: z.uuid() })),
  }),
);
export type MemberRow = z.infer<typeof memberRows>[number];

const invitationRows = z.array(
  z.object({
    id: z.uuid(),
    email: z.string(),
    role: z.enum(ROLES),
    branch_ids: z.array(z.uuid()),
    expires_at: z.string(),
    created_at: z.string(),
  }),
);
export type InvitationRow = z.infer<typeof invitationRows>[number];

const permissionRows = z.array(z.object({ code: z.string(), module: z.string(), label: z.string() }));
export type PermissionRow = z.infer<typeof permissionRows>[number];

const unreadable = (what: string) => new Error(`Impossible de lire ${what}.`);

export async function listBranches(organizationId: string): Promise<BranchRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('branches')
    .select('id, code, name, address, phone, status')
    .eq('organization_id', organizationId)
    .order('code');
  if (error) throw unreadable('les boutiques');
  return branchRows.parse(data);
}

/** Membres avec leur nom et leurs boutiques : les propriétaires d'abord, puis par nom. */
export async function listMembers(organizationId: string): Promise<MemberRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('organization_members')
    .select('id, user_id, role, status, profiles(full_name, phone), member_branches(branch_id)')
    .eq('organization_id', organizationId);
  if (error) throw unreadable('les employés');
  const rank = (role: string) => ROLES.indexOf(role as (typeof ROLES)[number]);
  return memberRows
    .parse(data)
    .sort((a, b) =>
      rank(a.role) - rank(b.role) || (a.profiles?.full_name ?? '').localeCompare(b.profiles?.full_name ?? '', 'fr'),
    );
}

/** Invitations envoyées, ni acceptées, ni annulées, ni expirées. */
export async function listInvitations(organizationId: string): Promise<InvitationRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('invitations')
    .select('id, email, role, branch_ids, expires_at, created_at')
    .eq('organization_id', organizationId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw unreadable('les invitations');
  return invitationRows.parse(data);
}

export async function listPermissionCatalog(): Promise<PermissionRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('permissions').select('code, module, label').order('module').order('code');
  if (error) throw unreadable('les droits');
  return permissionRows.parse(data);
}

/** Droits accordés à chaque rôle de l'entreprise (le propriétaire a tout, sans ligne). */
export async function listRolePermissions(organizationId: string): Promise<Record<string, string[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('role_permissions')
    .select('role, permission')
    .eq('organization_id', organizationId);
  if (error) throw unreadable('les droits des rôles');
  const granted: Record<string, string[]> = {};
  for (const row of z.array(z.object({ role: z.string(), permission: z.string() })).parse(data)) {
    (granted[row.role] ??= []).push(row.permission);
  }
  return granted;
}
