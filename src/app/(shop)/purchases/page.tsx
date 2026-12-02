import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { PURCHASE_LABELS } from '@/lib/purchases';
import { pickBranch } from '@/lib/stock';
import { listPurchases, PURCHASES_PER_PAGE } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Achats' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('purchases.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);
  const { rows, total } = await listPurchases(branch.id, { page });
  const pages = Math.max(1, Math.ceil(total / PURCHASES_PER_PAGE));
  const link = (target: number) => `/purchases?branch=${branch.id}${target > 1 ? `&page=${target}` : ''}`;
  const canManage = organization.permissions.includes('purchases.manage');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/purchases').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
        {canManage ? (
          <Button asChild size="sm" className="ml-auto">
            <AppLink href={`/purchases/new?branch=${branch.id}`}>Nouvel achat</AppLink>
          </Button>
        ) : null}
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/purchases" />
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun achat pour l’instant.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((purchase) => {
            const due = fromDatabase(purchase.total) - fromDatabase(purchase.paid_total);
            const owing = purchase.status !== 'draft' && purchase.status !== 'cancelled' && due > 0n;
            return (
              <li key={purchase.id}>
                <AppLink href={`/purchases/${purchase.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                  <span>
                    <span className="block font-semibold">{purchase.number} · {purchase.supplierName}</span>
                    <span className="block text-xs text-muted-foreground">{day.format(new Date(purchase.ordered_at))}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    <Badge>{PURCHASE_LABELS[purchase.status]}</Badge>
                    {owing ? <Badge>Reste {formatMoney(due, purchase.currency)}</Badge> : null}
                    <span className="font-semibold">{formatMoney(fromDatabase(purchase.total), purchase.currency)}</span>
                  </span>
                </AppLink>
              </li>
            );
          })}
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
