import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { BranchTabs } from '@/components/branch-tabs';
import { Badge } from '@/components/ui/badge';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { pickBranch } from '@/lib/stock';
import { INVOICES_PER_PAGE, listInvoices } from '@/services/invoices';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Factures' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('sales.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const page = Math.max(1, Math.floor(Number(one(params.page))) || 1);
  const { rows, total } = await listInvoices(branch.id, page);
  const pages = Math.max(1, Math.ceil(total / INVOICES_PER_PAGE));
  const link = (target: number) => `/invoices?branch=${branch.id}${target > 1 ? `&page=${target}` : ''}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/invoices').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Chaque vente émet une facture figée. Ouvrez-en une pour la réimprimer (ticket) ou l’enregistrer en PDF.
      </p>
      <BranchTabs branches={organization.branches} current={branch.id} base="/invoices" />

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune facture pour l’instant.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map((invoice) => (
            <li key={invoice.id}>
              <AppLink href={`/sales/${invoice.sale_id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                <span>
                  <span className="block font-semibold">{invoice.number}</span>
                  <span className="block text-xs text-muted-foreground">
                    {when.format(new Date(invoice.issued_at))}
                    {invoice.snapshot.customer ? ` · ${invoice.snapshot.customer.name}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-sm">
                  {invoice.status === 'cancelled' ? <Badge className="bg-destructive/10 text-destructive">Annulée</Badge> : null}
                  {invoice.status === 'issued' && invoice.snapshot.balance > 0 ? <Badge>À crédit</Badge> : null}
                  <span className="font-semibold">{formatMoney(fromDatabase(invoice.snapshot.total), invoice.snapshot.currency)}</span>
                </span>
              </AppLink>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <AppLink href={link(page - 1)} className="font-semibold underline">Précédent</AppLink> : <span />}
          <span className="text-muted-foreground">Page {page} sur {pages}</span>
          {page < pages ? <AppLink href={link(page + 1)} className="font-semibold underline">Suivant</AppLink> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
