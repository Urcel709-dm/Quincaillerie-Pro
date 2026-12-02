import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { StartCountForm } from '@/components/count-panel';
import { Badge } from '@/components/ui/badge';
import { listCounts } from '@/services/inventory';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Inventaires' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });
const STATUS = { open: 'En cours', validated: 'Validé', cancelled: 'Annulé' } as const;

export default async function Page() {
  const { organization } = await requirePermission('stock.count');
  const counts = await listCounts(organization.id);
  const name = (id: string) => organization.branches.find((branch) => branch.id === id)?.name ?? 'Boutique';

  return (
    <div className="space-y-4">
      <AppLink href="/inventory" className="text-sm font-semibold underline">← Stocks</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Inventaires</h1>
        <Badge>{counts.length}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Comptez les produits en rayon : la quantité théorique est notée au moment du comptage, et l’écart est
        corrigé à la validation.
      </p>
      {counts.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun inventaire pour l’instant.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {counts.map((count) => (
            <li key={count.id}>
              <AppLink href={`/inventory/counts/${count.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                <span>
                  <span className="block font-semibold">{name(count.branch_id)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {when.format(new Date(count.created_at))}{count.note ? ` · ${count.note}` : ''}
                  </span>
                </span>
                <Badge>{STATUS[count.status]}</Badge>
              </AppLink>
            </li>
          ))}
        </ul>
      )}
      {organization.branches.length > 0 ? <StartCountForm branches={organization.branches} /> : null}
    </div>
  );
}
