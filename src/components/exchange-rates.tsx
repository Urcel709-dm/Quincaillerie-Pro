'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { addExchangeRate } from '@/services/cash-actions';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function ExchangeRateForm({ current }: { current: string | null }) {
  const [state, action] = useActionState(addExchangeRate, initial);
  return (
    <Card className="space-y-4">
      <h3 className="font-semibold">Nouveau taux</h3>
      <p className="text-sm text-muted-foreground">
        {current ? `Taux en vigueur : 1 USD = ${current} CDF. ` : 'Aucun taux enregistré. '}
        Un taux enregistré ne se modifie plus : pour le changer, ajoutez-en un nouveau.
      </p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="rate" label="1 USD vaut… CDF" inputMode="decimal" defaultValue={state.values?.rate} error={state.fields?.rate} />
          <Field id="rate-note" name="note" label="Note (facultatif)" defaultValue={state.values?.note} error={state.fields?.note} />
        </div>
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer le taux</SubmitButton>
      </form>
    </Card>
  );
}
