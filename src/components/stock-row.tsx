'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Badge } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatQty, qtyInput } from '@/lib/stock';
import { adjustStock, updateStockSettings } from '@/services/stock';
import type { FormState } from '@/validations/auth';
import { ADJUST_KINDS, ADJUST_LABELS } from '@/validations/stock';

const initial: FormState = {};

export type StockLine = {
  productId: string;
  name: string;
  detail: string;
  unit: string;
  quantity: number | string;
  minStock: number | string;
  shelf: string;
  low: boolean;
};

function AdjustForm({ branchId, line, canNegative }: { branchId: string; line: StockLine; canNegative: boolean }) {
  const [state, action] = useActionState(adjustStock, initial);
  const id = `adjust-${line.productId}`;
  return (
    <form action={action} className="space-y-3" noValidate>
      <h3 className="font-semibold">Mouvement de stock</h3>
      <FormMessage state={state} />
      <input type="hidden" name="branchId" value={branchId} />
      <input type="hidden" name="productId" value={line.productId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select id={`${id}-kind`} name="kind" label="Type" defaultValue={state.values?.kind ?? 'entry'} error={state.fields?.kind}>
          {ADJUST_KINDS.map((kind) => (
            <option key={kind} value={kind}>{ADJUST_LABELS[kind]}</option>
          ))}
        </Select>
        <Field id={`${id}-quantity`} name="quantity" label={`Quantité (${line.unit})`} inputMode="decimal"
          defaultValue={state.values?.quantity} error={state.fields?.quantity} />
      </div>
      <Field id={`${id}-reason`} name="reason" label="Motif" hint="Obligatoire sauf pour une entrée ou un stock de départ."
        defaultValue={state.values?.reason} error={state.fields?.reason} />
      {canNegative ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="allowNegative" className="size-4 accent-primary" />
          Autoriser un stock négatif
        </label>
      ) : null}
      <SubmitButton size="sm" pendingLabel="Enregistrement…">Enregistrer le mouvement</SubmitButton>
    </form>
  );
}

function SettingsForm({ branchId, line }: { branchId: string; line: StockLine }) {
  const [state, action] = useActionState(updateStockSettings, initial);
  const id = `settings-${line.productId}`;
  return (
    <form action={action} className="space-y-3" noValidate>
      <h3 className="font-semibold">Seuil d’alerte et emplacement</h3>
      <FormMessage state={state} />
      <input type="hidden" name="branchId" value={branchId} />
      <input type="hidden" name="productId" value={line.productId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-min`} name="minStock" label="Seuil de stock bas" inputMode="decimal"
          defaultValue={qtyInput(line.minStock)} error={state.fields?.minStock} />
        <Field id={`${id}-shelf`} name="shelf" label="Emplacement (rayon)" defaultValue={line.shelf} error={state.fields?.shelf} />
      </div>
      <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Enregistrer les réglages</SubmitButton>
    </form>
  );
}

export function StockRowView({
  branchId,
  line,
  canAdjust,
  canSettings,
  canNegative,
}: {
  branchId: string;
  line: StockLine;
  canAdjust: boolean;
  canSettings: boolean;
  canNegative: boolean;
}) {
  const open = canAdjust || canSettings;
  const summary = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>
        <span className="block font-semibold">{line.name}</span>
        <span className="block text-xs text-muted-foreground">{line.detail}</span>
      </span>
      <span className="flex items-center gap-2 text-sm">
        {line.low ? <Badge className="bg-destructive/10 text-destructive">{Number(line.quantity) <= 0 ? 'Rupture' : 'Stock bas'}</Badge> : null}
        <span className="font-semibold">{formatQty(line.quantity)} {line.unit}</span>
      </span>
    </div>
  );
  if (!open) return <li className="px-4 py-3">{summary}</li>;
  return (
    <li>
      <details className="group">
        <summary className="cursor-pointer list-none px-4 py-3 hover:bg-muted">{summary}</summary>
        <div className="grid gap-6 border-t bg-muted/40 px-4 py-4 lg:grid-cols-2">
          {canAdjust ? <AdjustForm branchId={branchId} line={line} canNegative={canNegative} /> : null}
          {canSettings ? <SettingsForm branchId={branchId} line={line} /> : null}
        </div>
      </details>
    </li>
  );
}
