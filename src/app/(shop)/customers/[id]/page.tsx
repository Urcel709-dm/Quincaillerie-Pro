import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { ArchiveParty, PartyForm } from '@/components/party-form';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney, fromDatabase } from '@/lib/money';
import { customerSales, getCustomer } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Client' };

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('customers.view');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const customer = await getCustomer(organization.id, parsed.data.id);
  if (!customer) notFound();
  const sales = await customerSales(customer.id);
  const canManage = organization.permissions.includes('customers.manage');

  const owed = { CDF: 0n, USD: 0n };
  for (const sale of sales) if (sale.status === 'completed') owed[sale.currency] += fromDatabase(sale.balance_due);

  return (
    <div className="space-y-4">
      <AppLink href="/customers" className="text-sm font-semibold underline">← Clients</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{customer.name}</h1>
        {customer.archived_at ? <Badge>Archivé</Badge> : null}
        {owed.CDF > 0n ? <Badge>Doit {formatMoney(owed.CDF, 'CDF')}</Badge> : null}
        {owed.USD > 0n ? <Badge>Doit {formatMoney(owed.USD, 'USD')}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {[customer.phone, customer.email, customer.address].filter(Boolean).join(' · ') || 'Aucune coordonnée'}
        {customer.note ? ` — ${customer.note}` : ''}
      </p>

      <section className="space-y-2" aria-labelledby="history">
        <h2 id="history" className="font-bold">Achats récents</h2>
        {sales.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune vente pour ce client.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {sales.map((sale) => {
              const due = fromDatabase(sale.balance_due);
              return (
                <li key={sale.id}>
                  <AppLink href={`/sales/${sale.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                    <span>
                      <span className="block font-semibold">{sale.number}</span>
                      <span className="block text-xs text-muted-foreground">{day.format(new Date(sale.sold_at))}</span>
                    </span>
                    <span className="flex items-center gap-2 text-sm">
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
      </section>

      {canManage ? (
        <>
          <PartyForm kind="customer" party={customer} />
          <Card className="space-y-2">
            <h2 className="font-bold">Archivage</h2>
            <p className="text-sm text-muted-foreground">La fiche disparaît des listes ; ses ventes restent dans l’historique.</p>
            <ArchiveParty kind="customer" id={customer.id} archived={customer.archived_at !== null} />
          </Card>
        </>
      ) : null}
    </div>
  );
}
