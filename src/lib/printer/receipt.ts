// Mise en page d'un reçu à partir de la copie figée de la facture
// (invoices.snapshot, produite par la base). Indépendant de l'imprimante : le
// résultat est une liste de lignes d'au plus `columns` caractères.

import { z } from 'zod';
import { formatMoney, type Currency, type Minor } from '@/lib/money';

const currency = z.enum(['CDF', 'USD']);
const optionalText = z.string().nullish();

export const receiptSchema = z.object({
  company: z.object({
    name: z.string(), legal_name: optionalText, rccm: optionalText, national_id: optionalText,
    tax_number: optionalText, phone: optionalText, address: optionalText, footer: optionalText,
    logo_path: optionalText,
  }),
  branch: z.object({ name: z.string(), address: optionalText, phone: optionalText }),
  customer: z.object({ name: z.string(), phone: optionalText }).nullish(),
  cashier: z.string(),
  number: z.string(),
  provisional_number: optionalText,
  sold_at: z.string(),
  currency,
  cdf_per_usd: z.number().nullish(),
  lines: z.array(z.object({
    name: z.string(), unit: z.string(), quantity: z.number(),
    unit_price: z.number(), discount: z.number(), total: z.number(),
  })),
  payments: z.array(z.object({
    kind: z.enum(['payment', 'change', 'refund']),
    method: z.enum(['cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other']),
    amount: z.number(), currency,
  })),
  subtotal: z.number(), discount: z.number(), total: z.number(), paid: z.number(), balance: z.number(),
});

export type Receipt = z.infer<typeof receiptSchema>;

export type ReceiptLine = {
  text: string;
  align?: 'left' | 'center';
  bold?: boolean;
  /** Double hauteur : même nombre de colonnes. */
  tall?: boolean;
};

export type ReceiptOptions = {
  columns: number;
  /** Mention imprimée en tête : réimpression, annulation, essai… */
  banner?: string;
  timeZone?: string;
};

const METHODS = {
  cash: 'Espèces', mobile_money: 'Mobile Money', bank_card: 'Carte', bank_transfer: 'Virement', other: 'Autre',
} as const;

// Les montants arrivent en nombres JSON à deux décimales : retour aux centimes.
const minor = (value: number): Minor => BigInt(Math.round(value * 100));

const SPECIAL: Record<string, string> = {
  '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', 'œ': 'oe', 'Œ': 'OE',
};

/**
 * Texte imprimable sur une ligne. Les caractères de contrôle sont retirés : un
 * nom de produit ne doit pas pouvoir envoyer une commande à l'imprimante.
 */
