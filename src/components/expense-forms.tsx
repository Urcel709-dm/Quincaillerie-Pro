'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { METHOD_LABELS, PAYMENT_METHODS } from '@/lib/sales';
import {
  archiveExpenseCategory,
  cancelExpense,
  createExpense,
  createExpenseCategory,
  renameExpenseCategory,
} from '@/services/expenses';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function NewExpenseForm({ branchId, categories }: { branchId: string; categories: { id: string; name: string }[] }) {
  const [state, action] = useActionState(createExpense, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouvelle dépense</h2>
      <p className="text-sm text-muted-foreground">
        Une dépense payée en espèces sort de la caisse ouverte dans la même devise.
      </p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="branchId" value={branchId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select id="exp-category" name="categoryId" label="Catégorie" defaultValue={state.values?.categoryId ?? ''} error={state.fields?.categoryId}>
            <option value="" disabled>Choisir…</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </Select>
          <Field id="exp-description" name="description" label="Libellé" required defaultValue={state.values?.description} error={state.fields?.description} />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="exp-amount" name="amount" label="Montant" inputMode="decimal" required defaultValue={state.values?.amount} error={state.fields?.amount} />
          <Select id="exp-currency" name="currency" label="Devise" defaultValue={state.values?.currency ?? 'CDF'} error={state.fields?.currency}>
            <option value="CDF">CDF</option>
            <option value="USD">USD</option>
          </Select>
          <Select id="exp-method" name="method" label="Paiement" defaultValue={state.values?.method ?? 'cash'} error={state.fields?.method}>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>{METHOD_LABELS[method]}</option>
            ))}
          </Select>
          <Field id="exp-date" name="spentOn" label="Date (aujourd’hui si vide)" type="date" defaultValue={state.values?.spentOn} error={state.fields?.spentOn} />
        </div>
        <Field
          id="exp-attachment"
          name="attachment"
          label="Justificatif (facultatif)"
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          hint="Photo ou PDF, 4 Mo au plus."
          error={state.fields?.attachment}
        />
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer la dépense</SubmitButton>
      </form>
    </Card>
  );
}

export function CancelExpenseForm({ id }: { id: string }) {
  const [state, action] = useActionState(cancelExpense, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <div className="min-w-40 flex-1">
        <Field id={`cancel-${id}`} name="reason" label="Motif d’annulation" error={state.fields?.reason} />
      </div>
      <SubmitButton size="sm" variant="outline" pendingLabel="Annulation…">Annuler</SubmitButton>
      {state.error ? <p role="alert" className="w-full text-xs text-destructive">{state.error}</p> : null}
    </form>
  );
}

export function NewCategoryForm() {
  const [state, action] = useActionState(createExpenseCategory, initial);
  return (
    <form action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <Field id="exp-cat-new" name="name" label="Nouvelle catégorie" defaultValue={state.values?.name} error={state.fields?.name} />
      <SubmitButton size="sm" pendingLabel="Création…">Créer la catégorie</SubmitButton>
    </form>
  );
}

export function CategoryRow({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState(renameExpenseCategory, initial);
  const [archived, archive] = useActionState(archiveExpenseCategory, initial);
  return (
    <li className="space-y-2 py-3">
      <FormMessage state={state.error || state.success ? state : archived} />
      <form action={action} className="flex flex-wrap items-end gap-2" noValidate>
        <input type="hidden" name="id" value={id} />
        <div className="min-w-40 flex-1">
          <Field id={`cat-${id}`} name="name" label="Nom" defaultValue={name} error={state.fields?.name} />
        </div>
        <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Renommer</SubmitButton>
      </form>
      <form action={archive}>
        <input type="hidden" name="id" value={id} />
        <SubmitButton size="sm" variant="ghost" pendingLabel="Archivage…">Archiver</SubmitButton>
      </form>
    </li>
  );
}
