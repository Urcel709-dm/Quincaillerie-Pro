import { describe, expect, it } from 'vitest';
import { rpcMessage } from '@/lib/rpc-errors';
import { formatQty, pickBranch, qtyInput } from '@/lib/stock';
import { adjustSchema, advanceSchema, countLineSchema, settingsSchema, transferSchema } from '@/validations/stock';

const a = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';
const b = '9c1c2c4e-1f5e-4c6e-8d27-0c1f6b8d5b22';
const p = '0d4f7a52-6f2c-4a3e-9d57-2f1c4e8b7a33';

describe('mouvements de stock', () => {
  const base = { branchId: a, productId: p };

  it('accepte une entrée sans motif et normalise la quantité', () => {
    const parsed = adjustSchema.parse({ ...base, kind: 'entry', quantity: '12,5' });
    expect(parsed).toMatchObject({ kind: 'entry', quantity: '12.5', allowNegative: false });
  });

  it('exige un motif pour une perte ou une correction', () => {
    for (const kind of ['exit', 'loss', 'damaged', 'adjustment_up', 'adjustment_down']) {
      const result = adjustSchema.safeParse({ ...base, kind, quantity: '1', reason: ' x ' });
      expect(result.success).toBe(false);
    }
    expect(adjustSchema.safeParse({ ...base, kind: 'loss', quantity: '1', reason: 'Carton mouillé' }).success).toBe(true);
  });

  it('refuse zéro, négatif, texte et plus de trois décimales', () => {
    for (const quantity of ['0', '-3', 'abc', '1,2345', '']) {
      expect(adjustSchema.safeParse({ ...base, kind: 'entry', quantity }).success).toBe(false);
    }
  });

  it('refuse un type inconnu', () => {
    expect(adjustSchema.safeParse({ ...base, kind: 'sale', quantity: '1', reason: 'xxx' }).success).toBe(false);
  });
});

describe('réglages, comptage et transferts', () => {
  it('seuil : zéro permis', () => {
    expect(settingsSchema.parse({ branchId: a, productId: p, minStock: '0', shelf: ' A3 ' })).toMatchObject({ minStock: '0', shelf: 'A3' });
  });

  it('comptage : zéro permis, négatif refusé', () => {
    expect(countLineSchema.safeParse({ countId: a, productId: p, counted: '0' }).success).toBe(true);
    expect(countLineSchema.safeParse({ countId: a, productId: p, counted: '-1' }).success).toBe(false);
  });

  const items = JSON.stringify([{ productId: p, quantity: '3' }]);

  it('transfert : lit la liste de produits', () => {
    const parsed = transferSchema.parse({ fromBranchId: a, toBranchId: b, items });
    expect(parsed.items).toEqual([{ productId: p, quantity: '3' }]);
  });

  it('transfert : même boutique, liste vide ou doublon refusés', () => {
    expect(transferSchema.safeParse({ fromBranchId: a, toBranchId: a, items }).success).toBe(false);
    expect(transferSchema.safeParse({ fromBranchId: a, toBranchId: b, items: '[]' }).success).toBe(false);
    expect(transferSchema.safeParse({ fromBranchId: a, toBranchId: b, items: 'pas du json' }).success).toBe(false);
    const twice = JSON.stringify([{ productId: p, quantity: '1' }, { productId: p, quantity: '2' }]);
    expect(transferSchema.safeParse({ fromBranchId: a, toBranchId: b, items: twice }).success).toBe(false);
  });

  it('étapes d’un transfert : seules les destinations connues passent', () => {
    expect(advanceSchema.safeParse({ id: a, to: 'shipped' }).success).toBe(true);
    expect(advanceSchema.safeParse({ id: a, to: 'draft' }).success).toBe(false);
  });
});

describe('affichage', () => {
  it('formate les quantités', () => {
    expect(formatQty('12.500')).toBe('12,5');
    expect(formatQty(3)).toBe('3');
    expect(qtyInput('12.500')).toBe('12.5');
  });

  it('choisit la boutique demandée, sinon la première', () => {
    const branches = [{ id: a }, { id: b }];
    expect(pickBranch(branches, b)?.id).toBe(b);
    expect(pickBranch(branches, 'inconnue')?.id).toBe(a);
    expect(pickBranch([], undefined)).toBeUndefined();
  });

  it('montre le message d’un stock insuffisant, pas celui d’une erreur technique', () => {
    expect(rpcMessage({ code: 'QP001', message: 'Stock insuffisant pour « Ciment » : disponible 2, demandé 5.' }, 'x')).toMatch(/Ciment/);
    expect(rpcMessage({ code: 'P0002', message: 'relation "x" does not exist' }, 'Repli')).toBe('Repli');
  });
});
