'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { qtyInput } from '@/lib/stock';
import { advanceTransfer } from '@/services/stock';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

type Item = { productId: string; name: string; unit: string; quantity: number | string };

/** Étapes d'un transfert. Un bouton envoie la destination (`to`) choisie ; la base vérifie droits et ordre des étapes. */
export function TransferActions({ id, status, items }: { id: string; status: string; items: Item[] }) {
  const [state, action, pending] = useActionState(advanceTransfer, initial);
  if (status === 'received' || status === 'cancelled') return null;

  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Faire avancer le transfert</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="id" value={id} />

        {status === 'shipped' ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Quantités reçues</legend>
            <p className="text-xs text-muted-foreground">Laissez la quantité envoyée si tout est arrivé.</p>
            {items.map((item) => (
              <div key={item.productId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <label htmlFor={`recv-${item.productId}`}>{item.name} (envoyé : {qtyInput(item.quantity)} {item.unit})</label>
                <input
                  id={`recv-${item.productId}`}
                  name={`received:${item.productId}`}
                  inputMode="decimal"
                  defaultValue={qtyInput(item.quantity)}
                  className="h-11 w-28 rounded-lg border border-input bg-card px-3 text-right text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            ))}
          </fieldset>
        ) : null}

        <Field id="reason" name="reason" label="Motif" hint={
          status === 'shipped'
            ? 'Obligatoire si tout n’est pas arrivé, et pour annuler.'
            : 'Obligatoire pour annuler.'
        } error={state.fields?.reason} />

        <div className="flex flex-wrap gap-2">
          {status === 'draft' ? <Button type="submit" name="to" value="prepared" disabled={pending}>Marquer préparé</Button> : null}
          {status === 'prepared' ? <Button type="submit" name="to" value="shipped" disabled={pending}>Expédier (sortie de stock)</Button> : null}
          {status === 'shipped' ? <Button type="submit" name="to" value="received" disabled={pending}>Confirmer la réception</Button> : null}
          <Button type="submit" name="to" value="cancelled" variant="outline" disabled={pending}>
            Annuler le transfert
          </Button>
        </div>
      </form>
    </Card>
  );
}
