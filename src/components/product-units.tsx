'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { addProductUnit, archiveProductUnit, updateProductUnit } from '@/services/products';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export type UnitView = { id: string; label: string; factor: string; price: string; currency: 'CDF' | 'USD' };

function CurrencySelect({ id, defaultValue, disabled }: { id: string; defaultValue: string; disabled?: boolean }) {
  return (
    <Select id={id} name="currency" label="Devise" defaultValue={defaultValue} disabled={disabled}>
      <option value="CDF">CDF</option>
      <option value="USD">USD</option>
    </Select>
  );
}

function UnitRow({ unit, stockUnit, canManage, canPrice }: { unit: UnitView; stockUnit: string; canManage: boolean; canPrice: boolean }) {
  const [state, action] = useActionState(updateProductUnit, initial);
  const [removed, remove] = useActionState(archiveProductUnit, initial);
  const id = `unit-${unit.id}`;
  if (!canManage) {
    return (
      <li className="flex flex-wrap justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
        <span className="font-semibold">{unit.label}</span>
        <span className="text-muted-foreground">
          = {unit.factor} {stockUnit}
          {unit.price ? ` · ${unit.price} ${unit.currency}` : ''}
        </span>
      </li>
    );
  }
  return (
    <li className="space-y-3 rounded-lg border p-3">
      <FormMessage state={state.error || state.success ? state : removed} />
      <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
        <input type="hidden" name="id" value={unit.id} />
        <Field id={`${id}-label`} name="label" label="Nom" defaultValue={unit.label} error={state.fields?.label} />
        <Field id={`${id}-factor`} name="factor" label={`Contient (en ${stockUnit})`} inputMode="decimal"
          defaultValue={unit.factor} error={state.fields?.factor} />
        <Field id={`${id}-price`} name="price" label="Prix de vente" inputMode="decimal" disabled={!canPrice}
          defaultValue={unit.price} error={state.fields?.price} />
        {canPrice ? <CurrencySelect id={`${id}-currency`} defaultValue={unit.currency} /> : null}
        <div>
          <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
        </div>
      </form>
      <form action={remove}>
        <input type="hidden" name="id" value={unit.id} />
        <SubmitButton size="sm" variant="ghost" pendingLabel="Retrait…">Retirer</SubmitButton>
      </form>
    </li>
  );
}

function NewUnitForm({ productId, stockUnit, canPrice }: { productId: string; stockUnit: string; canPrice: boolean }) {
  const [state, action] = useActionState(addProductUnit, initial);
  return (
    <form action={action} className="space-y-4" noValidate>
      <h3 className="font-semibold">Ajouter une unité de vente</h3>
      <FormMessage state={state} />
      <input type="hidden" name="productId" value={productId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="unit-label" name="label" label="Nom" placeholder="carton de 100" defaultValue={state.values?.label} error={state.fields?.label} />
        <Field id="unit-factor" name="factor" label={`Contient (en ${stockUnit})`} inputMode="decimal"
          defaultValue={state.values?.factor} error={state.fields?.factor} />
        {canPrice ? (
          <>
            <Field id="unit-price" name="price" label="Prix de vente (facultatif)" inputMode="decimal"
              defaultValue={state.values?.price} error={state.fields?.price} />
            <CurrencySelect id="unit-currency" defaultValue={state.values?.currency ?? 'CDF'} />
          </>
        ) : (
          <input type="hidden" name="currency" value="CDF" />
        )}
      </div>
      <SubmitButton pendingLabel="Ajout…">Ajouter l’unité</SubmitButton>
    </form>
  );
}

export function ProductUnits({
  productId,
  stockUnit,
  units,
  canManage,
  canPrice,
}: {
  productId: string;
  stockUnit: string;
  units: UnitView[];
  canManage: boolean;
  canPrice: boolean;
}) {
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Unités de vente</h2>
      <p className="text-sm text-muted-foreground">
        Le stock se compte en « {stockUnit} ». Une unité de vente (carton, rouleau…) dit combien de « {stockUnit} »
        elle contient ; elle peut avoir son propre prix.
      </p>
      {units.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune unité supplémentaire.</p>
      ) : (
        <ul className="space-y-2">
          {units.map((unit) => (
            <UnitRow key={unit.id} unit={unit} stockUnit={stockUnit} canManage={canManage} canPrice={canPrice} />
          ))}
        </ul>
      )}
      {canManage ? <NewUnitForm productId={productId} stockUnit={stockUnit} canPrice={canPrice} /> : null}
    </Card>
  );
}
