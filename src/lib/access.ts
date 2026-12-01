// Ce que la base répond à « my_access » : qui est connecté et ce qu'il peut faire.

import { z } from 'zod';
import { PERMISSIONS, ROLES, type Permission } from '@/lib/permissions';

const permission = z.enum(PERMISSIONS);

export const accessSchema = z.object({
  user: z.object({
    id: z.uuid(),
    full_name: z.string(),
    status: z.enum(['pending', 'active', 'rejected', 'disabled']),
  }),
  platform_admin: z.boolean(),
  registration: z
    .object({
      status: z.enum(['pending', 'approved', 'rejected']),
      company_name: z.string(),
      note: z.string().nullable(),
    })
    .nullable(),
  organizations: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      status: z.enum(['active', 'suspended']),
      role: z.enum(ROLES),
      branches: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
      permissions: z.array(permission),
    }),
  ),
});

export type Access = z.infer<typeof accessSchema>;
export type AccessOrganization = Access['organizations'][number];

/**
 * Où envoyer la personne qui vient de se connecter, d'après son état.
 * `null` : l'application, avec l'entreprise indiquée.
 */
export function landingFor(access: Access): '/pending' | '/platform-admin' | null {
  const hasOrganization = access.organizations.length > 0;
  // L'administrateur de la plateforme n'a pas besoin d'entreprise pour travailler.
  if (access.platform_admin && !hasOrganization) return '/platform-admin';
  if (access.user.status !== 'active') return '/pending';
  return hasOrganization ? null : '/pending';
}

export const permissionsOf = (organization: AccessOrganization): ReadonlySet<Permission> =>
  new Set(organization.permissions);
