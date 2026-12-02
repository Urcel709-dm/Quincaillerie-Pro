import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { ArchiveParty, PartyForm } from '@/components/party-form';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney, fromDatabase } from '@/lib/money';
import { PURCHASE_LABELS, supplierDebt } from '@/lib/purchases';
import { getSupplier, supplierPurchases } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Fournisseur' };

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('suppliers.view');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const supplier = await getSupplier(organization.id, parsed.data.id);
  if (!supplier) notFound();
  const canSeePurchases = organization.permissions.includes('purchases.view');
  const purchases = canSeePurchases ? await supplierPurchases(supplier.id) : [];
  const debt = supplierDebt(purchases);
  const canManage = organization.permissions.includes('suppliers.manage');

  return (
    <div className="space-y-4">
      <AppLink href="/suppliers" className="text-sm font-semibold underline">← Fournisseurs</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{supplier.name}</h1>
        {supplier.archived_at ? <Badge>Archivé</Badge> : null}
        {debt.CDF > 0n ? <Badge>Dû {formatMoney(debt.CDF, 'CDF')}</Badge> : null}
        {debt.USD > 0n ? <Badge>Dû {formatMoney(debt.USD, 'USD')}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {[supplier.contact_name, supplier.phone, supplier.email, supplier.address].filter(Boolean).join(' · ') || 'Aucune coordonnée'}
        {supplier.note ? ` — ${supplier.note}` : ''}
      </p>

      {canSeePurchases ? (
        <section className="space-y-2" aria-labelledby="purchases">
          <h2 id="purchases" className="font-bold">Achats</h2>
          {purchases.length === 0 ? (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun achat chez ce fournisseur.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {purchases.map((purchase) => (
                <li key={purchase.id}>
                  <AppLink href={`/purchases/${purchase.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                    <span>
                      <span className="block font-semibold">{purchase.number}</span>
                      <span className="block text-xs text-muted-foreground">{day.format(new Date(purchase.ordered_at))}</span>
                    </span>
                    <span className="flex items-center gap-2 text-sm">
                      <Badge>{PURCHASE_LABELS[purchase.status]}</Badge>
                      <span className="font-semibold">{formatMoney(fromDatabase(purchase.total), purchase.currency)}</span>
                    </span>
                  </AppLink>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {canManage ? (
        <>
          <PartyForm kind="supplier" party={supplier} />
          <Card className="space-y-2">
            <h2 className="font-bold">Archivage</h2>
            <p className="text-sm text-muted-foreground">La fiche disparaît des listes ; ses achats restent dans l’historique.</p>
            <ArchiveParty kind="supplier" id={supplier.id} archived={supplier.archived_at !== null} />
          </Card>
        </>
      ) : null}
    </div>
  );
}
