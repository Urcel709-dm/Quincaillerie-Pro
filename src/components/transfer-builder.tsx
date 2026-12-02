'use client';

import { useActionState, useState } from 'react';
import { FormMessage } from '@/components/form-message';
import { ProductPicker } from '@/components/product-picker';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatQty } from '@/lib/stock';
import { createTransfer, type PickedProduct } from '@/services/stock';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

type Line = PickedProduct & { quantity_text: string };
type BranchChoice = { id: string; code: string; name: string };

export function TransferBuilder({ branches, defaultFrom }: { branches: BranchChoice[]; defaultFrom: string }) {
  const [state, action] = useActionState(createTransfer, initial);
  const [from, setFrom] = useState(defaultFrom);
  const [lines, setLines] = useState<Line[]>([]);

  const add = (product: PickedProduct) =>
    setLines((current) =>
      current.some((line) => line.id === product.id) ? current : [...current, { ...product, quantity_text: '1' }],
    );
  const items = JSON.stringify(lines.map((line) => ({ productId: line.id, quantity: line.quantity_text })));

  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouveau transfert</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            id="fromBranchId"
            label="De la boutique"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setLines([]);
            }}
            error={state.fields?.fromBranchId}
          >
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
            ))}
          </Select>
          <Select id="toBranchId" label="Vers la boutique" defaultValue={state.values?.toBranchId ?? ''} error={state.fields?.toBranchId}>
            <option value="" disabled>Choisir…</option>
            {branches.filter((branch) => branch.id !== from).map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
            ))}
          </Select>
        </div>
        <Field id="note" label="Note (facultatif)" defaultValue={state.values?.note} error={state.fields?.note} />

        <ProductPicker branchId={from} onPick={add} />
        {lines.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {lines.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>
                  <span className="block font-semibold">{line.name}</span>
                  <span className="block text-xs text-muted-foreground">en stock : {formatQty(line.quantity)} {line.unit}</span>
                </span>
                <span className="flex items-center gap-2">
                  <input
                    aria-label={`Quantité de ${line.name}`}
                    inputMode="decimal"
                    value={line.quantity_text}
                    onChange={(event) =>
                      setLines((current) =>
                        current.map((entry) => (entry.id === line.id ? { ...entry, quantity_text: event.target.value } : entry)),
                      )
                    }
                    className="h-11 w-24 rounded-lg border border-input bg-card px-3 text-right text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <button
                    type="button"
                    onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))}
                    className="min-h-11 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted"
                  >
                    Retirer
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Cherchez un produit pour l’ajouter au transfert.</p>
        )}
        {state.fields?.items ? <p role="alert" className="text-sm text-destructive">{state.fields.items}</p> : null}
        <input type="hidden" name="items" value={items} />
        <SubmitButton pendingLabel="Création…">Créer le transfert</SubmitButton>
      </form>
    </Card>
  );
}
