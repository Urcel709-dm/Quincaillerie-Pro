import type { Metadata } from 'next';
import { InviteForm, MemberEditor, RevokeInvitationButton } from '@/components/employees-manager';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { findScreen } from '@/lib/navigation';
import { ROLE_LABELS, type Role } from '@/lib/permissions';
import { listBranches, listInvitations, listMembers } from '@/services/organization';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Employés' };

const date = (value: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(value));

export default async function Page() {
  const { access, organization } = await requirePermission('members.manage');
  const isOwner = organization.role === 'owner';
  // Un gérant ne gère que des caissiers et vendeurs, dans ses propres boutiques.
  const manageable: readonly Role[] = isOwner ? ['owner', 'manager', 'cashier', 'seller'] : ['cashier', 'seller'];
  const [members, invitations, allBranches] = await Promise.all([
    listMembers(organization.id),
    listInvitations(organization.id),
    listBranches(organization.id),
  ]);
  const ownBranchIds = new Set(organization.branches.map((branch) => branch.id));
  const pickable = isOwner ? allBranches.filter((b) => b.status === 'active') : allBranches.filter((b) => ownBranchIds.has(b.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/employees').label}</h1>
        <Badge>{members.length}</Badge>
      </div>

      <InviteForm roles={manageable} branches={pickable} />

      {invitations.length > 0 ? (
        <section className="space-y-3" aria-labelledby="pending-invitations">
          <h2 id="pending-invitations" className="font-bold">Invitations en attente ({invitations.length})</h2>
          {invitations.map((invitation) => (
            <Card key={invitation.id} className="space-y-3">
              <div>
                <p className="font-semibold">{invitation.email}</p>
                <p className="text-sm text-muted-foreground">
                  {ROLE_LABELS[invitation.role]} · valable jusqu’au {date(invitation.expires_at)}
                </p>
              </div>
              <RevokeInvitationButton invitationId={invitation.id} />
            </Card>
          ))}
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="members">
        <h2 id="members" className="font-bold">Équipe</h2>
        {members.map((member) => {
          const self = member.user_id === access.user.id;
          const allowed = manageable.includes(member.role);
          return (
            <MemberEditor
              key={member.id}
              member={{
                id: member.id,
                name: member.profiles?.full_name ?? '',
                phone: member.profiles?.phone ?? null,
                role: member.role,
                status: member.status,
                branchIds: member.member_branches.map((row) => row.branch_id),
              }}
              roles={manageable}
              branches={pickable}
              labels={allBranches}
              editable={allowed && !self}
              reason={
                self
                  ? 'Vous ne pouvez pas modifier votre propre accès.'
                  : !allowed
                    ? 'Seul le propriétaire gère ce rôle.'
                    : undefined
              }
            />
          );
        })}
      </section>
    </div>
  );
}
