import { describe, expect, it } from 'vitest';
import { supplierDebt } from '@/lib/purchases';
import { customerSchema, purchaseSchema, supplierPaymentSchema, supplierSchema } from '@/validations/parties';

const id = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';
const p = '0d4f7a52-6f2c-4a3e-9d57-2f1c4e8b7a33';

describe('fiches clients et fournisseurs', () => {
  it('exige un nom et nettoie les champs vides', () => {
    expect(customerSchema.safeParse({ name: ' ' }).success).toBe(false);
    const ok = customerSchema.parse({ name: ' Jean ', phone: '', email: '' });
    expect(ok).toMatchObject({ name: 'Jean' });
    expect(ok.phone).toBeUndefined();
    expect(ok.email).toBeUndefined();
  });

  it('refuse une adresse e-mail invalide', () => {
    expect(customerSchema.safeParse({ name: 'Jean', email: 'pas-un-mail' }).success).toBe(false);
    expect(supplierSchema.safeParse({ name: 'Ets Kasa', email: 'kasa@exemple.cd', contactName: 'Mme Kasa' }).success).toBe(true);
  });
});

describe('achat', () => {
  const base = {
    branchId: id,
    supplierId: p,
    currency: 'USD',
    status: 'ordered',
    items: JSON.stringify([{ productId: p, quantity: '2,5', unitCost: '1 250,5' }]),
  };

  it('normalise quantités et prix', () => {
    const parsed = purchaseSchema.parse(base);
    expect(parsed.items[0]).toMatchObject({ quantity: '2.5', unitCost: '1250.50' });
  });

  it('refuse un achat vide, des lignes illisibles ou un état inconnu', () => {
    expect(purchaseSchema.safeParse({ ...base, items: '[]' }).success).toBe(false);
    expect(purchaseSchema.safeParse({ ...base, items: 'oups' }).success).toBe(false);
    expect(purchaseSchema.safeParse({ ...base, status: 'received' }).success).toBe(false);
    expect(purchaseSchema.safeParse({ ...base, items: JSON.stringify([{ productId: p, quantity: '0', unitCost: '5' }]) }).success).toBe(false);
  });

  it('accepte un prix d’achat vide comme zéro', () => {
    const parsed = purchaseSchema.parse({ ...base, items: JSON.stringify([{ productId: p, quantity: '1', unitCost: '' }]) });
    expect(parsed.items[0]?.unitCost).toBe('0.00');
  });
});

describe('règlement fournisseur', () => {
  it('exige un montant positif et un mode connu', () => {
    const ok = { purchaseId: id, method: 'cash', currency: 'CDF', amount: '1 000' };
    expect(supplierPaymentSchema.parse(ok).amount).toBe('1000.00');
    expect(supplierPaymentSchema.safeParse({ ...ok, amount: '0' }).success).toBe(false);
    expect(supplierPaymentSchema.safeParse({ ...ok, method: 'chèque' }).success).toBe(false);
  });
});

describe('dette fournisseur', () => {
  it('additionne le reste dû par devise, sans brouillons ni achats annulés', () => {
    const debt = supplierDebt([
      { status: 'received', currency: 'CDF', total: 100000, paid_total: 40000.1 },
      { status: 'ordered', currency: 'USD', total: 50.25, paid_total: 0 },
      { status: 'draft', currency: 'USD', total: 999, paid_total: 0 },
      { status: 'cancelled', currency: 'CDF', total: 999, paid_total: 0 },
    ]);
    expect(debt.CDF).toBe(5999990n);
    expect(debt.USD).toBe(5025n);
  });
});
