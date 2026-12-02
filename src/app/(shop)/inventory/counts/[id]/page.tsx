import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { CountEntry, ValidateCount } from '@/components/count-panel';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatQty } from '@/lib/stock';
import { getCount } from '@/services/inventory';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Inventaire' };

const STATUS = { open: 'En cours', validated: 'Validé', cancelled: 'Annulé' } as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('stock.count');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const count = await getCount(organization.id, parsed.data.id);
  if (!count) notFound();
  const branch = organization.branches.find((entry) => entry.id === count.branch_id);
  const open = count.status === 'open';
  const canValidate = organization.permissions.includes('stock.adjust');

  return (
    <div className="space-y-4">
      <AppLink href="/inventory/counts" className="text-sm font-semibold underline">← Inventaires</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Inventaire · {branch?.name ?? 'Boutique'}</h1>
        <Badge>{STATUS[count.status]}</Badge>
      </div>
      {count.note ? <p className="text-sm text-muted-foreground">{count.note}</p> : null}

      {open && branch ? <CountEntry countId={count.id} branchId={branch.id} /> : null}

      <Card className="p-0">
        {count.lines.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Aucun produit compté pour l’instant.</p>
        ) : (
          <ul className="divide-y">
            {count.lines.map((line) => {
              const gap = Number(line.counted) - Number(line.expected);
              return (
                <li key={line.productId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-semibold">{line.name}</span>
                  <span className="text-right">
                    <span className="block">
                      compté {formatQty(line.counted)} / théorique {formatQty(line.expected)} {line.unit}
                    </span>
                    <span className={gap === 0 ? 'block text-xs text-muted-foreground' : gap < 0 ? 'block text-xs font-semibold text-destructive' : 'block text-xs font-semibold'}>
                      {gap === 0 ? 'aucun écart' : `écart ${gap > 0 ? '+' : ''}${formatQty(gap)}`}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {open && canValidate ? <ValidateCount countId={count.id} lines={count.lines.length} /> : null}
      {open && !canValidate ? (
        <p className="text-sm text-muted-foreground">La validation demande le droit de corriger le stock : un responsable doit valider.</p>
      ) : null}
    </div>
  );
}
