import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { ProductImport } from '@/components/product-import';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Importer des produits' };

export default async function Page() {
  const { organization } = await requirePermission('products.manage');
  return (
    <div className="space-y-4">
      <AppLink href="/products" className="text-sm font-semibold underline">← Produits</AppLink>
      <h1 className="text-2xl font-bold">Importer des produits</h1>
      <ProductImport canPrice={organization.permissions.includes('prices.edit')} />
    </div>
  );
}
