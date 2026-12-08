// Saisies faites sans réseau : nouveau client, règlement d'un crédit, dépense.
// Fonctions pures : elles contrôlent la saisie (mêmes règles que les écrans en
// ligne) et préparent l'opération de la file. Le serveur revérifie tout.

import { paidIn, rateFrom } from '@/lib/sales';
import { formatMoney, parseAmount, toDecimalString, type Currency, type Minor } from '@/lib/money';
import type { LocalCustomer } from '@/lib/offline/rows';
import { fold } from '@/lib/offline/rows';
import type { OpType, OutboxOp } from '@/lib/sync/model';
import { fieldErrors } from '@/validations/auth';
import { expenseSchema } from '@/validations/expenses';
import { customerSchema } from '@/validations/parties';
import { salePaymentSchema } from '@/validations/sales';

export type Writer = { userId: string; now: number; newId: () => string };

export type Built<T> = { ok: true; value: T } | { ok: false; error: string };

const problem = (error: Parameters<typeof fieldErrors>[0]): { ok: false; error: string } => ({
  ok: false,
  error: Object.values(fieldErrors(error))[0] ?? 'Saisie invalide.',
});

const operation = (writer: Writer, opId: string, type: OpType, label: string, payload: Record<string, unknown>): OutboxOp => ({
  opId,
  userId: writer.userId,
  type,
  payload,
  state: 'pending',
  attempts: 0,
  errorCode: null,
  lastError: null,
  createdAt: writer.now,
  label,
});

/** Le serveur ne reçoit que le nom, le téléphone et l'adresse par cette voie. */
export function buildCustomer(
  input: { name: string; phone: string; address: string },
  writer: Writer,
): Built<{ op: OutboxOp; customer: LocalCustomer }> {
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const { name, phone, address } = parsed.data;
  // L'opération porte l'identifiant du client : une vente qui le cite sait qu'elle doit l'attendre.
  const id = writer.newId();
  return {
    ok: true,
    value: {
      op: operation(writer, id, 'customer.create', `Client ${name}`, {
        customer_id: id,
        name,
        phone: phone ?? null,
        address: address ?? null,
      }),
      customer: { id, name, phone: phone ?? null, archived: false, search: fold(`${name} ${phone ?? ''}`) },
    },
  };
}

export type Debt = { saleId: string; number: string; currency: Currency; remaining: Minor };

export function buildPayment(
  debt: Debt,
  input: { amount: string; currency: string; method: string; reference: string },
  rate: { id: string; cdfPerUsd: string } | null,
  writer: Writer,
): Built<OutboxOp> {
  const key = writer.newId();
  const parsed = salePaymentSchema.safeParse({ ...input, saleId: debt.saleId, idempotencyKey: key });
  if (!parsed.success) return problem(parsed.error);
  const d = parsed.data;
  const amount = parseAmount(d.amount) ?? 0n;
  const foreign = d.currency !== debt.currency;
  if (foreign && !rate) return { ok: false, error: 'Aucun taux de change sur cet appareil : encaissez dans la devise de la vente.' };
  const applied = paidIn([{ kind: 'payment', currency: d.currency, amount }], debt.currency, rate ? rateFrom(rate.cdfPerUsd) : null);
  // Après conversion, l'arrondi peut dépasser d'un rien : le serveur applique sa tolérance.
  const limit = foreign ? debt.remaining + debt.remaining / 100n : debt.remaining;
  if (applied > limit) return { ok: false, error: `Le règlement dépasse le reste dû (${formatMoney(debt.remaining, debt.currency)}).` };
  return {
    ok: true,
    value: operation(writer, key, 'sale.payment', `Règlement ${debt.number} : ${formatMoney(amount, d.currency)}`, {
      sale_id: d.saleId,
      idempotency_key: key,
      paid_at: new Date(writer.now).toISOString(),
      exchange_rate_id: rate?.id ?? null,
      // Information de l'appareil, pour afficher le reste dû ; le serveur l'ignore.
      applied_amount: toDecimalString(applied > debt.remaining ? debt.remaining : applied),
      payments: [{ kind: 'payment', method: d.method, currency: d.currency, amount: d.amount, reference: d.reference ?? null }],
    }),
  };
}

export function buildExpense(
  input: { branchId: string; categoryId: string; description: string; amount: string; currency: string; method: string; spentOn: string },
  writer: Writer,
): Built<OutboxOp> {
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success) return problem(parsed.error);
  const d = parsed.data;
  const id = writer.newId();
  return {
    ok: true,
    value: operation(writer, id, 'expense.create', `Dépense ${d.description}`, {
      expense_id: id,
      idempotency_key: id,
      category_id: d.categoryId,
      description: d.description,
      amount: d.amount,
      currency: d.currency,
      method: d.method,
      spent_on: d.spentOn ?? new Date(writer.now).toISOString().slice(0, 10),
    }),
  };
}
