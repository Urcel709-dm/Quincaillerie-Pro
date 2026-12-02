import { describe, expect, it } from 'vitest';
import { buildLocalSale, type LocalSaleInput } from '@/lib/offline/local-sale';
import { fold, mapRows, toLocalCustomer, toLocalProduct, toLocalRate, toLocalStock, toLocalUnit } from '@/lib/offline/rows';
import { receiptSchema } from '@/lib/printer/receipt';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('lignes reçues du serveur', () => {
  it('convertit un produit et prépare la recherche sans accents ni majuscules', () => {
    const product = toLocalProduct({
      id: id(1), name: 'Pointe Élevée', sku: 'PT-1', barcode: '123', brand: 'Acme', unit: 'kg',
      decimals_allowed: true, sale_price: 2500.5, sale_currency: 'CDF', archived_at: null,
    });
    expect(product).toMatchObject({ id: id(1), price: '2500.50', currency: 'CDF', decimals: true, archived: false });
    expect(product?.search).toContain('pointe elevee');
    expect(product?.search).toContain('acme');
  });

  it('refuse une ligne mal formée au lieu de la copier', () => {
    expect(toLocalProduct({ id: 'pas-un-uuid', name: 'x' })).toBeNull();
    expect(mapRows([{ id: 'x' }, { id: id(2), name: 'Marteau', unit: 'pièce', decimals_allowed: false, sale_currency: 'USD' }], toLocalProduct)).toHaveLength(1);
  });

  it('un produit archivé est marqué, pas supprimé', () => {
    const product = toLocalProduct({ id: id(1), name: 'A', unit: 'pièce', decimals_allowed: false, sale_currency: 'CDF', archived_at: '2026-01-01T00:00:00Z' });
    expect(product?.archived).toBe(true);
  });

  it('garde le prix propre à la boutique seulement s’il est complet', () => {
    const base = { product_id: id(1), branch_id: id(9), quantity: '12.5' };
    expect(toLocalStock({ ...base, sale_price: 10, sale_currency: 'USD' })).toMatchObject({ key: `${id(9)}:${id(1)}`, quantity: 12.5, price: '10.00', currency: 'USD' });
    expect(toLocalStock({ ...base, sale_price: 10, sale_currency: null })).toMatchObject({ price: null, currency: null });
  });

  it('convertit unités, clients et taux', () => {
    expect(toLocalUnit({ id: id(3), product_id: id(1), label: 'Carton', factor: '12.000', sale_price: 100, sale_currency: 'CDF' })).toMatchObject({ factor: '12', price: '100.00' });
    expect(toLocalCustomer({ id: id(4), name: 'Élie Kabila', phone: '+243 81' })?.search).toBe('elie kabila +243 81');
    expect(toLocalRate({ id: id(5), cdf_per_usd: '2800.000000', effective_at: '2026-12-01T08:00:00Z' })).toMatchObject({ cdfPerUsd: '2800.000000' });
    expect(fold('Éléphant')).toBe('elephant');
  });
});

const base = (patch: Partial<LocalSaleInput> = {}): LocalSaleInput => ({
  saleId: id(10),
  idempotencyKey: id(11),
  deviceCode: 'A1',
  counter: 12,
  soldAt: new Date('2026-12-02T10:00:00Z'),
  currency: 'CDF',
  customer: null,
  items: [
    { productId: id(1), name: 'Pointe', unitLabel: 'kg', quantity: '2,5', unitPrice: '1000', factor: 1 },
    { productId: id(2), unitId: id(3), name: 'Clou', unitLabel: 'carton', quantity: '1', unitPrice: '500', factor: 12 },
  ],
  payments: [
    { kind: 'payment', method: 'cash', currency: 'CDF', amount: '4000' },
    { kind: 'change', method: 'cash', currency: 'CDF', amount: '1000' },
  ],
  rate: { id: id(20), cdfPerUsd: '2800' },
  company: { name: 'Quincaillerie Test' },
  branch: { name: 'Gombe', address: null, phone: null },
  cashier: 'Alice',
  ...patch,
});

describe('vente gardée sur l’appareil', () => {
  it('numérote avec le code de l’appareil', () => {
    expect(buildLocalSale(base()).number).toBe('A1-000012');
  });

  it('construit la charge attendue par le serveur', () => {
    const { payload } = buildLocalSale(base());
    expect(payload).toMatchObject({
      sale_id: id(10),
      idempotency_key: id(11),
      currency: 'CDF',
      customer_id: null,
      sold_at: '2026-12-02T10:00:00.000Z',
      exchange_rate_id: id(20),
      provisional_number: 'A1-000012',
    });
    expect(payload.items).toEqual([
      { product_id: id(1), unit_id: null, quantity: '2,5', unit_price: '1000', unit_factor: 1 },
      { product_id: id(2), unit_id: id(3), quantity: '1', unit_price: '500', unit_factor: 12 },
    ]);
    expect(payload.payments).toHaveLength(2);
  });

  it('calcule le reçu comme la base : lignes, total, encaissé, monnaie rendue', () => {
    const { receipt } = buildLocalSale(base());
    expect(receipt.lines.map((line) => line.total)).toEqual([2500, 500]);
    expect(receipt).toMatchObject({ subtotal: 3000, discount: 0, total: 3000, paid: 3000, balance: 0, cdf_per_usd: 2800 });
    expect(receipt.lines[0]?.quantity).toBe(2.5);
  });

  it('le reçu provisoire respecte le format d’impression', () => {
    expect(receiptSchema.safeParse(buildLocalSale(base()).receipt).success).toBe(true);
  });

  it('une vente à crédit laisse un solde et garde le client', () => {
    const { receipt } = buildLocalSale(
      base({
        customer: { id: id(30), name: 'Marie', phone: null },
        payments: [{ kind: 'payment', method: 'cash', currency: 'CDF', amount: '1000' }],
        discount: '500',
      }),
    );
    expect(receipt).toMatchObject({ subtotal: 3000, discount: 500, total: 2500, paid: 1000, balance: 1500 });
    expect(receipt.customer?.name).toBe('Marie');
  });

  it('un paiement en dollars est converti au taux du jour', () => {
    const { receipt } = buildLocalSale(
      base({
        items: [{ productId: id(1), name: 'Pointe', unitLabel: 'kg', quantity: '1', unitPrice: '2800', factor: 1 }],
        payments: [{ kind: 'payment', method: 'cash', currency: 'USD', amount: '1' }],
      }),
    );
    expect(receipt).toMatchObject({ total: 2800, paid: 2800, balance: 0 });
  });

  it('refuse une ligne invalide plutôt que d’enregistrer une vente fausse', () => {
    expect(() => buildLocalSale(base({ items: [{ productId: id(1), name: 'A', unitLabel: 'kg', quantity: 'abc', unitPrice: '10', factor: 1 }] }))).toThrow();
  });
});
