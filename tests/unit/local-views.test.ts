import { describe, expect, it } from 'vitest';
import { toLocalProduct, toLocalStock } from '@/lib/offline/rows';
import { buildView, searchRows, sectionOfPath, visibleSections, type LocalData } from '@/lib/offline/views';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const spaces = (value: string) => value.replace(/\s/g, ' ');

const data = (change: Partial<LocalData> = {}): LocalData => ({
  branchId: id(9),
  userId: 'u1',
  products: [
    toLocalProduct({ id: id(1), name: 'Ciment', unit: 'sac', decimals_allowed: false, sale_price: 10, sale_currency: 'USD', category_id: id(3) })!,
  ],
  stocks: [toLocalStock({ product_id: id(1), branch_id: id(9), quantity: 12, min_stock: 10 })!],
  customers: [{ id: id(2), name: 'Éric', phone: '099', archived: false, search: 'eric 099' }],
  categories: [{ id: id(3), name: 'Maçonnerie' }],
  ops: [],
  localSales: [],
  history: { sales: [], purchases: [], suppliers: [], expense_categories: [], expenses: [], movements: [] },
  ...change,
});

const pending = { opId: 'o1', state: 'pending', type: 'sale.create', payload: { items: [{ product_id: id(1), quantity: '3' }] } } as never;
const sale = (n: number, change: Record<string, unknown>) => ({ id: id(n), number: `V-${n}`, customer_id: id(2), status: 'completed', sold_at: '2026-12-01T10:00:00Z', total: 100, balance_due: 0, currency: 'USD', items: [], ...change });

describe('consultation depuis l’appareil', () => {
  it('ne montre que les rubriques permises', () => {
    expect(visibleSections('seller sales.view products.view').map((s) => s.id)).toEqual(['products', 'sales']);
    expect(visibleSections(undefined)).toEqual([]);
    expect(sectionOfPath('/inventory')).toBe('inventory');
    expect(sectionOfPath('/inventory/counts')).toBeNull();
  });

  it('affiche prix et catégorie, et cherche sans les accents', () => {
    const { rows } = buildView('products', data());
    expect(spaces(rows[0]!.value)).toBe('10,00 $ / sac');
    expect(rows[0]!.details).toBe('Maçonnerie');
    expect(searchRows(rows, 'MACONNERIE cim')).toHaveLength(1);
    expect(searchRows(rows, 'clou')).toHaveLength(0);
  });

  it('déduit les ventes en attente du stock et signale le seuil', () => {
    expect(buildView('inventory', data()).rows[0]).toMatchObject({ value: '12 sac', flag: undefined });
    expect(buildView('inventory', data({ ops: [pending] })).rows[0]).toMatchObject({ value: '9 sac', flag: 'Stock faible' });
  });

  it('montre la vente en attente une seule fois, puis celle reçue du serveur', () => {
    const local = { saleId: id(5), opId: 'o1', number: 'KIN-1', createdAt: Date.parse('2026-12-02'), currency: 'USD' as const, total: 30.5 };
    expect(buildView('sales', data({ ops: [pending], localSales: [local] })).rows).toMatchObject([{ title: 'KIN-1', flag: 'En attente d’envoi' }]);
    expect(spaces(buildView('sales', data({ ops: [pending], localSales: [local] })).rows[0]!.value)).toBe('30,50 $');
    const both = data({ ops: [pending], localSales: [local], history: { ...data().history, sales: [sale(5, {})] } });
    expect(buildView('sales', both).rows).toHaveLength(1);
  });

  it('totalise les créances par devise, sans les ventes annulées ou soldées', () => {
    const sales = [
      sale(1, { balance_due: 20, due_date: '2026-11-01' }),
      sale(2, { balance_due: 5000, currency: 'CDF' }),
      sale(3, { balance_due: 0 }),
      sale(4, { balance_due: 9, status: 'cancelled' }),
    ];
    const view = buildView('credits', data({ history: { ...data().history, sales } }), '2026-12-08');
    expect(view.rows).toHaveLength(2);
    expect(view.totals.map(spaces)).toEqual(['Reste à encaisser : 5 000 FC', 'Reste à encaisser : 20,00 $']);
    expect(view.rows.find((r) => r.flag === 'En retard')?.title).toBe('Éric');
  });
});
