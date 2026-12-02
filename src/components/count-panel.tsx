'use client';

import { useActionState, useState } from 'react';
import { FormMessage } from '@/components/form-message';
import { ProductPicker } from '@/components/product-picker';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatQty } from '@/lib/stock';
import { recordCountLine, startCount, validateCount, type PickedProduct } from '@/services/stock';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function StartCountForm({ branches }: { branches: { id: string; code: string; name: string }[] }) {
  const [state, action] = useActionState(startCount, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Nouvel inventaire</h2>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <Select id="branchId" label="Boutique" defaultValue={state.values?.branchId ?? branches[0]?.id} error={state.fields?.branchId}>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
          ))}
        </Select>
        <Field id="note" label="Note (facultatif)" defaultValue={state.values?.note} error={state.fields?.note} />
        <SubmitButton pendingLabel="Ouverture…">Ouvrir l’inventaire</SubmitButton>
      </form>
    </Card>
  );
}

function CountLineForm({ countId, product, onDone }: { countId: string; product: PickedProduct; onDone: () => void }) {
  const [state, action] = useActionState(
    async (previous: FormState, form: FormData) => {
      const result = await recordCountLine(previous, form);
      if (result.success) onDone();
      return result;
    },
    initial,
  );
  return (
    <form action={action} className="space-y-3 rounded-lg border p-3" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="countId" value={countId} />
      <input type="hidden" name="productId" value={product.id} />
      <p className="text-sm">
        <span className="font-semibold">{product.name}</span>
        <span className="text-muted-foreground"> · théorique : {formatQty(product.quantity)} {product.unit}</span>
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <Field id="counted" name="counted" label={`Quantité comptée (${product.unit})`} inputMode="decimal" autoFocus
            defaultValue={state.values?.counted} error={state.fields?.counted} />
        </div>
        <SubmitButton size="sm" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
      </div>
    </form>
  );
}

/** Saisie d'une ligne : on cherche le produit, puis on indique ce qui a été compté. */
export function CountEntry({ countId, branchId }: { countId: string; branchId: string }) {
  const [product, setProduct] = useState<PickedProduct | null>(null);
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Ajouter un comptage</h2>
      <ProductPicker branchId={branchId} label="Produit compté" onPick={setProduct} />
      {product ? <CountLineForm key={product.id} countId={countId} product={product} onDone={() => setProduct(null)} /> : null}
    </Card>
  );
}

export function ValidateCount({ countId, lines }: { countId: string; lines: number }) {
  const [state, action] = useActionState(validateCount, initial);
  return (
    <Card className="space-y-3">
      <h2 className="font-bold">Valider l’inventaire</h2>
      <p className="text-sm text-muted-foreground">
        À la validation, l’écart de chaque produit compté est enregistré comme un mouvement « Inventaire ». Les
        produits non comptés ne changent pas. Les ventes faites pendant le comptage sont conservées.
      </p>
      <form action={action} className="space-y-3">
        <FormMessage state={state} />
        <input type="hidden" name="countId" value={countId} />
        <SubmitButton disabled={lines === 0} pendingLabel="Validation…">Valider ({lines} produit{lines > 1 ? 's' : ''} compté{lines > 1 ? 's' : ''})</SubmitButton>
      </form>
    </Card>
  );
}
