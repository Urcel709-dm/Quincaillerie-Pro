import type { Metadata } from 'next';
import { CategoryRow, NewCategoryForm } from '@/components/categories-manager';
import { Badge } from '@/components/ui/badge';
import { findScreen } from '@/lib/navigation';
import { countProductsByCategory, listCategories } from '@/services/catalog';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Catégories' };

export default async function Page() {
  const { organization } = await requirePermission('products.view');
  const [categories, counts] = await Promise.all([
    listCategories(organization.id),
    countProductsByCategory(organization.id),
  ]);
  const canManage = organization.permissions.includes('products.manage');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/categories').label}</h1>
        <Badge>{categories.length}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Les catégories classent les produits. Archiver une catégorie la retire des listes ; ses produits restent
        en place.
      </p>
      {categories.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Aucune catégorie pour l’instant.
        </p>
      ) : (
        <div className="space-y-3">
          {categories.map((category) => (
            <CategoryRow
              key={category.id}
              category={{ ...category, products: counts[category.id] ?? 0 }}
              canManage={canManage}
            />
          ))}
        </div>
      )}
      {canManage ? <NewCategoryForm /> : null}
    </div>
  );
}
