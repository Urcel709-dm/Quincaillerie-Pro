'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { latestRate, queueOp } from '@/lib/offline/db';
import { buildCustomer, buildExpense, buildPayment, type Built, type Debt, type Writer } from '@/lib/offline/local-writes';
import { formatMoney, toDecimalString } from '@/lib/money';
import { METHOD_LABELS, PAYMENT_METHODS } from '@/lib/sales';

type Values = Record<string, string>;

/** Formulaire commun : saisie → contrôle → file d'attente. `done` reçoit le message. */
function LocalForm({
  title,
  userId,
  onClose,
  onSaved,
  save,
  children,
}: {
  title: string;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
  save: (values: Values, writer: Writer) => Promise<Built<unknown>>;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v)]));
    try {
      const result = await save(values, { userId, now: Date.now(), newId: () => crypto.randomUUID() });
      if (result.ok) onSaved();
      else setError(result.error);
    } catch {
      setError('La saisie n’a pas pu être gardée sur l’appareil (espace de stockage plein ou refusé ?).');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="font-bold">{title}</h2>
        <div className="grid gap-3 sm:grid-cols-2">{children}</div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>Enregistrer</Button>
          <Button type="button" variant="outline" onClick={onClose}>Fermer</Button>
        </div>
      </form>
    </Card>
  );
}

type Common = { userId: string; onClose: () => void; onSaved: () => void };

const Money = ({ currency }: { currency?: string }) => (
  <>
    <Field id="amount" label="Montant" inputMode="decimal" autoComplete="off" required />
    <Select id="currency" label="Devise" defaultValue={currency ?? 'CDF'}>
      <option value="CDF">CDF</option>
      <option value="USD">USD</option>
    </Select>
    <Select id="method" label="Mode de paiement" defaultValue="cash">
      {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{METHOD_LABELS[method]}</option>)}
    </Select>
  </>
);

export function CustomerForm(props: Common) {
  return (
    <LocalForm {...props} title="Nouveau client" save={async (v, writer) => {
      const built = buildCustomer({ name: v.name ?? '', phone: v.phone ?? '', address: v.address ?? '' }, writer);
      if (built.ok) await queueOp(built.value.op, built.value.customer);
      return built;
    }}>
      <Field id="name" label="Nom" required />
      <Field id="phone" label="Téléphone" type="tel" />
      <Field id="address" label="Adresse" />
    </LocalForm>
  );
}

export function PaymentForm({ debt, who, ...props }: Common & { debt: Debt; who: string }) {
  return (
    <LocalForm {...props} title={`Encaisser · ${who} · ${debt.number} · reste ${formatMoney(debt.remaining, debt.currency)}`}
      save={async (v, writer) => {
        const built = buildPayment(
          debt,
          { amount: v.amount ?? '', currency: v.currency ?? '', method: v.method ?? '', reference: v.reference ?? '' },
          await latestRate(),
          writer,
        );
        if (built.ok) await queueOp(built.value);
        return built;
      }}>
      <Money currency={debt.currency} />
      <Field id="reference" label="Référence (facultatif)" hint={`Reste dû : ${toDecimalString(debt.remaining)} ${debt.currency}`} />
    </LocalForm>
  );
}

export function ExpenseForm({ branchId, categories, ...props }: Common & { branchId: string; categories: { id: string; name: string }[] }) {
  return (
    <LocalForm {...props} title="Nouvelle dépense" save={async (v, writer) => {
      const built = buildExpense(
        { branchId, categoryId: v.categoryId ?? '', description: v.description ?? '', amount: v.amount ?? '', currency: v.currency ?? '', method: v.method ?? '', spentOn: v.spentOn ?? '' },
        writer,
      );
      if (built.ok) await queueOp(built.value);
      return built;
    }}>
      <Select id="categoryId" label="Catégorie" required defaultValue="">
        <option value="">Choisir…</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </Select>
      <Field id="description" label="Description" required />
      <Money />
      <Field id="spentOn" label="Date" type="date" hint="Vide : aujourd’hui. Le justificatif se joint seulement en ligne." />
    </LocalForm>
  );
}
