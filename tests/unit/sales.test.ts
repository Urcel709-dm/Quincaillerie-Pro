import { describe, expect, it } from 'vitest';
import { parseAmount, parseRate } from '@/lib/money';
import { lineTotal, paidIn, parseQty, subtotalOf, suggestedPrice } from '@/lib/sales';
import {
  cancelSaleSchema,
  cashMovementSchema,
  closeCashSchema,
  openCashSchema,
  rateSchema,
  saleSchema,
} from '@/validations/sales';

const id = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';
const p = '0d4f7a52-6f2c-4a3e-9d57-2f1c4e8b7a33';
const key = '9c1c2c4e-1f5e-4c6e-8d27-0c1f6b8d5b22';

const minor = (text: string) => parseAmount(text)!;

describe('panier', () => {
  it('lit une quantité à trois décimales', () => {
    expect(parseQty('2,5')).toBe(2500n);
    expect(parseQty('12')).toBe(12000n);
    expect(parseQty('0,001')).toBe(1n);
    for (const bad of ['0', '', 'abc', '1,2345', '-1']) expect(parseQty(bad)).toBeNull();
  });

  it('arrondit une ligne au centime, demi vers le haut, comme la base', () => {
    expect(lineTotal(2500n, minor('1,25'))).toBe(minor('3,13'));
    expect(lineTotal(3000n, minor('28000'))).toBe(minor('84000'));
    expect(lineTotal(1n, minor('1,00'))).toBe(0n);
    expect(lineTotal(500n, minor('0,01'))).toBe(1n);
  });

  it('additionne les lignes', () => {
    expect(
      subtotalOf([
        { quantity: 2000n, price: minor('10,50') },
        { quantity: 1500n, price: minor('3') },
      ]),
    ).toBe(minor('25,50'));
  });

  it('propose le prix du catalogue, converti au taux en vigueur', () => {
    const rate = parseRate('2800')!;
    expect(suggestedPrice({ price: '28000.00', currency: 'CDF' }, 'CDF', rate)).toBe(minor('28000'));
    expect(suggestedPrice({ price: '10.00', currency: 'USD' }, 'CDF', rate)).toBe(minor('28000'));
    expect(suggestedPrice({ price: '28000.00', currency: 'CDF' }, 'USD', rate)).toBe(minor('10'));
    // Sans taux ou sans prix : rien n'est inventé.
    expect(suggestedPrice({ price: '10.00', currency: 'USD' }, 'CDF', null)).toBeNull();
    expect(suggestedPrice({ price: null, currency: 'CDF' }, 'CDF', rate)).toBeNull();
  });

  it('convertit les paiements dans la devise de la vente', () => {
    const rate = parseRate('2800')!;
    const payments = [
      { kind: 'payment' as const, currency: 'CDF' as const, amount: minor('14000') },
      { kind: 'payment' as const, currency: 'USD' as const, amount: minor('5') },
    ];
    expect(paidIn(payments, 'CDF', rate)).toBe(minor('28000'));
    expect(paidIn(payments, 'USD', rate)).toBe(minor('10'));
    expect(paidIn(payments, 'CDF', null)).toBe(minor('14000'));
  });
});

describe('validation d’une vente', () => {
  const base = {
    saleId: id,
    idempotencyKey: key,
    branchId: id,
    currency: 'CDF',
    items: [{ productId: p, quantity: '2,5', unitPrice: '1 250,5' }],
    payments: [{ kind: 'payment', method: 'cash', currency: 'CDF', amount: '3 000' }],
  };

  it('normalise quantités et montants', () => {
    const parsed = saleSchema.parse(base);
    expect(parsed.items[0]).toMatchObject({ quantity: '2.5', unitPrice: '1250.50' });
    expect(parsed.payments[0]).toMatchObject({ amount: '3000.00' });
    expect(parsed.discount).toBeUndefined();
  });

  it('refuse un panier vide, une devise ou un mode inconnus, un montant nul', () => {
    expect(saleSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(saleSchema.safeParse({ ...base, currency: 'EUR' }).success).toBe(false);
    expect(saleSchema.safeParse({ ...base, payments: [{ kind: 'payment', method: 'chèque', currency: 'CDF', amount: '5' }] }).success).toBe(false);
    expect(saleSchema.safeParse({ ...base, payments: [{ kind: 'payment', method: 'cash', currency: 'CDF', amount: '0' }] }).success).toBe(false);
    expect(saleSchema.safeParse({ ...base, items: [{ productId: p, quantity: '0', unitPrice: '5' }] }).success).toBe(false);
  });

  it('accepte une vente sans paiement (préparée ou à crédit)', () => {
    expect(saleSchema.safeParse({ ...base, payments: [] }).success).toBe(true);
  });
});

describe('caisse et taux', () => {
  it('ouverture : fond à zéro par défaut, nom par défaut', () => {
    expect(openCashSchema.parse({ branchId: id, currency: 'USD', opening: '' })).toEqual({
      branchId: id,
      currency: 'USD',
      opening: '0.00',
      label: 'Principale',
    });
    expect(openCashSchema.safeParse({ branchId: id, currency: 'USD', opening: '-5' }).success).toBe(false);
  });

  it('mouvement : sens, montant positif et motif obligatoires', () => {
    expect(cashMovementSchema.safeParse({ sessionId: id, direction: 'out', amount: '50', description: 'Courses' }).success).toBe(true);
    expect(cashMovementSchema.safeParse({ sessionId: id, direction: 'out', amount: '0', description: 'Courses' }).success).toBe(false);
    expect(cashMovementSchema.safeParse({ sessionId: id, direction: 'out', amount: '50', description: 'ab' }).success).toBe(false);
    expect(cashMovementSchema.safeParse({ sessionId: id, direction: 'x', amount: '50', description: 'Courses' }).success).toBe(false);
  });

  it('clôture : le montant compté peut être zéro', () => {
    expect(closeCashSchema.parse({ sessionId: id, counted: '0' }).counted).toBe('0.00');
    expect(closeCashSchema.safeParse({ sessionId: id, counted: 'abc' }).success).toBe(false);
  });

  it('taux : positif, six décimales au plus', () => {
    expect(rateSchema.parse({ rate: '2 800,5' }).rate).toBe('2800.5');
    for (const rate of ['0', '-1', 'abc', '1,1234567']) expect(rateSchema.safeParse({ rate }).success).toBe(false);
  });

  it('annulation : motif obligatoire', () => {
    expect(cancelSaleSchema.safeParse({ saleId: id, reason: 'x', refundMethod: 'cash' }).success).toBe(false);
    expect(cancelSaleSchema.safeParse({ saleId: id, reason: 'Erreur de prix', refundMethod: 'cash' }).success).toBe(true);
  });
});
