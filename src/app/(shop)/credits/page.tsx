import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/ui/badge';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { listCredits } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Crédits clients' };

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Africa/Kinshasa' });

/** Aujourd'hui à Kinshasa, « AAAA-MM-JJ », pour comparer aux échéances. */
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Kinshasa' }).format(new Date());

export default async function Page() {
  const { organization } = await requirePermission('customers.view');
  const credits = await listCredits(organization.id);
  const now = today();

  const owed = { CDF: 0n, USD: 0n };
  for (const credit of credits) owed[credit.currency] += fromDatabase(credit.balance_due);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/credits').label}</h1>
        <Badge>{credits.length}</Badge>
        {owed.CDF > 0n ? <Badge>{formatMoney(owed.CDF, 'CDF')}</Badge> : null}
        {owed.USD > 0n ? <Badge>{formatMoney(owed.USD, 'USD')}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        Ventes non soldées, échéances les plus proches d’abord. Ouvrez une vente pour enregistrer un règlement.
      </p>
      {credits.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucun crédit en cours.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {credits.map((credit) => {
            const late = credit.due_date !== null && credit.due_date < now;
            return (
              <li key={credit.id}>
                <AppLink href={`/sales/${credit.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                  <span>
                    <span className="block font-semibold">{credit.customerName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {credit.number} · {day.format(new Date(credit.sold_at))}
                      {credit.due_date ? ` · échéance ${credit.due_date.split('-').reverse().join('/')}` : ' · sans échéance'}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    {late ? <Badge className="bg-destructive/10 text-destructive">En retard</Badge> : null}
                    <span className="font-semibold">{formatMoney(fromDatabase(credit.balance_due), credit.currency)}</span>
                  </span>
                </AppLink>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
