import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { TransferBuilder } from '@/components/transfer-builder';
import { Badge } from '@/components/ui/badge';
import { TRANSFER_LABELS } from '@/lib/stock';
import { listTransfers } from '@/services/inventory';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Transferts' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page() {
  const { organization } = await requirePermission('stock.transfer');
  const transfers = await listTransfers(organization.id);
  const names = new Map(organization.branches.map((branch) => [branch.id, `${branch.code}`]));

  return (
    <div className="space-y-4">
      <AppLink href="/inventory" className="text-sm font-semibold underline">← Stocks</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Transferts</h1>
        <Badge>{transfers.length}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Un transfert passe par : brouillon, préparé, expédié (le stock quitte la boutique d’origine), reçu (il
        entre dans la boutique de destination).
      </p>
      {transfers.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun transfert pour l’instant.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {transfers.map((transfer) => (
            <li key={transfer.id}>
              <AppLink href={`/inventory/transfers/${transfer.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                <span>
                  <span className="block font-semibold">
                    {names.get(transfer.from_branch_id) ?? 'Boutique'} → {names.get(transfer.to_branch_id) ?? 'Boutique'}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {when.format(new Date(transfer.created_at))}{transfer.note ? ` · ${transfer.note}` : ''}
                  </span>
                </span>
                <Badge>{TRANSFER_LABELS[transfer.status] ?? transfer.status}</Badge>
              </AppLink>
            </li>
          ))}
        </ul>
      )}
      {organization.branches.length >= 2 ? (
        <TransferBuilder branches={organization.branches} defaultFrom={organization.branches[0]!.id} />
      ) : (
        <p className="text-sm text-muted-foreground">Il faut au moins deux boutiques pour transférer du stock.</p>
      )}
    </div>
  );
}
