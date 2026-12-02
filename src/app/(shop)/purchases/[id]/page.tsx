import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { PurchaseStatusButtons, ReceivePurchaseForm, SupplierPaymentForm } from '@/components/purchase-actions';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatMoney, fromDatabase } from '@/lib/money';
import { PURCHASE_LABELS } from '@/lib/purchases';
import { METHOD_LABELS, type PaymentMethod } from '@/lib/sales';
import { formatQty } from '@/lib/stock';
import { getPurchase } from '@/services/parties-queries';
import { requirePermission } from '@/services/session';
import { idSchema } from '@/validations/catalog';

export const metadata: Metadata = { title: 'Achat' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { organization } = await requirePermission('purchases.view');
  const parsed = idSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const purchase = await getPurchase(organization.id, parsed.data.id);
  if (!purchase) notFound();

  const permissions = organization.permissions;
  const money = (value: number | string) => formatMoney(fromDatabase(value), purchase.currency);
  const due = fromDatabase(purchase.total) - fromDatabase(purchase.paid_total);
  const engaged = purchase.status !== 'draft' && purchase.status !== 'cancelled';
  const receivable = purchase.status === 'ordered' || purchase.status === 'partially_received';

  return (
    <div className="space-y-4">
      <AppLink href={`/purchases?branch=${purchase.branch_id}`} className="text-sm font-semibold underline">← Achats</AppLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{purchase.number}</h1>
        <Badge>{PURCHASE_LABELS[purchase.status]}</Badge>
        {engaged && due > 0n ? <Badge>Reste {formatMoney(due, purchase.currency)}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        <AppLink href={`/suppliers/${purchase.supplier_id}`} className="font-semibold underline">{purchase.supplierName}</AppLink>
        {' · '}{when.format(new Date(purchase.ordered_at))}
        {purchase.supplier_reference ? ` · réf. ${purchase.supplier_reference}` : ''}
        {purchase.due_date ? ` · échéance ${purchase.due_date.split('-').reverse().join('/')}` : ''}
        {purchase.note ? ` — ${purchase.note}` : ''}
      </p>

      <Card className="p-0">
        <ul className="divide-y">
          {purchase.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <span className="block font-semibold">{item.product_name}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatQty(item.quantity)} × {money(item.unit_cost)} · reçu {formatQty(item.received_qty)}
                </span>
              </span>
              <span className="font-semibold">{money(item.line_total)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t px-4 py-3 text-sm">
          <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd>{money(purchase.total)}</dd></div>
          <div className="flex justify-between"><dt>Payé</dt><dd>{money(purchase.paid_total)}</dd></div>
        </dl>
      </Card>

      {purchase.payments.length > 0 ? (
        <section className="space-y-2" aria-labelledby="payments">
          <h2 id="payments" className="font-bold">Règlements</h2>
          <Card className="p-0">
            <ul className="divide-y text-sm">
              {purchase.payments.map((payment, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                  <span>
                    {METHOD_LABELS[payment.method as PaymentMethod] ?? payment.method}
                    {payment.external_reference ? ` · ${payment.external_reference}` : ''}
                    <span className="block text-xs text-muted-foreground">{when.format(new Date(payment.paid_at))}</span>
                  </span>
                  <span className="font-semibold">{formatMoney(fromDatabase(payment.amount), payment.currency)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      <PurchaseStatusButtons id={purchase.id} status={purchase.status} canManage={permissions.includes('purchases.manage') && Number(purchase.paid_total) === 0} />
      {receivable && permissions.includes('purchases.receive') ? <ReceivePurchaseForm id={purchase.id} items={purchase.items} /> : null}
      {engaged && due > 0n && permissions.includes('supplier_payments.record') ? (
        <SupplierPaymentForm id={purchase.id} currency={purchase.currency} due={formatMoney(due, purchase.currency)} />
      ) : null}
    </div>
  );
}
