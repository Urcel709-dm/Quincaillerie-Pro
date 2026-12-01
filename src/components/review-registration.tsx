'use client';

import { Check, X } from 'lucide-react';
import { useActionState, useState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { approveRegistration, rejectRegistration } from '@/services/platform';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

/** Accepter ou refuser une demande ; un refus demande un motif, lu par la personne. */
export function ReviewRegistration({ userId, company }: { userId: string; company: string }) {
  const [approval, approve] = useActionState(approveRegistration, initial);
  const [refusal, refuse] = useActionState(rejectRegistration, initial);
  const [refusing, setRefusing] = useState(false);

  if (approval.success || refusal.success) return <FormMessage state={approval.success ? approval : refusal} />;
  return (
    <div className="space-y-3">
      <FormMessage state={approval.error ? approval : refusal} />
      {refusing ? (
        <form action={refuse} className="space-y-3">
          <input type="hidden" name="userId" value={userId} />
          <Field id={`note-${userId}`} name="note" label={`Motif du refus (${company})`} required error={refusal.fields?.note} />
          <div className="flex gap-2">
            <SubmitButton size="sm" variant="outline" pendingLabel="Refus…">Confirmer le refus</SubmitButton>
            <button type="button" className="text-sm underline" onClick={() => setRefusing(false)}>Annuler</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <form action={approve}>
            <input type="hidden" name="userId" value={userId} />
            <SubmitButton size="sm" pendingLabel="Validation…">
              <Check aria-hidden className="size-4" />
              Valider et créer l’entreprise
            </SubmitButton>
          </form>
          <button
            type="button"
            onClick={() => setRefusing(true)}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-input px-3 text-sm font-semibold hover:bg-muted"
          >
            <X aria-hidden className="size-4" />
            Refuser
          </button>
        </div>
      )}
    </div>
  );
}
