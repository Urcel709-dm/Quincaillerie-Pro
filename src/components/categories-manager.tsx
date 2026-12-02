'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { archiveCategory, createCategory, renameCategory } from '@/services/categories';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export type CategoryView = { id: string; name: string; products: number };

export function NewCategoryForm() {
  const [state, action] = useActionState(createCategory, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouvelle catégorie</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <Field id="name" label="Nom" required defaultValue={state.values?.name} error={state.fields?.name} />
        <SubmitButton pendingLabel="Création…">Créer la catégorie</SubmitButton>
      </form>
    </Card>
  );
}

export function CategoryRow({ category, canManage }: { category: CategoryView; canManage: boolean }) {
  const [state, action] = useActionState(renameCategory, initial);
  const [archived, archive] = useActionState(archiveCategory, initial);
  const id = `category-${category.id}`;
  const count = `${category.products} produit${category.products > 1 ? 's' : ''}`;

  if (!canManage) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{category.name}</span>
        <span className="text-sm text-muted-foreground">{count}</span>
      </Card>
    );
  }
  return (
    <Card className="space-y-3">
      <FormMessage state={state.error || state.success ? state : archived} />
      <form action={action} className="flex flex-wrap items-end gap-3" noValidate>
        <input type="hidden" name="id" value={category.id} />
        <div className="min-w-48 flex-1">
          <Field id={`${id}-name`} name="name" label={count} defaultValue={category.name} error={state.fields?.name} />
        </div>
        <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Renommer</SubmitButton>
      </form>
      <form action={archive}>
        <input type="hidden" name="id" value={category.id} />
        <SubmitButton size="sm" variant="ghost" pendingLabel="Archivage…">Archiver</SubmitButton>
      </form>
    </Card>
  );
}
