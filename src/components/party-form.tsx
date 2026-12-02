'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { archiveCustomer, archiveSupplier, createCustomer, createSupplier, updateCustomer, updateSupplier } from '@/services/parties';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export type PartyValues = {
  id?: string;
  name?: string;
  contact_name?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  note?: string | null;
};

type Kind = 'customer' | 'supplier';

const ACTIONS = {
  customer: { create: createCustomer, update: updateCustomer, archive: archiveCustomer },
  supplier: { create: createSupplier, update: updateSupplier, archive: archiveSupplier },
} as const;

/** Création ou modification d'un client ou d'un fournisseur. */
export function PartyForm({ kind, party }: { kind: Kind; party?: PartyValues }) {
  const editing = party?.id !== undefined;
  const [state, action] = useActionState(editing ? ACTIONS[kind].update : ACTIONS[kind].create, initial);
  const value = (name: string, stored: string | null | undefined) => state.values?.[name] ?? stored ?? '';
  const label = kind === 'customer' ? 'client' : 'fournisseur';

  return (
    <Card className="space-y-4">
      <h2 className="font-bold">{editing ? 'Modifier la fiche' : `Nouveau ${label}`}</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        {editing ? <input type="hidden" name="id" value={party.id} /> : null}
        <Field id={`${kind}-name`} name="name" label="Nom" required defaultValue={value('name', party?.name)} error={state.fields?.name} />
        {kind === 'supplier' ? (
          <Field id="supplier-contact" name="contactName" label="Personne à contacter" defaultValue={value('contactName', party?.contact_name)} error={state.fields?.contactName} />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${kind}-phone`} name="phone" label="Téléphone" type="tel" defaultValue={value('phone', party?.phone)} error={state.fields?.phone} />
          <Field id={`${kind}-email`} name="email" label="E-mail" type="email" defaultValue={value('email', party?.email)} error={state.fields?.email} />
        </div>
        <Field id={`${kind}-address`} name="address" label="Adresse" defaultValue={value('address', party?.address)} error={state.fields?.address} />
        <Field id={`${kind}-note`} name="note" label="Note" defaultValue={value('note', party?.note)} error={state.fields?.note} />
        <SubmitButton pendingLabel="Enregistrement…">{editing ? 'Enregistrer' : `Créer le ${label}`}</SubmitButton>
      </form>
    </Card>
  );
}

/** Archiver (la fiche quitte les listes, l'historique reste) ou rétablir. */
export function ArchiveParty({ kind, id, archived }: { kind: Kind; id: string; archived: boolean }) {
  const [state, action] = useActionState(ACTIONS[kind].archive, initial);
  return (
    <form action={action} className="space-y-2">
      <FormMessage state={state} />
      <input type="hidden" name="id" value={id} />
      {archived ? <input type="hidden" name="restore" value="1" /> : null}
      <SubmitButton variant="outline" size="sm" pendingLabel="Un instant…">
        {archived ? 'Rétablir la fiche' : 'Archiver la fiche'}
      </SubmitButton>
    </form>
  );
}