export function printable(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[’‘“”–—…œŒ]/g, (c) => SPECIAL[c] ?? c)
    .replace(/\s/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

const amount = (value: number, c: Currency) =>
  printable(formatMoney(minor(value), c)).replace(/ (FC|\$)$/, '');

const symbol = (c: Currency) => (c === 'USD' ? '$' : 'FC');

const quantity = (value: number) => String(Math.round(value * 1000) / 1000).replace('.', ',');

/** Coupe aux espaces ; un mot plus long que la ligne est coupé net. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(' ')) {
    while (word.length > width) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Libellé à gauche, valeur à droite ; la valeur n'est jamais tronquée. */
function row(left: string, right: string, width: number): string[] {
  if (left.length + right.length + 1 <= width) return [left + right.padStart(width - left.length)];
  return [...wrap(left, width), ...wrap(right, width).map((part) => part.padStart(width))];
}

export function layoutReceipt(receipt: Receipt, { columns, banner, timeZone }: ReceiptOptions): ReceiptLine[] {
  const out: ReceiptLine[] = [];
  const rule = () => out.push({ text: '-'.repeat(columns) });
  const left = (text: string, style: Omit<ReceiptLine, 'text'> = {}) => {
    for (const part of wrap(text, columns)) out.push({ text: part, ...style });
  };
  const center = (text: string | null | undefined, style: Omit<ReceiptLine, 'text'> = {}) => {
    const clean = printable(text ?? '');
    for (const part of wrap(clean, columns)) out.push({ text: part, align: 'center', ...style });
  };
  const pair = (l: string, r: string, style: Omit<ReceiptLine, 'text'> = {}) => {
    for (const part of row(l, r, columns)) out.push({ text: part, ...style });
  };
  const { company, branch, currency: sale } = receipt;

  if (banner) center(`*** ${banner} ***`, { bold: true });
  center(company.name, { bold: true, tall: true });
  center(branch.name);
  center(branch.address ?? company.address);
  const phone = branch.phone ?? company.phone;
  if (phone) center(`Tél. ${phone}`);
  if (company.rccm) center(`RCCM ${company.rccm}`);
  if (company.national_id) center(`Id. Nat. ${company.national_id}`);
  if (company.tax_number) center(`N° Impôt ${company.tax_number}`);
  rule();

  left(`N° ${printable(receipt.number)}`, { bold: true });
  if (receipt.provisional_number && receipt.provisional_number !== receipt.number) {
    left(`N° provisoire ${printable(receipt.provisional_number)}`);
  }
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone })
    .format(new Date(receipt.sold_at));
  left(printable(date));
  left(`Caissier : ${printable(receipt.cashier)}`);
  if (receipt.customer) left(`Client : ${printable(receipt.customer.name)}`);
  rule();

  // 48 colonnes (80 mm) : tableau ; sinon désignation puis détail.
  const table = columns >= 48;
  const nameWidth = columns - 28;
  if (table) {
    out.push({ text: 'Désignation'.padEnd(nameWidth) + 'Qté'.padStart(6) + 'Prix'.padStart(11) + 'Total'.padStart(11), bold: true });
  }
  for (const line of receipt.lines) {
    const gross = line.total + line.discount;
    const name = printable(line.unit === 'pièce' ? line.name : `${line.name} (${line.unit})`);
    const cells = [quantity(line.quantity).padStart(6), amount(line.unit_price, sale).padStart(11), amount(gross, sale).padStart(11)];
    if (table && cells[0]!.length === 6 && cells[1]!.length === 11 && cells[2]!.length === 11
        && cells.every((c) => c.startsWith(' '))) {
      const parts = wrap(name, nameWidth - 1);
      out.push({ text: (parts[0] ?? '').padEnd(nameWidth) + cells.join('') });
      for (const part of parts.slice(1)) out.push({ text: part });
    } else {
      left(name);
      pair(`  ${quantity(line.quantity)} x ${amount(line.unit_price, sale)}`, amount(gross, sale));
    }
    if (line.discount > 0) pair('  Remise', `-${amount(line.discount, sale)}`);
  }
  rule();

  if (receipt.discount > 0) {
    pair('Sous-total', amount(receipt.subtotal, sale));
    pair('Remise', `-${amount(receipt.discount, sale)}`);
  }
  pair(`TOTAL ${symbol(sale)}`, amount(receipt.total, sale), { bold: true, tall: true });
  rule();

  for (const p of receipt.payments) {
    const label = p.kind === 'payment' ? METHODS[p.method] : p.kind === 'change' ? 'Monnaie rendue' : 'Remboursement';
    pair(`${label} ${symbol(p.currency)}`, amount(p.amount, p.currency));
  }
  // Le taux n'a de sens que si une autre devise est intervenue.
  if (receipt.cdf_per_usd && receipt.payments.some((p) => p.currency !== sale)) {
    left(`Taux : 1 $ = ${amount(receipt.cdf_per_usd, 'CDF')} FC`);
  }
  if (receipt.balance > 0) pair(`RESTE À PAYER ${symbol(sale)}`, amount(receipt.balance, sale), { bold: true });
  else if (receipt.payments.length > 0) left('Payé');

  if (company.footer) {
    rule();
    for (const part of company.footer.split('\n')) center(part);
  }
  return out;
}

/** Texte brut à chasse fixe : aperçu à l'écran et impression par le système. */
export function toPlainText(lines: ReceiptLine[], columns: number): string {
  return lines
    .map((line) => {
      if (line.align !== 'center') return line.text;
      return ' '.repeat(Math.max(0, Math.floor((columns - line.text.length) / 2))) + line.text;
    })
    .join('\n');
}
