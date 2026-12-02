import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { findScreen } from '@/lib/navigation';
import { formatMoney, fromDatabase } from '@/lib/money';
import { listCategories, listProducts, PAGE_SIZE } from '@/services/catalog';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Produits' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('products.view');
  const params = await searchParams;
  const q = one(params.q).trim();
  const categoryId = one(params.category);
  const archived = one(params.archived) === '1';
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);

  const [categories, { rows, total }] = await Promise.all([
    listCategories(organization.id),
    listProducts(organization.id, { q, categoryId: categoryId || undefined, archived, page }),
  ]);
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const canManage = organization.permissions.includes('products.manage');
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const link = (target: number) => {
    const query = new URLSearchParams();
    if (q) query.set('q', q);
    if (categoryId) query.set('category', categoryId);
    if (archived) query.set('archived', '1');
    if (target > 1) query.set('page', String(target));
    const text = query.toString();
    return text ? `/products?${text}` : '/products';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/products').label}</h1>
        <Badge>{total}</Badge>
        {canManage ? (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <AppLink href="/products/import">Importer</AppLink>
            </Button>
            <Button asChild size="sm">
              <AppLink href="/products/new">Nouveau produit</AppLink>
            </Button>
          </div>
        ) : null}
      </div>

      <form method="get" className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_14rem_auto]">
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
            <input type="checkbox" name="archived" value="1" defaultChecked={archived} className="size-4 accent-primary" />
            Archivés
          </label>
          <Button type="submit">Filtrer</Button>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {q || categoryId || archived
            ? 'Aucun produit ne correspond.'
            : 'Le catalogue est vide. Créez un produit ou importez votre liste.'}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((product) => (
            <li key={product.id}>
              <AppLink href={`/products/${product.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                <span>
                  <span className="block font-semibold">{product.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[product.category_id ? names.get(product.category_id) : null, product.sku, product.brand]
                      .filter(Boolean)
                      .join(' · ') || 'Sans catégorie'}
                  </span>
                </span>
                <span className="text-sm font-semibold">
                  {product.sale_price === null
                    ? 'Prix à saisir'
                    : `${formatMoney(fromDatabase(product.sale_price), product.sale_currency)} / ${product.unit}`}
                </span>
              </AppLink>
            </li>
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
