import type { Metadata } from 'next';
import { BranchTabs } from '@/components/branch-tabs';
import { OpenCashForm, OpenSessionCard, type OpenSessionView } from '@/components/cash-panels';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { pickBranch } from '@/lib/stock';
import { listCashTransactions, listClosedSessions, listOpenSessions } from '@/services/cash';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Caisse' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

const KIND_LABELS: Record<string, string> = {
  sale_payment: 'Vente',
  change: 'Monnaie rendue',
  refund: 'Remboursement',
  expense: 'Dépense',
  expense_reversal: 'Dépense annulée',
  supplier_payment: 'Paiement fournisseur',
  manual_in: 'Entrée d’argent',
  manual_out: 'Sortie d’argent',
};

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('cash.operate');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune boutique ne vous est ouverte.</p>;

  const [open, closed] = await Promise.all([listOpenSessions(branch.id), listClosedSessions(branch.id)]);
  const transactions = await listCashTransactions(open.map((session) => session.id));
  const permissions = organization.permissions;

  const views: OpenSessionView[] = open.map((session) => {
    const entries = transactions.filter((entry) => entry.session_id === session.id);
    const total = entries.reduce((sum, entry) => sum + fromDatabase(entry.amount), 0n);
    const money = (value: bigint) => formatMoney(value, session.currency);
    return {
      id: session.id,
      label: session.register_label,
      currency: session.currency,
      openedAt: when.format(new Date(session.opened_at)),
      opening: money(fromDatabase(session.opening_amount)),
      expected: money(fromDatabase(session.opening_amount) + total),
      entries: entries.slice(0, 30).map((entry) => ({
        kind: KIND_LABELS[entry.kind] ?? entry.kind,
        amount: money(fromDatabase(entry.amount)),
        description: entry.description ?? '',
        at: when.format(new Date(entry.created_at)),
      })),
    };
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/cash-register').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/cash-register" />

      {views.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          Aucune caisse ouverte. Les ventes en espèces demandent une caisse ouverte dans la devise encaissée.
        </p>
      ) : (
        <div className="space-y-3">
          {views.map((session) => (
            <OpenSessionCard
              key={session.id}
              session={session}
              canMove={permissions.includes('cash.movements')}
              canClose
            />
          ))}
        </div>
      )}

      <OpenCashForm branchId={branch.id} />

      {closed.length > 0 ? (
        <section className="space-y-2" aria-labelledby="history">
          <h2 id="history" className="font-bold">Dernières clôtures</h2>
          <Card className="p-0">
            <ul className="divide-y text-sm">
              {closed.map((session) => {
                const gap = fromDatabase(session.difference ?? 0);
                return (
                  <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <span>
                      <span className="block font-semibold">{session.register_label} · {session.currency}</span>
                      <span className="block text-xs text-muted-foreground">
                        clôturée le {session.closed_at ? when.format(new Date(session.closed_at)) : ''}
                        {session.difference_note ? ` · ${session.difference_note}` : ''}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block">compté {formatMoney(fromDatabase(session.counted_amount ?? 0), session.currency)}</span>
                      <span className={gap === 0n ? 'block text-xs text-muted-foreground' : 'block text-xs font-semibold text-destructive'}>
                        {gap === 0n ? 'aucun écart' : `écart ${formatMoney(gap, session.currency)}`}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      ) : null}
    </div>
  );
}
