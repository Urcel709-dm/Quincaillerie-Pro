import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { InvoiceDocuments } from '@/components/invoice-documents';
import { CancelSaleForm, PayBalanceForm } from '@/components/sale-actions';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney, fromDatabase } from '@/lib/money';
import { METHOD_LABELS, type PaymentMethod } from '@/lib/sales';
import { formatQty } from '@/lib/stock';
import { getInvoiceBySale } from '@/services/invoices';
import { getSale } from '@/services/sales-queries';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Vente' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });
const KIND = { payment: 'Paiement', change: 'Monnaie rendue', refund: 'Remboursement' } as const;

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('sales.view');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const sale = await getSale(organization.id, parsed.data.id);
  if (!sale) notFound();
  const invoice = await getInvoiceBySale(organization.id, sale.id);

  const permissions = organization.permissions;
  const money = (value: number | string) => formatMoney(fromDatabase(value), sale.currency);
  const due = fromDatabase(sale.balance_due);
  const completed = sale.status === 'completed';

  return (
    <div className="space-y-4">
      <AppLink href={`/sales?branch=${sale.branch_id}`} className="text-sm font-semibold underline">← Ventes</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{sale.number}</h1>
        {!completed ? <Badge className="bg-destructive/10 text-destructive">Annulée</Badge> : null}
        {completed && due > 0n ? <Badge>Reste {money(sale.balance_due)}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {when.format(new Date(sale.sold_at))}
        {sale.customerName ? ` · client : ${sale.customerName}` : ''}
        {sale.due_date ? ` · échéance : ${sale.due_date}` : ''}
      </p>

      <Card className="p-0">
        <ul className="divide-y">
          {sale.items.map((item) => (
            <li key={item.line_no} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <span className="block font-semibold">{item.product_name}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatQty(item.quantity)} {item.unit_label} × {money(item.unit_price)}
                </span>
              </span>
              <span className="font-semibold">{money(item.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t px-4 py-3 text-sm">
          {Number(sale.discount_total) > 0 ? <div className="flex justify-between"><dt>Remise</dt><dd>− {money(sale.discount_total)}</dd></div> : null}
          <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd>{money(sale.total)}</dd></div>
          <div className="flex justify-between"><dt>Encaissé</dt><dd>{money(sale.paid_total)}</dd></div>
          {Number(sale.returned_total) > 0 ? <div className="flex justify-between"><dt>Retourné</dt><dd>{money(sale.returned_total)}</dd></div> : null}
        </dl>
      </Card>

      {sale.payments.length > 0 ? (
        <section className="space-y-2" aria-labelledby="payments">
          <h2 id="payments" className="font-bold">Paiements</h2>
          <Card className="p-0">
            <ul className="divide-y text-sm">
              {sale.payments.map((payment, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                  <span>
                    {KIND[payment.kind]} · {METHOD_LABELS[payment.method as PaymentMethod] ?? payment.method}
                    <span className="block text-xs text-muted-foreground">{when.format(new Date(payment.paid_at))}</span>
                  </span>
                  <span className="font-semibold">
                    {payment.kind === 'payment' ? '' : '− '}
                    {formatMoney(fromDatabase(payment.amount), payment.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      {sale.returns.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {sale.returns.map((entry) => `${entry.kind === 'cancellation' ? 'Annulation' : 'Retour'} : ${entry.reason}`).join(' · ')}
        </p>
      ) : null}

      {invoice ? (
        <Card className="space-y-2">
          <h2 className="font-bold">Facture {invoice.number}</h2>
          <p className="text-xs text-muted-foreground">
            Copie figée à l’émission : les règlements enregistrés ensuite n’y figurent pas.
          </p>
          <InvoiceDocuments receipt={invoice.receipt} reprint cancelled={invoice.cancelled} />
        </Card>
      ) : null}

      {completed && due > 0n && permissions.includes('payments.record') ? (
        <PayBalanceForm saleId={sale.id} currency={sale.currency} due={money(sale.balance_due)} />
      ) : null}
      {completed && permissions.includes('sales.cancel') ? (
        <CancelSaleForm saleId={sale.id} paid={Number(sale.paid_total) > 0 ? money(sale.paid_total) : ''} />
      ) : null}
    </div>
  );
}
