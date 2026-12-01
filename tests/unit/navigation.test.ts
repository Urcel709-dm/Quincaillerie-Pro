import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeError } from '@/lib/errors';
import { mobileShortcuts, SCREENS, visibleScreens } from '@/lib/navigation';
import type { Permission } from '@/lib/permissions';

const page = (path: string) => new URL(`../../src/app/${path}/page.tsx`, import.meta.url);
const hrefs = (granted: Permission[]) => visibleScreens(new Set(granted)).map((s) => s.href);

describe('pages et navigation', () => {
  it('toutes les routes du cahier des charges (§9) ont une page', () => {
    const auth = ['login', 'register'].map((p) => `(auth)/${p}`);
    const shop = ['dashboard', 'branches', 'products', 'categories', 'inventory', 'inventory/movements',
      'sales', 'pos', 'invoices', 'customers', 'credits', 'suppliers', 'purchases', 'expenses',
      'cash-register', 'reports', 'employees', 'settings'].map((p) => `(shop)/${p}`);
    for (const path of [...auth, ...shop, 'platform-admin']) {
      expect(existsSync(page(path)), path).toBe(true);
    }
  });

  it('chaque lien mène à une page', () => {
    for (const { href } of SCREENS) expect(existsSync(page(`(shop)${href}`)), href).toBe(true);
  });

  it('n’affiche que les liens autorisés', () => {
    expect(hrefs([])).toEqual([]);
    expect(hrefs(['sales.create'])).toEqual(['/pos', '/printer', '/sync']);
    expect(hrefs(['exchange_rates.manage'])).toEqual(['/settings']);
  });

  it('limite les raccourcis du téléphone à quatre, la vente en premier', () => {
    const cashier: Permission[] = ['dashboard.view', 'products.view', 'stock.view', 'sales.create', 'sales.view', 'cash.operate'];
    expect(mobileShortcuts(new Set(cashier)).map((s) => s.href)).toEqual(['/pos', '/sales', '/inventory', '/cash-register']);
  });
});

describe('messages d’erreur', () => {
  it('montre le message métier, jamais le détail technique', () => {
    expect(describeError({ code: 'QP001', message: 'Stock insuffisant pour « Ciment »' }).detail).toContain('Ciment');
    expect(describeError({ code: '42501', message: 'permission denied for table sales' }).detail).toBeUndefined();
    expect(JSON.stringify(describeError({ code: '23505', message: 'duplicate key "sales_pkey"' }))).not.toContain('sales_pkey');
    expect(describeError({ code: 'toString' }).title).toBe('Une erreur est survenue');
  });
});
