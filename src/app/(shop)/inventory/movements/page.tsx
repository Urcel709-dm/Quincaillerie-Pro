import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { Badge } from '@/components/ui/badge';
import { MOVEMENT_LABELS, formatQty, pickBranch } from '@/lib/stock';
import { listMovements, MOVEMENTS_PER_PAGE } from '@/services/inventory';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Mouvements de stock' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('stock.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);
  const { rows, total } = await listMovements(branch.id, { page });
  const pages = Math.max(1, Math.ceil(total / MOVEMENTS_PER_PAGE));
  const link = (target: number) => `/inventory/movements?branch=${branch.id}${target > 1 ? `&page=${target}` : ''}`;

  return (
    <div className="space-y-4">
      <AppLink href={`/inventory?branch=${branch.id}`} className="text-sm font-semibold underline">← Stocks</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Mouvements de stock</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/inventory/movements" />
      <p className="text-sm text-muted-foreground">
        Chaque entrée, sortie, vente, transfert ou correction laisse une trace qui ne peut être ni modifiée ni
        supprimée.
      </p>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun mouvement pour l’instant.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <span className="block font-semibold">{row.productName}</span>
                <span className="block text-xs text-muted-foreground">
                  {MOVEMENT_LABELS[row.type] ?? row.type} · {when.format(new Date(row.at))}
                  {row.reason ? ` · ${row.reason}` : ''}
                  {row.negative ? ' · stock négatif autorisé' : ''}
                </span>
              </span>
              <span className="text-right">
                <span className={Number(row.quantity) < 0 ? 'block font-semibold text-destructive' : 'block font-semibold'}>
                  {Number(row.quantity) > 0 ? '+' : ''}{formatQty(row.quantity)} {row.unit}
                </span>
                <span className="block text-xs text-muted-foreground">solde {formatQty(row.after)}</span>
              </span>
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
