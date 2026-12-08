// Consultation depuis l'appareil : données locales → listes à afficher.
// Fonctions pures. Chaque rubrique n'apparaît qu'avec le droit correspondant, et
// les montants de devises différentes ne sont jamais additionnés.

import { formatMoney, fromDatabase, type Currency, type Minor } from '@/lib/money';
import type { HistoryEntity } from '@/lib/offline/history';
import type { Debt } from '@/lib/offline/local-writes';
import { fold, type LocalCustomer, type LocalProduct, type LocalStock } from '@/lib/offline/rows';
import type { Permission } from '@/lib/permissions';
import { PURCHASE_LABELS, type PurchaseStatus } from '@/lib/purchases';
import { estimatedStock, type OutboxOp } from '@/lib/sync/model';

export const SECTIONS = [
  { id: 'products', label: 'Produits', permission: 'products.view' },
  { id: 'inventory', label: 'Stocks', permission: 'stock.view' },
  { id: 'customers', label: 'Clients', permission: 'customers.view' },
  { id: 'sales', label: 'Ventes', permission: 'sales.view' },
  { id: 'credits', label: 'Crédits', permission: 'customers.view' },
  { id: 'suppliers', label: 'Fournisseurs', permission: 'suppliers.view' },
  { id: 'purchases', label: 'Achats', permission: 'purchases.view' },
  { id: 'expenses', label: 'Dépenses', permission: 'expenses.view' },
] as const satisfies readonly { id: string; label: string; permission: Permission }[];

export type Section = (typeof SECTIONS)[number];
export type SectionId = Section['id'];

/** `rights` : « rôle droit droit … », tel que gardé dans le profil de l'appareil. */
export function visibleSections(rights: string | undefined): Section[] {
  const granted = new Set((rights ?? '').split(' ').slice(1));
  return SECTIONS.filter((section) => granted.has(section.permission));
}

/** « /inventory » → la rubrique Stocks (adresse demandée sans réseau). */
export const sectionOfPath = (path: string): SectionId | null =>
  SECTIONS.find((section) => path === `/${section.id}`)?.id ?? null;

type Data = Record<string, unknown>;

export type LocalData = {
  branchId: string;
  userId: string;
  products: LocalProduct[];
  stocks: LocalStock[];
  customers: LocalCustomer[];
  categories: Data[];
  ops: OutboxOp[];
  /** Ventes faites sur cet appareil par la personne (reçus gardés). `total` en unités (12,5), pas en centimes. */
  localSales: {
    saleId: string;
    opId: string;
    number: string;
    createdAt: number;
    currency: Currency;
    total: number;
    receipt?: { balance: number; customer?: { name: string; phone?: string | null } | null };
  }[];
  history: Record<HistoryEntity, Data[]>;
};

export type ViewRow = {
  id: string;
  title: string;
  details: string;
  value: string;
  /** Mention à signaler (stock faible, en retard, en attente…). */
  flag?: string;
  search: string;
  /** Crédit encaissable : reste dû, règlements en attente déduits. */
  debt?: Debt & { who: string };
};

export type View = { rows: ViewRow[]; /** Totaux par devise, déjà écrits. */ totals: string[] };

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): Data[] => (Array.isArray(value) ? (value as Data[]) : []);
const currencyOf = (value: unknown): Currency => (value === 'USD' ? 'USD' : 'CDF');
const minor = (value: unknown): Minor => (typeof value === 'number' || typeof value === 'string' ? fromDatabase(value) : 0n);
const money = (value: unknown, currency: unknown): string => formatMoney(minor(value), currencyOf(currency));
const quantity = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const day = (value: unknown): string => {
  const time = typeof value === 'number' ? value : Date.parse(text(value));
  return Number.isNaN(time) ? '' : new Date(time).toLocaleDateString('fr-FR');
};
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
const names = (rows: readonly Data[]) => new Map(rows.map((row) => [text(row.id), text(row.name)]));
const row = (id: string, title: string, details: string, value: string, flag?: string, extra = ''): ViewRow => ({
  id,
  title,
  details,
  value,
  flag,
  search: fold(`${title} ${details} ${flag ?? ''} ${extra}`),
});

function totals(label: string, amounts: [Currency, Minor][]): string[] {
  return (['CDF', 'USD'] as const).flatMap((currency) => {
    const own = amounts.filter(([c]) => c === currency);
    return own.length ? [`${label} : ${formatMoney(own.reduce((sum, [, amount]) => sum + amount, 0n), currency)}`] : [];
  });
}

/** Plus récent d'abord. */
const latest = (rows: readonly Data[], field: string) => [...rows].sort((a, b) => text(b[field]).localeCompare(text(a[field])));
const byTitle = (rows: ViewRow[]) => rows.sort((a, b) => a.title.localeCompare(b.title, 'fr'));

