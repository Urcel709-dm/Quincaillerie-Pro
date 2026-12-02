import type { Metadata } from 'next';
import { ProductForm, emptyProduct } from '@/components/product-form';
import { listCategories } from '@/services/catalog';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Nouveau produit' };

export default async function Page() {
  const { organization } = await requirePermission('products.manage');
  const categories = await listCategories(organization.id);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Nouveau produit</h1>
      <ProductForm
        product={emptyProduct}
        categories={categories}
        canPrice={organization.permissions.includes('prices.edit')}
        canCost={organization.permissions.includes('products.view_cost')}
      />
    </div>
  );
}
