import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { StockRowView } from '@/components/stock-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { findScreen } from '@/lib/navigation';
import { pickBranch } from '@/lib/stock';
import { listCategories, PAGE_SIZE } from '@/services/catalog';
import { listStock } from '@/services/inventory';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Stocks' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('stock.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune boutique ne vous est ouverte.</p>;
  }
  const q = one(params.q).trim();
  const categoryId = one(params.category);
  const low = one(params.low) === '1';
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);

  const [categories, { rows, total }] = await Promise.all([
    listCategories(organization.id),
    listStock(organization.id, branch.id, { q, categoryId: categoryId || undefined, low, page }),
  ]);
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const permissions = organization.permissions;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const link = (target: number) => {
    const query = new URLSearchParams({ branch: branch.id });
    if (q) query.set('q', q);
    if (categoryId) query.set('category', categoryId);
    if (low) query.set('low', '1');
    if (target > 1) query.set('page', String(target));
    return `/inventory?${query.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/inventory').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><AppLink href={`/inventory/movements?branch=${branch.id}`}>Mouvements</AppLink></Button>
          {permissions.includes('stock.transfer') ? (
            <Button asChild variant="outline" size="sm"><AppLink href="/inventory/transfers">Transferts</AppLink></Button>
          ) : null}
          {permissions.includes('stock.count') ? (
            <Button asChild variant="outline" size="sm"><AppLink href="/inventory/counts">Inventaires</AppLink></Button>
          ) : null}
        </div>
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/inventory" />

      <form method="get" className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_14rem_auto]">
        <input type="hidden" name="branch" value={branch.id} />
        <div className="space-y-1.5">
          <label htmlFor="q" className="block text-sm font-medium">Rechercher</label>
          <input id="q" name="q" defaultValue={q} placeholder="Nom, référence, code-barres, marque"
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <Select id="category" label="Catégorie" defaultValue={categoryId}>
          <option value="">Toutes</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </Select>
        <div className="flex items-center gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="low" value="1" defaultChecked={low} className="size-4 accent-primary" />
            Stock bas
          </label>
          <Button type="submit">Filtrer</Button>
        </div>
      </form>
      {low && (q || categoryId) ? (
        <p className="text-xs text-muted-foreground">Avec « Stock bas », la recherche et la catégorie sont ignorées.</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {low ? 'Aucun produit en stock bas.' : q || categoryId ? 'Aucun produit ne correspond.' : 'Aucun produit dans le catalogue.'}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map(({ product, quantity, minStock, shelf, low: isLow }) => (
            <StockRowView
              key={product.id}
              branchId={branch.id}
              canAdjust={permissions.includes('stock.adjust')}
              canSettings={permissions.includes('products.manage')}
              canNegative={permissions.includes('stock.allow_negative')}
              line={{
                productId: product.id,
                name: product.name,
                detail: [product.category_id ? names.get(product.category_id) : null, product.sku, shelf ? `rayon ${shelf}` : null]
                  .filter(Boolean)
                  .join(' · '),
                unit: product.unit,
                quantity,
                minStock,
                shelf: shelf ?? '',
                low: isLow,
              }}
            />
          ))}
        </ul>
      )}

      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <AppLink href={link(page - 1)} className="font-semibold underline">Précédent</AppLink> : <span />}
          <span className="text-muted-foreground">Page {page} sur {pages}</span>
          {page < pages ? <AppLink href={link(page + 1)} className="font-semibold underline">Suivant</AppLink> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
