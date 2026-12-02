import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { PurchaseBuilder } from '@/components/purchase-builder';
import { Badge } from '@/components/ui/badge';
import { pickBranch } from '@/lib/stock';
import { listSuppliers } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Nouvel achat' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('purchases.manage');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const suppliers = await listSuppliers(organization.id, { q: '', archived: false });

  return (
    <div className="space-y-4">
      <AppLink href={`/purchases?branch=${branch.id}`} className="text-sm font-semibold underline">← Achats</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Nouvel achat</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        La marchandise entre en stock à la réception, pas à la commande. La boutique est celle qui reçoit.
      </p>
      <BranchTabs branches={organization.branches} current={branch.id} base="/purchases/new" />
      {suppliers.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Créez d’abord un fournisseur dans <AppLink href="/suppliers" className="font-semibold underline">Fournisseurs</AppLink>.
        </p>
      ) : (
        <PurchaseBuilder key={branch.id} branchId={branch.id} suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} />
      )}
    </div>
  );
}
