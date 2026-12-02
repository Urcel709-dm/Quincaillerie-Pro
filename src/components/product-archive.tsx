'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { SubmitButton } from '@/components/ui/submit-button';
import { archiveProduct, restoreProduct } from '@/services/products';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

/** Archiver retire le produit des ventes sans rien effacer ; on peut le remettre en service. */
export function ProductArchive({ id, archived }: { id: string; archived: boolean }) {
  const [state, action] = useActionState(archived ? restoreProduct : archiveProduct, initial);
  return (
    <form action={action} className="space-y-2">
      <FormMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="outline" pendingLabel="Un instant…">
        {archived ? 'Remettre en service' : 'Archiver le produit'}
      </SubmitButton>
    </form>
  );
}
