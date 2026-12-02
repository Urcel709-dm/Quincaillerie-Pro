import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { formatQty } from '@/lib/stock';
import { loadDashboard, type Money, type PeriodFigures } from '@/services/dashboard';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Tableau de bord' };

/** Un montant par devise ; « — » si rien. Les devises ne s'additionnent jamais. */
function Amounts({ value }: { value: Money }) {
  const parts = (['CDF', 'USD'] as const).filter((currency) => value[currency] !== 0n);
  if (parts.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <>
      {parts.map((currency) => (
        <span key={currency} className="block">{formatMoney(value[currency], currency)}</span>
      ))}
    </>
  );
}

function Tile({ label, children, href }: { label: string; children: React.ReactNode; href?: string }) {
  const body = (
    <Card className="h-full space-y-1">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="text-xl font-bold">{children}</div>
    </Card>
  );
  return href ? <AppLink href={href} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring">{body}</AppLink> : body;
}

function Period({ title, data }: { title: string; data: PeriodFigures | null }) {
  if (!data) return null;
  return (
    <section className="space-y-2" aria-label={title}>
      <h2 className="font-bold">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={`Ventes nettes (${data.salesCount})`}><Amounts value={data.net} /></Tile>
        <Tile label="Encaissé"><Amounts value={data.collected} /></Tile>
        <Tile label="Vendu à crédit"><Amounts value={data.credit} /></Tile>
        <Tile label="Dépenses"><Amounts value={data.expenses} /></Tile>
      </div>
    </section>
  );
}

export default async function Page() {
  const { organization } = await requirePermission('dashboard.view');
  const data = await loadDashboard(organization.id, organization.branches);
  const canReports = organization.permissions.includes('reports.view');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/dashboard').label}</h1>
        <Badge>{organization.branches.length > 1 ? 'Toutes vos boutiques' : (organization.branches[0]?.name ?? '')}</Badge>
        {canReports ? (
          <AppLink href="/reports" className="ml-auto text-sm font-semibold underline">Rapports détaillés</AppLink>
        ) : null}
      </div>

      {data.today || data.month ? null : (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Les chiffres de vente demandent le droit « rapports ». Les autres indicateurs restent affichés.
        </p>
      )}
      <Period title="Aujourd’hui" data={data.today} />
      <Period title="Ce mois-ci" data={data.month} />

      <section className="space-y-2" aria-label="Situation">
        <h2 className="font-bold">Situation à ce jour</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label={`Créances clients (${data.receivables.count})`} href="/credits">
            <Amounts value={data.receivables.total} />
            {data.receivables.overdue > 0 ? <span className="block text-sm font-semibold text-destructive">{data.receivables.overdue} en retard</span> : null}
          </Tile>
          <Tile label={`Dettes fournisseurs (${data.debts.count})`} href="/purchases"><Amounts value={data.debts.total} /></Tile>
          <Tile label="Produits en stock faible" href="/inventory?low=1">{data.lowStock.count}</Tile>
          {data.stockValue ? <Tile label="Valeur du stock (coût moyen)"><Amounts value={data.stockValue} /></Tile> : null}
        </div>
      </section>

      {data.lowStock.items.length > 0 ? (
        <section className="space-y-2" aria-labelledby="low">
          <h2 id="low" className="font-bold">À réapprovisionner</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {data.lowStock.items.map((item, index) => (
              <li key={index} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="font-semibold">{item.name}{organization.branches.length > 1 ? ` · ${item.branch}` : ''}</span>
                <span className={Number(item.quantity) <= 0 ? 'font-semibold text-destructive' : ''}>
                  {formatQty(item.quantity)} {item.unit} <span className="text-muted-foreground">(seuil {formatQty(item.min_stock)})</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
