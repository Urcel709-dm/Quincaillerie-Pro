'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { createBranch, updateBranch } from '@/services/branches';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export type BranchView = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  status: 'active' | 'disabled';
};

export function NewBranchForm() {
  const [state, action] = useActionState(createBranch, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouvelle boutique</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="code" label="Code" required hint="2 à 8 lettres ou chiffres, par exemple CENTRE." autoCapitalize="characters"
            defaultValue={state.values?.code} error={state.fields?.code} />
          <Field id="name" label="Nom" required defaultValue={state.values?.name} error={state.fields?.name} />
          <Field id="address" label="Adresse (facultatif)" autoComplete="street-address" defaultValue={state.values?.address} error={state.fields?.address} />
          <Field id="phone" label="Téléphone (facultatif)" type="tel" inputMode="tel" defaultValue={state.values?.phone} error={state.fields?.phone} />
        </div>
        <SubmitButton pendingLabel="Création…">Créer la boutique</SubmitButton>
      </form>
    </Card>
  );
}

export function BranchEditor({ branch }: { branch: BranchView }) {
  const [state, action] = useActionState(updateBranch, initial);
  const id = `branch-${branch.id}`;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold">
          {branch.code} · {branch.name}
        </h2>
        {branch.status === 'disabled' ? <Badge>Fermée</Badge> : null}
      </div>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="id" value={branch.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${id}-name`} name="name" label="Nom" required defaultValue={branch.name} error={state.fields?.name} />
          <Select id={`${id}-status`} name="status" label="État" defaultValue={branch.status} error={state.fields?.status}>
            <option value="active">En service</option>
            <option value="disabled">Fermée</option>
          </Select>
          <Field id={`${id}-address`} name="address" label="Adresse" defaultValue={branch.address ?? ''} error={state.fields?.address} />
          <Field id={`${id}-phone`} name="phone" label="Téléphone" type="tel" inputMode="tel" defaultValue={branch.phone ?? ''} error={state.fields?.phone} />
        </div>
        <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
      </form>
    </Card>
  );
}
