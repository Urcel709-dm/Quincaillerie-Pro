import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { TransferActions } from '@/components/transfer-actions';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { TRANSFER_LABELS, formatQty } from '@/lib/stock';
import { getTransfer } from '@/services/inventory';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Transfert' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('stock.transfer');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const transfer = await getTransfer(organization.id, parsed.data.id);
  if (!transfer) notFound();
  const name = (id: string) => organization.branches.find((branch) => branch.id === id)?.name ?? 'Autre boutique';

  return (
    <div className="space-y-4">
      <AppLink href="/inventory/transfers" className="text-sm font-semibold underline">← Transferts</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{name(transfer.from_branch_id)} → {name(transfer.to_branch_id)}</h1>
        <Badge>{TRANSFER_LABELS[transfer.status] ?? transfer.status}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Créé le {when.format(new Date(transfer.created_at))}
        {transfer.note ? ` · ${transfer.note}` : ''}
        {transfer.cancel_reason ? ` · annulé : ${transfer.cancel_reason}` : ''}
      </p>
      <Card className="p-0">
        <ul className="divide-y">
          {transfer.items.map((item) => (
            <li key={item.productId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="font-semibold">{item.name}</span>
              <span>
                {formatQty(item.quantity)} {item.unit}
                {item.received !== null ? ` · reçu : ${formatQty(item.received)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <TransferActions id={transfer.id} status={transfer.status} items={transfer.items} />
    </div>
  );
}
