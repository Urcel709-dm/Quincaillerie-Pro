// Miroir du catalogue de la base (migration 0001). Un test compare les deux.
// Ces valeurs servent à l'affichage : la protection est assurée par la base.

export const ROLES = ['owner', 'manager', 'cashier', 'seller'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Propriétaire',
  manager: 'Gérant',
  cashier: 'Caissier',
  seller: 'Vendeur',
};

export const PERMISSIONS = [
  'dashboard.view',
  'reports.view',
  'reports.export',
  'products.view',
  'products.manage',
  'products.view_cost',
  'prices.edit',
  'stock.view',
  'stock.adjust',
  'stock.count',
  'stock.transfer',
  'stock.allow_negative',
  'sales.create',
  'sales.view',
  'sales.view_all',
  'sales.discount',
  'sales.discount_unlimited',
  'sales.price_override',
  'sales.credit',
  'sales.cancel',
  'sales.return',
  'payments.record',
  'customers.view',
  'customers.manage',
  'suppliers.view',
  'suppliers.manage',
  'purchases.view',
  'purchases.manage',
  'purchases.receive',
  'supplier_payments.record',
  'expenses.view',
  'expenses.create',
  'expenses.cancel',
  'cash.operate',
  'cash.movements',
  'cash.view_all',
  'exchange_rates.manage',
  'members.manage',
  'branches.manage',
  'settings.manage',
  'audit.view',
  'sync.resolve',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
