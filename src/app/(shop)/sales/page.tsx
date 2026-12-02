import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { Badge } from '@/components/ui/badge';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { pickBranch } from '@/lib/stock';
import { listSales, SALES_PER_PAGE } from '@/services/sales-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Ventes' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('sales.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const unpaid = one(params.unpaid) === '1';
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);
  const { rows, total } = await listSales(branch.id, { page, unpaid });
  const pages = Math.max(1, Math.ceil(total / SALES_PER_PAGE));
  const link = (target: number) => {
    const query = new URLSearchParams({ branch: branch.id });
    if (unpaid) query.set('unpaid', '1');
    if (target > 1) query.set('page', String(target));
    return `/sales?${query.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/sales').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
        <AppLink
          href={unpaid ? `/sales?branch=${branch.id}` : `/sales?branch=${branch.id}&unpaid=1`}
          className="ml-auto inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-semibold hover:bg-muted"
        >
          {unpaid ? 'Toutes les ventes' : 'Ventes à solder'}
        </AppLink>
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/sales" />

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {unpaid ? 'Aucune vente à solder.' : 'Aucune vente pour l’instant.'}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((sale) => {
            const due = fromDatabase(sale.balance_due);
            return (
              <li key={sale.id}>
                <AppLink href={`/sales/${sale.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                  <span>
                    <span className="block font-semibold">{sale.number}</span>
                    <span className="block text-xs text-muted-foreground">{when.format(new Date(sale.sold_at))}</span>
                  </span>
                  <span className="flex items-center gap-2 text-right text-sm">
                    {sale.status === 'cancelled' ? <Badge className="bg-destructive/10 text-destructive">Annulée</Badge> : null}
                    {sale.status === 'completed' && due > 0n ? <Badge>Reste {formatMoney(due, sale.currency)}</Badge> : null}
                    <span className="font-semibold">{formatMoney(fromDatabase(sale.total), sale.currency)}</span>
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