function productViews(data: LocalData): View {
  const category = names(data.categories);
  const stock = new Map(data.stocks.filter((s) => s.branchId === data.branchId).map((s) => [s.productId, s]));
  const rows = data.products
    .filter((p) => !p.archived)
    .map((p) => {
      const own = stock.get(p.id);
      const price = own?.price ?? p.price;
      const currency = (own?.price != null ? own.currency : null) ?? p.currency;
      return row(
        p.id,
        p.name,
        join(p.categoryId ? category.get(p.categoryId) : null, p.sku) || 'Sans catégorie',
        price === null ? 'Prix à saisir' : `${money(price, currency)} / ${p.unit}`,
        undefined,
        p.search,
      );
    });
  return { rows: byTitle(rows), totals: [] };
}

function stockViews(data: LocalData): View {
  const product = new Map(data.products.map((p) => [p.id, p]));
  const rows = data.stocks.flatMap((s) => {
    const p = product.get(s.productId);
    if (s.branchId !== data.branchId || !p || p.archived) return [];
    const estimate = estimatedStock(s.quantity, s.productId, data.ops);
    const minimum = s.minStock ?? null;
    return [
      row(
        s.key,
        p.name,
        join(p.sku, minimum !== null && `Seuil ${quantity.format(minimum)}`, estimate !== s.quantity && 'ventes en attente déduites'),
        `${quantity.format(estimate)} ${p.unit}`,
        minimum !== null && estimate <= minimum ? 'Stock faible' : undefined,
        p.search,
      ),
    ];
  });
  return { rows: byTitle(rows), totals: [] };
}

function customerViews(data: LocalData): View {
  const state = stateOf(data.ops);
  const rows = data.customers
    .filter((c) => !c.archived && state.get(c.id) !== 'discarded')
    .map((c) => row(c.id, c.name, c.phone ?? 'Sans téléphone', '', OP_FLAG[state.get(c.id) ?? 'synced'], c.search));
  return { rows: byTitle(rows), totals: [] };
}

const OP_FLAG: Partial<Record<OutboxOp['state'], string>> = {
  pending: 'En attente d’envoi',
  syncing: 'Envoi en cours',
  conflict: 'À arbitrer',
  rejected: 'Refusée',
};

const stateOf = (ops: readonly OutboxOp[]) => new Map(ops.map((op) => [op.opId, op.state]));

/** Règlements saisis sur l'appareil que le serveur n'a pas encore appliqués, par vente. */
function paymentsOf(ops: readonly OutboxOp[]): Map<string, { total: Minor; flag: string }> {
  const paid = new Map<string, { total: Minor; flag: string }>();
  for (const op of ops) {
    if (op.type !== 'sale.payment' || op.state === 'synced' || op.state === 'discarded') continue;
    const sale = text(op.payload.sale_id);
    const failed = op.state === 'conflict' || op.state === 'rejected';
    paid.set(sale, {
      total: (paid.get(sale)?.total ?? 0n) + minor(op.payload.applied_amount),
      flag: failed || paid.get(sale)?.flag === 'Règlement à arbitrer' ? 'Règlement à arbitrer' : 'Règlement en attente',
    });
  }
  return paid;
}

const owed = (sale: Data, paid: ReturnType<typeof paymentsOf>): Minor => minor(sale.balance_due) - (paid.get(text(sale.id))?.total ?? 0n);

function saleViews(data: LocalData): View {
  const customer = new Map(data.customers.map((c) => [c.id, c.name]));
  const received = new Set(data.history.sales.map((s) => text(s.id)));
  const state = stateOf(data.ops);
  const paid = paymentsOf(data.ops);
  const waiting = [...data.localSales]
    .sort((a, b) => b.createdAt - a.createdAt)
    .flatMap((sale) => {
      const flag = OP_FLAG[state.get(sale.opId) ?? 'synced'];
      if (!flag || received.has(sale.saleId)) return [];
      return [row(sale.saleId, sale.number, day(sale.createdAt), money(sale.total, sale.currency), flag)];
    });
  const sent = latest(data.history.sales, 'sold_at').map((s) => {
    const items = list(s.items).map((item) => text(item.product_name));
    return row(
      text(s.id),
      text(s.number) || text(s.provisional_number),
      join(day(s.sold_at), customer.get(text(s.customer_id)), items.slice(0, 3).join(', ') + (items.length > 3 ? '…' : '')),
      money(s.total, s.currency),
      s.status === 'cancelled' ? 'Annulée' : owed(s, paid) > 0n ? `Reste ${formatMoney(owed(s, paid), currencyOf(s.currency))}` : undefined,
      join(text(s.provisional_number), items.join(' ')),
    );
  });
  return { rows: [...waiting, ...sent], totals: [] };
}

