'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { closeCash, openCash, recordCashMovement } from '@/services/cash-actions';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function OpenCashForm({ branchId }: { branchId: string }) {
  const [state, action] = useActionState(openCash, initial);
  return (
    <Card className="space-y-4">
      <h2 className="font-bold">Ouvrir une caisse</h2>
      <p className="text-sm text-muted-foreground">
        Une caisse par devise et par boutique. Comptez le fond de caisse présent dans le tiroir.
      </p>
      <form action={action} className="space-y-4" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="branchId" value={branchId} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Select id="open-currency" name="currency" label="Devise" defaultValue={state.values?.currency ?? 'CDF'} error={state.fields?.currency}>
            <option value="CDF">CDF (franc)</option>
            <option value="USD">USD (dollar)</option>
          </Select>
          <Field id="opening" label="Fond de caisse" inputMode="decimal" defaultValue={state.values?.opening ?? '0'} error={state.fields?.opening} />
          <Field id="label" label="Nom de la caisse" defaultValue={state.values?.label} placeholder="Principale" error={state.fields?.label} />
        </div>
        <SubmitButton pendingLabel="Ouverture…">Ouvrir la caisse</SubmitButton>
      </form>
    </Card>
  );
}

function MovementForm({ sessionId, currency }: { sessionId: string; currency: string }) {
  const [state, action] = useActionState(recordCashMovement, initial);
  const id = `move-${sessionId}`;
  return (
    <form action={action} className="space-y-3" noValidate>
      <h3 className="font-semibold">Entrée ou sortie d’argent</h3>
      <FormMessage state={state} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select id={`${id}-dir`} name="direction" label="Sens" defaultValue={state.values?.direction ?? 'out'} error={state.fields?.direction}>
          <option value="out">Sortie</option>
          <option value="in">Entrée</option>
        </Select>
        <Field id={`${id}-amount`} name="amount" label={`Montant (${currency})`} inputMode="decimal" defaultValue={state.values?.amount} error={state.fields?.amount} />
      </div>
      <Field id={`${id}-desc`} name="description" label="Motif" defaultValue={state.values?.description} error={state.fields?.description} />
      <SubmitButton size="sm" variant="outline" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
    </form>
  );
}

function CloseForm({ sessionId, currency, expected }: { sessionId: string; currency: string; expected: string }) {
  const [state, action] = useActionState(closeCash, initial);
  const id = `close-${sessionId}`;
  return (
    <form action={action} className="space-y-3" noValidate>
      <h3 className="font-semibold">Clôturer la caisse</h3>
      <p className="text-sm text-muted-foreground">Montant attendu : {expected}. Comptez l’argent du tiroir.</p>
      <FormMessage state={state} />
      <input type="hidden" name="sessionId" value={sessionId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-counted`} name="counted" label={`Montant compté (${currency})`} inputMode="decimal" defaultValue={state.values?.counted} error={state.fields?.counted} />
        <Field id={`${id}-note`} name="note" label="Commentaire" hint="Obligatoire s’il y a un écart." defaultValue={state.values?.note} error={state.fields?.note} />
      </div>
      <SubmitButton size="sm" pendingLabel="Clôture…">Clôturer</SubmitButton>
    </form>
  );
}

export type OpenSessionView = {
  id: string;
  label: string;
  currency: string;
  openedAt: string;
  opening: string;
  expected: string;
  entries: { kind: string; amount: string; description: string; at: string }[];
};

export function OpenSessionCard({
  session,
  canMove,
  canClose,
}: {
  session: OpenSessionView;
  canMove: boolean;
  canClose: boolean;
}) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">{session.label} · {session.currency}</h2>
        <span className="text-sm text-muted-foreground">ouverte le {session.openedAt}</span>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">Fond de caisse</dt><dd className="font-semibold">{session.opening}</dd></div>
        <div><dt className="text-muted-foreground">Attendu dans le tiroir</dt><dd className="font-semibold">{session.expected}</dd></div>
      </dl>
      {session.entries.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">Dernières écritures ({session.entries.length})</summary>
          <ul className="mt-2 divide-y rounded-lg border text-sm">
            {session.entries.map((entry, index) => (
              <li key={index} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                <span>{entry.kind}{entry.description ? ` · ${entry.description}` : ''}<span className="block text-xs text-muted-foreground">{entry.at}</span></span>
                <span className="font-semibold">{entry.amount}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        {canMove ? <MovementForm sessionId={session.id} currency={session.currency} /> : null}
        {canClose ? <CloseForm sessionId={session.id} currency={session.currency} expected={session.expected} /> : null}
      </div>
    </Card>
  );
}
