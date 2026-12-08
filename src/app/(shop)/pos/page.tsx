import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import type { DraftView } from '@/components/pos';
import { PosConnected } from '@/components/pos-connected';
import { Badge } from '@/components/ui/badge';
import { findScreen } from '@/lib/navigation';
import { pickBranch } from '@/lib/stock';
import { currentRate, listOpenSessions } from '@/services/cash';
import { requirePermission } from '@/services/session';
import { listDrafts } from '@/services/sales-queries';

export const metadata: Metadata = { title: 'Nouvelle vente' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('sales.create');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune boutique ne vous est ouverte.</p>;
  }
  const permissions = organization.permissions;
  const canPay = permissions.includes('payments.record');

  const [rate, open, drafts] = await Promise.all([
    currentRate(organization.id),
    // Seule la caisse (cash.operate) voit les sessions ; un vendeur n'en a pas besoin.
    permissions.includes('cash.operate') ? listOpenSessions(branch.id) : Promise.resolve([]),
    listDrafts(branch.id),
  ]);
  const openCash = open.map((session) => session.currency);
  const draftViews: DraftView[] = drafts.map((draft) => ({
    id: draft.id,
    label: draft.label ?? '',
    at: when.format(new Date(draft.created_at)),
    currency: draft.payload.currency,
    customerName: draft.payload.customerName,
    lines: draft.payload.lines,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/pos').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/pos" />
      {canPay && permissions.includes('cash.operate') && openCash.length === 0 ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
          Aucune caisse ouverte : un paiement en espèces sera refusé.{' '}
          <AppLink href={`/cash-register?branch=${branch.id}`} className="font-semibold underline">Ouvrir une caisse</AppLink>
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Sans réseau, la caisse reste utilisable : <AppLink href="/offline-pos" className="font-semibold underline">ouvrir la caisse hors ligne</AppLink> (à ouvrir une fois avec du réseau pour la préparer).
      </p>
      {!rate ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
          Aucun taux de change enregistré : on ne peut vendre ou encaisser que dans la devise des prix du catalogue.
          {permissions.includes('exchange_rates.manage') ? (
            <>{' '}<AppLink href="/settings" className="font-semibold underline">Saisir le taux</AppLink></>
          ) : null}
        </p>
      ) : null}
      <PosConnected
        key={branch.id}
        branchId={branch.id}
        rate={rate}
        canPay={canPay}
        canOverride={permissions.includes('sales.price_override')}
        canDiscount={permissions.includes('sales.discount')}
        canCredit={permissions.includes('sales.credit')}
        openCash={openCash}
        drafts={draftViews}
      />
    </div>
  );
}