function creditViews(data: LocalData, today: string): View {
  const customer = new Map(data.customers.map((c) => [c.id, c]));
  const paid = paymentsOf(data.ops);
  const state = stateOf(data.ops);
  const received = new Set(data.history.sales.map((s) => text(s.id)));
  const credit = (
    debt: Debt & { who: string },
    details: string,
    flag: string | undefined,
  ): ViewRow => ({
    ...row(debt.saleId, debt.who, details, formatMoney(debt.remaining, debt.currency), flag),
    debt,
  });

  const waiting = data.localSales.flatMap((sale) => {
    const status = OP_FLAG[state.get(sale.opId) ?? 'synced'];
    const remaining = minor(sale.receipt?.balance) - (paid.get(sale.saleId)?.total ?? 0n);
    if (!status || received.has(sale.saleId) || remaining <= 0n) return [];
    const who = sale.receipt?.customer?.name ?? 'Client';
    return [credit({ saleId: sale.saleId, number: sale.number, currency: sale.currency, remaining, who }, join(sale.number, day(sale.createdAt)), status)];
  });

  const sent = latest(data.history.sales, 'sold_at').flatMap((s) => {
    const remaining = owed(s, paid);
    if (s.status === 'cancelled' || remaining <= 0n) return [];
    const who = customer.get(text(s.customer_id));
    const number = text(s.number) || text(s.provisional_number);
    const deadline = text(s.due_date);
    return [
      credit(
        { saleId: text(s.id), number, currency: currencyOf(s.currency), remaining, who: who?.name ?? 'Client' },
        join(number, day(s.sold_at), deadline && `Échéance ${day(deadline)}`, who?.phone),
        paid.get(text(s.id))?.flag ?? (deadline && deadline < today ? 'En retard' : undefined),
      ),
    ];
  });

  const rows = [...waiting, ...sent];
  return { rows, totals: totals('Reste à encaisser', rows.map((r) => [r.debt!.currency, r.debt!.remaining])) };
}

function supplierViews(data: LocalData): View {
  const rows = data.history.suppliers
    .filter((s) => !s.archived_at)
    .map((s) => row(text(s.id), text(s.name), join(text(s.contact_name), text(s.phone)) || 'Sans coordonnées', ''));
  return { rows: byTitle(rows), totals: [] };
}

function purchaseViews(data: LocalData): View {
  const supplier = names(data.history.suppliers);
  const rows = latest(data.history.purchases, 'ordered_at').map((p) => {
    const rest = minor(p.total) - minor(p.paid_total);
    return row(
      text(p.id),
      join(text(p.number), supplier.get(text(p.supplier_id))),
      join(day(p.ordered_at), PURCHASE_LABELS[text(p.status) as PurchaseStatus], list(p.items).map((i) => text(i.product_name)).slice(0, 3).join(', ')),
      money(p.total, p.currency),
      p.status !== 'cancelled' && rest > 0n ? `Reste ${formatMoney(rest, currencyOf(p.currency))}` : undefined,
    );
  });
  return { rows, totals: [] };
}

function expenseViews(data: LocalData): View {
  const category = names(data.history.expense_categories);
  const received = new Set(data.history.expenses.map((e) => text(e.id)));
  const waiting = data.ops
    .filter((op) => op.type === 'expense.create' && op.userId === data.userId && OP_FLAG[op.state] && !received.has(op.opId))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((op) => ({ ...op.payload, id: op.opId, flag: OP_FLAG[op.state] }) as Data);
  const all = [...waiting, ...latest(data.history.expenses, 'spent_on')];
  const rows = all.map((e) =>
    row(
      text(e.id),
      text(e.description) || category.get(text(e.category_id)) || 'Dépense',
      join(day(e.spent_on), category.get(text(e.category_id))),
      money(e.amount, e.currency),
      e.cancelled_at ? 'Annulée' : text(e.flag) || undefined,
    ),
  );
  const kept = all.filter((e) => !e.cancelled_at);
  return { rows, totals: totals('Total gardé', kept.map((e) => [currencyOf(e.currency), minor(e.amount)])) };
}

export function buildView(section: SectionId, data: LocalData, today = new Date().toISOString().slice(0, 10)): View {
  switch (section) {
    case 'products': return productViews(data);
    case 'inventory': return stockViews(data);
    case 'customers': return customerViews(data);
    case 'sales': return saleViews(data);
    case 'credits': return creditViews(data, today);
    case 'suppliers': return supplierViews(data);
    case 'purchases': return purchaseViews(data);
    case 'expenses': return expenseViews(data);
  }
}

export function searchRows(rows: ViewRow[], query: string): ViewRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((r) => words.every((word) => r.search.includes(word))) : rows;
}
