'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { METHOD_LABELS, PAYMENT_METHODS } from '@/lib/sales';
import { formatQty, qtyInput } from '@/lib/stock';
import { receivePurchase, recordSupplierPayment, setPurchaseStatus } from '@/services/purchases';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

/** Commander un brouillon ou annuler un achat sans paiement. */
export function PurchaseStatusButtons({ id, status, canManage }: { id: string; status: string; canManage: boolean }) {
  const [state, action, pending] = useActionState(setPurchaseStatus, initial);
  if (!canManage || (status !== 'draft' && status !== 'ordered')) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">État de l’achat</h2>
      <form action={action} className="space-y-3">
        <FormMessage state={state} />
        <input type="hidden" name="id" value={id} />
        <div className="flex flex-wrap gap-2">
          {status === 'draft' ? <Button type="submit" name="to" value="ordered" disabled={pending}>Passer la commande</Button> : null}
          <Button type="submit" name="to" value="cancelled" variant="outline" disabled={pending}>Annuler l’achat</Button>
        </div>
        <p className="text-xs text-muted-foreground">Un achat déjà payé ne peut pas être annulé.</p>
      </form>
    </Card>
  );
}

type Item = { id: string; product_name: string; quantity: number | string; received_qty: number | string };

/** Réception de marchandise : le stock augmente à la confirmation. */
export function ReceivePurchaseForm({ id, items }: { id: string; items: Item[] }) {
  const [state, action] = useActionState(receivePurchase, initial);
  const open = items.filter((item) => Number(item.quantity) > Number(item.received_qty));
  if (open.length === 0) return null;
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Réceptionner</h2>
      <p className="text-sm text-muted-foreground">Saisissez ce qui est réellement arrivé. Le stock augmente et le coût moyen est mis à jour.</p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="id" value={id} />
        {open.map((item) => {
          const left = Number(item.quantity) - Number(item.received_qty);
          return (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label htmlFor={`recv-${item.id}`}>{item.product_name} (reste {formatQty(left)})</label>
              <input
                id={`recv-${item.id}`}
                name={`received:${item.id}`}
                inputMode="decimal"
                defaultValue={qtyInput(left)}
                className="h-11 w-28 rounded-lg border border-input bg-card px-3 text-right text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          );
        })}
        <SubmitButton pendingLabel="Réception…">Confirmer la réception</SubmitButton>
      </form>
    </Card>
  );
}

/** Règlement (total ou partiel) d'un achat. En espèces, il sort de la caisse ouverte dans cette devise. */
export function SupplierPaymentForm({ id, currency, due }: { id: string; currency: 'CDF' | 'USD'; due: string }) {
  const [state, action] = useActionState(recordSupplierPayment, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Payer le fournisseur</h2>
      <p className="text-sm text-muted-foreground">Reste à payer : {due}.</p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="purchaseId" value={id} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Select id="sp-method" name="method" label="Mode" defaultValue={state.values?.method ?? 'cash'} error={state.fields?.method}>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>{METHOD_LABELS[method]}</option>
            ))}
          </Select>
          <Select id="sp-currency" name="currency" label="Devise payée" defaultValue={state.values?.currency ?? currency}>
            <option value="CDF">CDF</option>
            <option value="USD">USD</option>
          </Select>
          <Field id="sp-amount" name="amount" label="Montant" inputMode="decimal" defaultValue={state.values?.amount} error={state.fields?.amount} />
        </div>
        <Field id="sp-reference" name="reference" label="Référence (facultatif)" defaultValue={state.values?.reference} />
        <SubmitButton pendingLabel="Enregistrement…">Enregistrer le règlement</SubmitButton>
      </form>
    </Card>
  );
}
