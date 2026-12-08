// Vente enregistrée sur l'appareil : la charge envoyée au serveur (`sale.create`)
// et le reçu provisoire imprimé en attendant. Fonctions pures.
//
// Le serveur recalcule tout et fait foi (prix, total, stock, droits) : le reçu
// local n'est qu'un justificatif provisoire, marqué comme tel par son numéro.

import { type Currency } from '@/lib/money';
import type { Receipt } from '@/lib/printer/receipt';
import { lineTotal, paidIn, parseQty, rateFrom, subtotalOf } from '@/lib/sales';
import { parseAmount } from '@/lib/money';
import { provisionalNumber } from '@/lib/sync/model';

export type LocalSaleItem = {
  productId: string;
  unitId?: string;
  name: string;
  unitLabel: string;
  quantity: string;
  unitPrice: string;
  /** Unités de stock consommées par unité vendue. */
  factor: number;
};

export type LocalSalePayment = {
  kind: 'payment' | 'change';
  method: 'cash' | 'mobile_money' | 'bank_card' | 'bank_transfer' | 'other';
  currency: Currency;
  amount: string;
  reference?: string;
};

export type LocalSaleInput = {
  saleId: string;
  idempotencyKey: string;
  deviceCode: string;
  counter: number;
  soldAt: Date;
  currency: Currency;
  customer: { id: string; name: string; phone: string | null } | null;
  /** Nom libre pour la facture, sans fiche client. */
  customerName?: string;
  dueDate?: string;
  discount?: string;
  items: LocalSaleItem[];
  payments: LocalSalePayment[];
  rate: { id: string; cdfPerUsd: string } | null;
  company: Receipt['company'];
  branch: Receipt['branch'];
  cashier: string;
};

export type LocalSaleBuild = { number: string; payload: Record<string, unknown>; receipt: Receipt };

const major = (minor: bigint): number => Number(minor) / 100;

/** Construit la charge et le reçu ; lève une erreur si une saisie est invalide (l'écran l'a déjà vérifiée). */
export function buildLocalSale(input: LocalSaleInput): LocalSaleBuild {
  const number = provisionalNumber(input.deviceCode, input.counter);
  const rate = input.rate ? rateFrom(input.rate.cdfPerUsd) : null;

  const lines = input.items.map((item) => {
    const quantity = parseQty(item.quantity);
    const price = parseAmount(item.unitPrice);
    if (quantity === null || price === null) throw new Error('Ligne de vente invalide.');
    return { item, quantity, price, total: lineTotal(quantity, price) };
  });
  const subtotal = subtotalOf(lines.map((line) => ({ quantity: line.quantity, price: line.price })));
  const discount = input.discount ? (parseAmount(input.discount) ?? 0n) : 0n;
  const total = subtotal - discount;

  const received = input.payments.flatMap((payment) => {
    const amount = parseAmount(payment.amount);
    return payment.kind === 'payment' && amount !== null ? [{ kind: 'payment' as const, currency: payment.currency, amount }] : [];
  });
  const net = paidIn(received, input.currency, rate);
  const paid = net > total ? total : net;
  const walkIn = input.customer ? undefined : input.customerName?.trim().slice(0, 120) || undefined;

  const payload: Record<string, unknown> = {
    sale_id: input.saleId,
    idempotency_key: input.idempotencyKey,
    currency: input.currency,
    customer_id: input.customer?.id ?? null,
    ...(walkIn ? { customer_name: walkIn } : {}),
    due_date: input.dueDate ?? null,
    discount: input.discount ?? '0',
    sold_at: input.soldAt.toISOString(),
    exchange_rate_id: input.rate?.id ?? null,
    provisional_number: number,
    items: input.items.map((item) => ({
      product_id: item.productId,
      unit_id: item.unitId ?? null,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      // Information de l'appareil, pour estimer le stock ; le serveur l'ignore.
      unit_factor: item.factor,
    })),
    payments: input.payments.map((payment) => ({
      kind: payment.kind,
      method: payment.method,
      currency: payment.currency,
      amount: payment.amount,
      reference: payment.reference ?? null,
    })),
  };

  const receipt: Receipt = {
    company: input.company,
    branch: input.branch,
    customer: input.customer ? { name: input.customer.name, phone: input.customer.phone } : walkIn ? { name: walkIn, phone: null } : null,
    cashier: input.cashier,
    number,
    provisional_number: number,
    sold_at: input.soldAt.toISOString(),
    currency: input.currency,
    cdf_per_usd: input.rate ? Number(input.rate.cdfPerUsd) : null,
    lines: lines.map((line) => ({
      name: line.item.name,
      unit: line.item.unitLabel,
      quantity: Number(line.quantity) / 1000,
      unit_price: major(line.price),
      discount: 0,
      total: major(line.total),
    })),
    payments: input.payments.flatMap((payment) => {
      const amount = parseAmount(payment.amount);
      return amount === null ? [] : [{ kind: payment.kind, method: payment.method, amount: major(amount), currency: payment.currency }];
    }),
    subtotal: major(subtotal),
    discount: major(discount),
    total: major(total),
    paid: major(paid),
    balance: major(total - paid),
  };

  return { number, payload, receipt };
}
