'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { METHOD_LABELS, PAYMENT_METHODS } from '@/lib/sales';
import { cancelSale, recordSalePayment } from '@/services/sales';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

function MethodSelect({ id, defaultValue }: { id: string; defaultValue: string }) {
  return (
    <Select id={id} name="method" label="Mode" defaultValue={defaultValue}>
      {PAYMENT_METHODS.map((method) => (
        <option key={method} value={method}>{METHOD_LABELS[method]}</option>
      ))}
    </Select>
  );
}

/** Règlement (total ou partiel) d'une vente à crédit. */
export function PayBalanceForm({ saleId, currency, due }: { saleId: string; currency: 'CDF' | 'USD'; due: string }) {
  const [state, action] = useActionState(recordSalePayment, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Enregistrer un règlement</h2>
      <p className="text-sm text-muted-foreground">Reste dû : {due}.</p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="saleId" value={saleId} />
        <div className="grid gap-4 sm:grid-cols-3">
          <MethodSelect id="pay-method" defaultValue={state.values?.method ?? 'cash'} />
          <Select id="pay-currency" name="currency" label="Devise reçue" defaultValue={state.values?.currency ?? currency}>
            <option value="CDF">CDF</option>
            <option value="USD">USD</option>
          </Select>
          <Field id="pay-amount" name="amount" label="Montant" inputMode="decimal" defaultValue={state.values?.amount} error={state.fields?.amount} />
        </div>
        <Field id="pay-reference" name="reference" label="Référence (facultatif)" defaultValue={state.values?.reference} />
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer le règlement</SubmitButton>
      </form>
    </Card>
  );
}

/** Annulation complète : le stock revient et l'argent encaissé est rendu. Rien n'est supprimé. */
export function CancelSaleForm({ saleId, paid }: { saleId: string; paid: string }) {
  const [state, action] = useActionState(cancelSale, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Annuler la vente</h2>
      <p className="text-sm text-muted-foreground">
        Le stock est remis en rayon et la vente reste dans l’historique. {paid ? `Encaissé à rendre : ${paid}.` : 'Rien n’a été encaissé.'}
      </p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="saleId" value={saleId} />
        <Field id="cancel-reason" name="reason" label="Motif" required defaultValue={state.values?.reason} error={state.fields?.reason} />
        <MethodSelect id="refund-method" defaultValue="cash" />
        <SubmitButton variant="outline" pendingLabel="Annulation…">Annuler la vente</SubmitButton>
      </form>
    </Card>
  );
}
