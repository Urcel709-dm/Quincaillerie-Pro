'use client';

import { useActionState, useState } from 'react';
import { FormMessage } from '@/components/form-message';
import { ProductPicker } from '@/components/product-picker';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatMoney, parseAmount } from '@/lib/money';
import { lineTotal, parseQty } from '@/lib/sales';
import { createPurchase } from '@/services/purchases';
import type { PickedProduct } from '@/services/stock';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

type Line = PickedProduct & { quantity_text: string; cost_text: string };
const input = 'h-11 w-24 rounded-lg border border-input bg-card px-3 text-right text-base outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function PurchaseBuilder({
  branchId,
  suppliers,
}: {
  branchId: string;
  suppliers: { id: string; name: string }[];
}) {
  const [state, action] = useActionState(createPurchase, initial);
  const [currency, setCurrency] = useState<'CDF' | 'USD'>('CDF');
  const [lines, setLines] = useState<Line[]>([]);

  const add = (product: PickedProduct) =>
    setLines((current) =>
      current.some((line) => line.id === product.id) ? current : [...current, { ...product, quantity_text: '1', cost_text: '' }],
    );
  const change = (id: string, patch: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  const items = JSON.stringify(
    lines.map((line) => ({ productId: line.id, quantity: line.quantity_text, unitCost: line.cost_text })),
  );
  // Indication seulement : la base recalcule le total à la création.
  const estimate = lines.reduce((sum, line) => {
    const quantity = parseQty(line.quantity_text);
    const cost = parseAmount(line.cost_text === '' ? '0' : line.cost_text);
    return quantity !== null && cost !== null ? sum + lineTotal(quantity, cost) : sum;
  }, 0n);

  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouvel achat</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="branchId" value={branchId} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Select id="supplierId" label="Fournisseur" defaultValue={state.values?.supplierId ?? ''} error={state.fields?.supplierId}>
            <option value="" disabled>Choisir…</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
            ))}
          </Select>
          <Select id="currency" label="Devise de l’achat" value={currency} onChange={(event) => setCurrency(event.target.value as 'CDF' | 'USD')} error={state.fields?.currency}>
            <option value="CDF">CDF</option>
            <option value="USD">USD</option>
          </Select>
          <Select id="status" label="État" defaultValue={state.values?.status ?? 'ordered'}>
            <option value="ordered">Commandé</option>
            <option value="draft">Brouillon</option>
          </Select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="supplierReference" label="Référence du fournisseur (facultatif)" defaultValue={state.values?.supplierReference} error={state.fields?.supplierReference} />
          <Field id="dueDate" label="Échéance de paiement (facultatif)" type="date" defaultValue={state.values?.dueDate} error={state.fields?.dueDate} />
        </div>
        <Field id="note" label="Note (facultatif)" defaultValue={state.values?.note} error={state.fields?.note} />

        <ProductPicker branchId={branchId} onPick={add} />
        {lines.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {lines.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="block font-semibold">{line.name} <span className="font-normal text-muted-foreground">({line.unit})</span></span>
                <span className="flex flex-wrap items-center gap-2">
                  <input aria-label={`Quantité de ${line.name}`} inputMode="decimal" value={line.quantity_text} onChange={(event) => change(line.id, { quantity_text: event.target.value })} className={input} />
                  <input aria-label={`Prix d’achat de ${line.name} en ${currency}`} inputMode="decimal" placeholder={`Prix ${currency}`} value={line.cost_text} onChange={(event) => change(line.id, { cost_text: event.target.value })} className={input} />
                  <button type="button" onClick={() => setLines((current) => current.filter((entry) => entry.id !== line.id))} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted">
                    Retirer
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Cherchez un produit pour l’ajouter à l’achat.</p>
        )}
        {lines.length > 0 ? <p className="text-sm font-semibold">Total estimé : {formatMoney(estimate, currency)}</p> : null}
        {state.fields?.items ? <p role="alert" className="text-sm text-destructive">{state.fields.items}</p> : null}
        <input type="hidden" name="items" value={items} />
        <SubmitButton pendingLabel="Création…">Enregistrer l’achat</SubmitButton>
      </form>
    </Card>
  );
}
