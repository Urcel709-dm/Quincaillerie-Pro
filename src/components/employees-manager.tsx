'use client';

import { Check, Copy, Share2 } from 'lucide-react';
import { useActionState, useState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { BranchPicker, Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { ROLE_LABELS, type Role } from '@/lib/permissions';
import { inviteMember, revokeInvitation, updateMember } from '@/services/employees';
import type { FormState } from '@/validations/auth';
import type { InviteState } from '@/validations/organization';

const initial: FormState = {};
const initialInvite: InviteState = {};

type BranchChoice = { id: string; code: string; name: string };

function RoleOptions({ roles }: { roles: readonly Role[] }) {
  return roles.map((role) => (
    <option key={role} value={role}>
      {ROLE_LABELS[role]}
    </option>
  ));
}

/** Lien d'invitation à transmettre : copier, ou partager par l'application de son choix. */
function InviteLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Presse-papiers refusé : le lien reste sélectionnable dans le champ.
    }
  }

  async function share() {
    try {
      await navigator.share({ title: 'Invitation Quincaillerie Pro', url: link });
    } catch {
      // Partage annulé.
    }
  }

  return (
    <div className="space-y-2">
      <input
        readOnly
        value={link}
        aria-label="Lien d’invitation"
        onFocus={(event) => event.currentTarget.select()}
        className="h-11 w-full rounded-lg border border-input bg-card px-3 text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-input px-3 text-sm font-semibold hover:bg-muted"
        >
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
        {canShare ? (
          <button
            type="button"
            onClick={share}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-input px-3 text-sm font-semibold hover:bg-muted"
          >
            <Share2 aria-hidden className="size-4" />
            Partager
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function InviteForm({ roles, branches }: { roles: readonly Role[]; branches: readonly BranchChoice[] }) {
  const [state, action] = useActionState(inviteMember, initialInvite);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Inviter un employé</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        {state.link ? <InviteLink link={state.link} /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="invite-email" name="email" label="Adresse e-mail" type="email" inputMode="email" autoComplete="off" required
            defaultValue={state.values?.email} error={state.fields?.email} />
          <Select id="invite-role" name="role" label="Rôle" defaultValue={state.values?.role ?? roles[0]} error={state.fields?.role}>
            <RoleOptions roles={roles} />
          </Select>
        </div>
        <BranchPicker id="invite-branches" branches={branches} error={state.fields?.branches} />
        <SubmitButton pendingLabel="Création…">Créer l’invitation</SubmitButton>
      </form>
    </Card>
  );
}

export function RevokeInvitationButton({ invitationId }: { invitationId: string }) {
  const [state, action] = useActionState(revokeInvitation, initial);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="invitationId" value={invitationId} />
      <SubmitButton size="sm" variant="outline" pendingLabel="Annulation…">Annuler l’invitation</SubmitButton>
      {state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
    </form>
  );
}

export type MemberView = {
  id: string;
  name: string;
  phone: string | null;
  role: Role;
  status: 'active' | 'disabled';
  branchIds: string[];
};

export function MemberEditor({
  member,
  roles,
  branches,
  labels,
  editable,
  reason,
}: {
  member: MemberView;
  roles: readonly Role[];
  /** Boutiques que la personne connectée peut attribuer. */
  branches: readonly BranchChoice[];
  /** Toutes les boutiques de l'entreprise, pour afficher celles du membre. */
  labels: readonly BranchChoice[];
  editable: boolean;
  /** Pourquoi la fiche est en lecture seule. */
  reason?: string;
}) {
  const [state, action] = useActionState(updateMember, initial);
  const id = `member-${member.id}`;
  const names = member.branchIds
    .map((branchId) => labels.find((branch) => branch.id === branchId)?.code)
    .filter(Boolean)
    .join(', ');

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold">{member.name || 'Sans nom'}</h2>
        <Badge>{ROLE_LABELS[member.role]}</Badge>
        {member.status === 'disabled' ? <Badge>Désactivé</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {member.phone ? `${member.phone} · ` : ''}
        {member.role === 'owner' ? 'Toutes les boutiques' : names ? `Boutiques : ${names}` : 'Aucune boutique'}
      </p>
      {editable ? (
        <form action={action} className="space-y-4" noValidate>
          <FormMessage state={state} />
          <input type="hidden" name="memberId" value={member.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select id={`${id}-role`} name="role" label="Rôle" defaultValue={member.role} error={state.fields?.role}>
              <RoleOptions roles={roles} />
            </Select>
            <Select id={`${id}-status`} name="status" label="Accès" defaultValue={member.status} error={state.fields?.status}>
              <option value="active">Actif</option>
              <option value="disabled">Désactivé</option>
            </Select>
          </div>
          <BranchPicker id={`${id}-branches`} branches={branches} selected={member.branchIds} error={state.fields?.branches} />
          <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
        </form>
      ) : reason ? (
        <p className="text-xs text-muted-foreground">{reason}</p>
      ) : null}
    </Card>
  );
}
