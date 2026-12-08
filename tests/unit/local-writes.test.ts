import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { closeLocalDbs, listOutbox, localDb, outboxStore, queueOp, searchCustomersLocal } from '@/lib/offline/db';
import { buildCustomer, buildExpense, buildPayment, type Writer } from '@/lib/offline/local-writes';
import { buildView, type LocalData } from '@/lib/offline/views';
import { pushOutbox } from '@/lib/sync/engine';
import { nextBatch, type OutboxOp, type ServerStatus } from '@/lib/sync/model';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let n = 100;
const writer = (now = 1000): Writer => ({ userId: 'u1', now, newId: () => id(++n) });
const spaces = (value: string) => value.replace(/\s/g, ' ');
const debt = { saleId: id(1), number: 'A1-000001', currency: 'USD' as const, remaining: 5000n };
const input = { amount: '20', currency: 'USD', method: 'cash', reference: '' };
const must = <T,>(built: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!built.ok) throw new Error(built.error);
  return built.value;
};

describe('saisies hors ligne', () => {
  it('refuse une saisie incomplète ou un règlement trop grand', () => {
    expect(buildCustomer({ name: 'A', phone: '', address: '' }, writer()).ok).toBe(false);
    expect(buildPayment(debt, { ...input, amount: '60' }, null, writer()).ok).toBe(false);
    expect(buildPayment(debt, { ...input, currency: 'CDF' }, null, writer()).ok).toBe(false);
    expect(buildExpense({ branchId: id(9), categoryId: '', description: 'Transport', amount: '5', currency: 'USD', method: 'cash', spentOn: '' }, writer()).ok).toBe(false);
  });

  it('convertit un règlement en francs dans la devise de la vente', () => {
    const op = must(buildPayment(debt, { ...input, amount: '28000', currency: 'CDF' }, { id: id(2), cdfPerUsd: '2800' }, writer()));
    expect(op.payload).toMatchObject({ applied_amount: '10.00', exchange_rate_id: id(2) });
  });

  it('envoie la vente avant son règlement, et le client avant sa vente', async () => {
    const customer = must(buildCustomer({ name: 'Marie', phone: '', address: '' }, writer(1))).op;
    const sale: OutboxOp = { ...customer, opId: id(1), type: 'sale.create', payload: { customer_id: customer.opId }, createdAt: 2 };
    const payment = must(buildPayment(debt, input, null, writer(3)));
    let ops: OutboxOp[] = [payment, sale, customer];
    expect(nextBatch(ops, 'u1').map((o) => o.type)).toEqual(['customer.create']);

    const sent: string[][] = [];
    const answer = (status: ServerStatus) => ({
      push: async (batch: { op_id: string; type: string }[]) => {
        sent.push(batch.map((o) => o.type));
        return batch.map((o) => ({ op_id: o.op_id, status }));
      },
    });
    const store = {
      listOps: async () => ops,
      putOps: async (changed: OutboxOp[]) => {
        ops = ops.map((o) => changed.find((c) => c.opId === o.opId) ?? o);
      },
    };
    await pushOutbox(store, answer('applied'), 'u1');
    expect(sent).toEqual([['customer.create'], ['sale.create'], ['sale.payment']]);

    // Vente refusée : le règlement part quand même, pour qu'un responsable le voie.
    sent.length = 0;
    ops = [sale, payment];
    await pushOutbox(store, answer('conflict'), 'u1');
    expect(sent).toEqual([['sale.create'], ['sale.payment']]);
  });

  it('garde la saisie sur l’appareil et met l’écran à jour aussitôt', async () => {
    const made = must(buildCustomer({ name: 'Joseph Ilunga', phone: '081', address: '' }, writer()));
    await queueOp(made.op, made.customer);
    expect(await searchCustomersLocal('joseph')).toHaveLength(1);
    expect(await listOutbox()).toHaveLength(1);
    expect(await outboxStore.listOps()).toHaveLength(1);
    await localDb().outbox.clear();
    closeLocalDbs();
  });

  it('déduit les règlements en attente, y compris d’une vente pas encore envoyée', () => {
    const saleOp = { opId: id(1), userId: 'u1', type: 'sale.create', state: 'pending', payload: {}, createdAt: 1 } as unknown as OutboxOp;
    const payment = must(buildPayment(debt, input, null, writer(2)));
    const data: LocalData = {
      branchId: id(9), userId: 'u1', products: [], stocks: [], customers: [], categories: [], ops: [saleOp, payment],
      localSales: [{ saleId: id(1), opId: id(1), number: 'A1-000001', createdAt: 1, currency: 'USD', total: 80, receipt: { balance: 50, customer: { name: 'Marie' } } }],
      history: { sales: [], purchases: [], suppliers: [], expense_categories: [], expenses: [], movements: [] },
    };
    const view = buildView('credits', data);
    expect(view.rows[0]).toMatchObject({ title: 'Marie', flag: 'En attente d’envoi' });
    expect(spaces(view.rows[0]!.value)).toBe('30,00 $');
    expect(view.rows[0]!.debt?.remaining).toBe(3000n);
  });

  it('montre la dépense en attente à son auteur seulement', () => {
    const op = must(buildExpense({ branchId: id(9), categoryId: id(3), description: 'Transport', amount: '5', currency: 'USD', method: 'mobile_money', spentOn: '2026-12-08' }, writer()));
    const data: LocalData = {
      branchId: id(9), userId: 'u1', products: [], stocks: [], customers: [], categories: [], ops: [op], localSales: [],
      history: { sales: [], purchases: [], suppliers: [], expense_categories: [{ id: id(3), name: 'Divers' }], expenses: [], movements: [] },
    };
    expect(buildView('expenses', data).rows[0]).toMatchObject({ title: 'Transport', flag: 'En attente d’envoi' });
    expect(buildView('expenses', { ...data, userId: 'u2' }).rows).toEqual([]);
  });
});
