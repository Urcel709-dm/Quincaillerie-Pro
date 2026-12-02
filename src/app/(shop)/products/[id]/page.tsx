import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { ProductArchive } from '@/components/product-archive';
import { ProductForm } from '@/components/product-form';
import { ProductUnits } from '@/components/product-units';
import { Badge } from '@/components/ui/badge';
import { fromDatabase, toDecimalString } from '@/lib/money';
import { getProduct, getProductCost, listCategories, listProductUnits } from '@/services/catalog';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Produit' };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const decimal = (value: number | string | null) => (value === null ? '' : toDecimalString(fromDatabase(value)));

export default async function Page({ params, searchParams }: Props) {
  const { organization } = await requirePermission('products.view');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const product = await getProduct(organization.id, parsed.data.id);
  if (!product) notFound();

  const permissions = organization.permissions;
  const canManage = permissions.includes('products.manage');
  const canCost = permissions.includes('products.view_cost');
  const [categories, units, cost] = await Promise.all([
    listCategories(organization.id),
    listProductUnits(organization.id, product.id),
    canCost ? getProductCost(organization.id, product.id) : Promise.resolve(null),
  ]);
  const warning = (await searchParams).warning === 'cost';

  return (
    <div className="space-y-4">
      <AppLink href="/products" className="text-sm font-semibold underline">← Produits</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{product.name}</h1>
        {product.archived_at ? <Badge>Archivé</Badge> : null}
      </div>
      {warning ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Le produit est créé, mais son prix d’achat n’a pas pu être enregistré. Saisissez-le ci-dessous.
        </p>
      ) : null}
      <ProductForm
        key={`${product.id}-${product.archived_at ?? ''}`}
        product={{
          id: product.id,
          name: product.name,
          categoryId: product.category_id ?? '',
          sku: product.sku ?? '',
          barcode: product.barcode ?? '',
          brand: product.brand ?? '',
          unit: product.unit,
          decimalsAllowed: product.decimals_allowed,
          salePrice: decimal(product.sale_price),
          saleCurrency: product.sale_currency,
          purchasePrice: cost ? decimal(cost.price) : '',
          purchaseCurrency: cost?.currency ?? product.sale_currency,
        }}
        categories={categories}
        canPrice={permissions.includes('prices.edit')}
        canCost={canCost}
        locked={!canManage || product.archived_at !== null}
      />
      <ProductUnits
        productId={product.id}
        stockUnit={product.unit}
        units={units.map((unit) => ({
          id: unit.id,
          label: unit.label,
          factor: String(unit.factor),
          price: decimal(unit.sale_price),
          currency: unit.sale_currency,
        }))}
        canManage={canManage && product.archived_at === null}
        canPrice={permissions.includes('prices.edit')}
      />
      {canManage ? <ProductArchive id={product.id} archived={product.archived_at !== null} /> : null}
    </div>
  );
}
