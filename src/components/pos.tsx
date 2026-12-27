'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { AppLink } from '@/components/app-link';
import { InvoiceDocuments } from '@/components/invoice-documents';
import { SaleReceipt } from '@/components/sale-receipt';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatMoney, parseAmount, toDecimalString, type Currency } from '@/lib/money';
import type { Receipt } from '@/lib/printer/receipt';
import { isNetworkError } from '@/lib/sync/model';
import {
  LIST_LIMIT,
  METHOD_LABELS,
  PAYMENT_METHODS,
  SEARCH_LIMIT,
  lineTotal,
  paidIn,
  parseQty,
  rateFrom,
  subtotalOf,
  suggestedPrice,
  type PaymentMethod,
} from '@/lib/sales';
import {
  createSale,
  saveDraft,
  searchCustomers,
  searchSaleProducts,
  type CustomerChoice,
  type SaleProduct,
  type SaleResult,
} from '@/services/sales';

/** Une vente prête à être enregistrée, quel que soit l'endroit (serveur ou file de l'appareil). */
export type PosSaleInput = {
  saleId: string;
  idempotencyKey: string;
  draftId?: string;
  branchId: string;
  currency: Currency;
  customer?: CustomerChoice;
  /** Nom libre pour la facture, sans fiche client. */
  customerName?: string;
  dueDate?: string;
  discount?: string;
  items: { productId: string; unitId?: string; name: string; unitLabel: string; factor: number; quantity: string; unitPrice: string }[];
  payments: { kind: 'payment' | 'change'; method: PaymentMethod; currency: Currency; amount: string; reference?: string }[];
};

export type PosOutcome = {
  error?: string;
  sale?: NonNullable<SaleResult['sale']>;
  /** Reçu provisoire d'une vente gardée sur l'appareil en attendant le réseau. */
  receipt?: Receipt;
};

/** Où chercher les produits et clients, et où enregistrer la vente. */
export type PosAdapter = {
  searchProducts: (branchId: string, query: string) => Promise<SaleProduct[]>;
  searchCustomers: (query: string) => Promise<CustomerChoice[]>;
  createSale: (input: PosSaleInput) => Promise<PosOutcome>;
};

const serverAdapter: PosAdapter = {
  searchProducts: searchSaleProducts,
  searchCustomers,
  createSale: (input) =>
    createSale({
      saleId: input.saleId,
      idempotencyKey: input.idempotencyKey,
      draftId: input.draftId,
      branchId: input.branchId,
      currency: input.currency,
      customerId: input.customer?.id,
      customerName: input.customerName,
      dueDate: input.dueDate,
      discount: input.discount,
      items: input.items.map((item) => ({ productId: item.productId, unitId: item.unitId, quantity: item.quantity, unitPrice: item.unitPrice })),
      payments: input.payments.map((payment) => ({ ...payment, reference: payment.reference })),
    }),
};

export type DraftView = {
  id: string;
  label: string;
  at: string;
  currency: Currency;
  customerName?: string;
  lines: { productId: string; unitId?: string; name: string; unitLabel: string; quantity: string; unitPrice: string }[];
};

type Line = {
  key: string;
  productId: string;
  unitId?: string;
  name: string;
  unitLabel: string;
  quantity: string;
  price: string;
  /** Unités de stock consommées par unité vendue ; inconnu pour un panier repris. */
  factor?: number;
  stock?: number;
};

type Payment = { key: string; method: PaymentMethod; currency: Currency; amount: string; reference: string };

type Props = {
  branchId: string;
  rate: string | null;
  canPay: boolean;
  canOverride: boolean;
  canDiscount: boolean;
  canCredit: boolean;
  openCash: Currency[];
  drafts: DraftView[];
  /** Caisse hors ligne : recherche et enregistrement sur l'appareil. Sans lui, tout passe par le serveur. */
  adapter?: PosAdapter;
  /** Recherche de secours quand le réseau manque (caisse en ligne). */
  fallback?: Pick<PosAdapter, 'searchProducts' | 'searchCustomers'>;
  /** Garde la vente sur l'appareil quand le réseau manque en plein encaissement. */
  queueSale?: (input: PosSaleInput) => Promise<PosOutcome>;
};

const input =
  'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

const newKey = () => crypto.randomUUID();
const money = (value: bigint, currency: Currency) => formatMoney(value, currency);
const text = (minor: bigint) => toDecimalString(minor).replace('.', ',');

export function Pos({ branchId, rate: rateText, canPay, canOverride, canDiscount, canCredit, openCash, drafts, adapter, fallback, queueSale }: Props) {
  const backend = adapter ?? serverAdapter;
  const offlineMode = adapter !== undefined;
  const rate = rateFrom(rateText);
  const [currency, setCurrency] = useState<Currency>('USD');
  const [lines, setLines] = useState<Line[]>([]);
  const [discountText, setDiscountText] = useState('');
  const [customer, setCustomer] = useState<CustomerChoice | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [draftId, setDraftId] = useState<string | undefined>();
  const [label, setLabel] = useState('');
  // Une vente = un identifiant et une clé d'idempotence, conservés tant qu'elle n'est pas enregistrée.
  const [ids, setIds] = useState(() => ({ sale: newKey(), key: newKey() }));
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<NonNullable<SaleResult['sale']> | null>(null);
  const [localReceipt, setLocalReceipt] = useState<Receipt | null>(null);
  const [pending, start] = useTransition();

  // --- calculs -------------------------------------------------------------
  const parsedLines = lines.map((line) => ({ qty: parseQty(line.quantity), price: parseAmount(line.price) }));
  const linesValid = lines.length > 0 && parsedLines.every((line) => line.qty !== null && line.price !== null);
  const subtotal = subtotalOf(parsedLines.flatMap((line) => (line.qty !== null && line.price !== null ? [{ quantity: line.qty, price: line.price }] : [])));
  const discount = discountText.trim() ? parseAmount(discountText) : 0n;
  const discountValid = discount !== null && discount <= subtotal;
  const total = subtotal - (discountValid && discount !== null ? discount : 0n);

  const parsedPayments = payments.map((payment) => ({ ...payment, minor: parseAmount(payment.amount) }));
  const paymentsValid = parsedPayments.every((payment) => payment.minor !== null && payment.minor > 0n);
  const crossCurrency = parsedPayments.some((payment) => payment.currency !== currency);
  const net = paidIn(
    parsedPayments.flatMap((payment) =>
      payment.minor !== null && payment.minor > 0n ? [{ kind: 'payment' as const, currency: payment.currency, amount: payment.minor }] : [],
    ),
    currency,
    rate,
  );
  const change = net > total ? net - total : 0n;
  const remaining = total > net ? total - net : 0n;
  const needsCustomer = remaining > 0n && canPay;

  // --- recherche de produits --------------------------------------------------
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ query: string; items: SaleProduct[] } | null>(null);
  const [, startSearch] = useTransition();
  const searchBox = useRef<HTMLDivElement>(null);
  const query = term.trim();
  // Les résultats de la saisie actuelle ; « Entrée » ne doit jamais ajouter ceux d'une autre.
  const results = found?.query === query ? found.items : null;
  const shown = results ?? found?.items ?? null;

  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = setTimeout(() => {
      startSearch(async () => {
        const items = await backend.searchProducts(branchId, query).catch(() => (fallback ? fallback.searchProducts(branchId, query) : []));
        if (current) setFound({ query, items });
      });
    }, query ? 250 : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, query, branchId, backend, fallback]);

  // Un appui en dehors referme la liste.
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!searchBox.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function addProduct(product: SaleProduct, unitId?: string) {
    const unit = product.units.find((entry) => entry.id === unitId);
    const catalog = unit ? { price: unit.price, currency: unit.currency } : { price: product.price, currency: product.currency };
    const price = suggestedPrice(catalog, currency, rate);
    if (price === null && !canOverride) {
      setMessage(`« ${product.name} » n’a pas de prix dans cette devise${rate ? '' : ' (taux de change manquant ?)'}. Demandez à un responsable.`);
      return;
    }
    setMessage(null);
    setLines((current) => {
      const existing = current.find((line) => line.productId === product.id && line.unitId === unitId);
      if (existing) {
        const qty = parseQty(existing.quantity) ?? 0n;
        return current.map((line) => (line === existing ? { ...line, quantity: String(Number(qty + 1000n) / 1000) } : line));
      }
      return [
        ...current,
        {
          key: newKey(),
          productId: product.id,
          unitId,
          name: product.name,
          unitLabel: unit ? unit.label : product.unit,
          quantity: '1',
          price: price === null ? '' : text(price),
          factor: unit ? Number(unit.factor) : 1,
          stock: product.stock,
        },
      ];
    });
    setTerm('');
    setOpen(false);
  }

  // --- clients ---------------------------------------------------------------
  const [customerTerm, setCustomerTerm] = useState('');
  const [customerResults, setCustomerResults] = useState<CustomerChoice[]>([]);
  const [, startCustomer] = useTransition();
  useEffect(() => {
    const query = customerTerm.trim();
    if (!query) return;
    let current = true;
    const timer = setTimeout(() => {
      startCustomer(async () => {
        const found = await backend.searchCustomers(query).catch(() => (fallback ? fallback.searchCustomers(query) : []));
        if (current) setCustomerResults(found);
      });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [customerTerm, backend, fallback]);

  // --- actions -----------------------------------------------------------------
  function reset() {
    setCurrency('USD');
    setLines([]);
    setPayments([]);
    setDiscountText('');
    setCustomer(null);
    setCustomerName('');
    setDueDate('');
    setDraftId(undefined);
    setLabel('');
    setMessage(null);
    setDone(null);
    setLocalReceipt(null);
    setIds({ sale: newKey(), key: newKey() });
  }

  function loadDraft(draft: DraftView) {
    setCurrency(draft.currency);
    setLines(draft.lines.map((line) => ({ ...line, key: newKey(), price: line.unitPrice })));
    setPayments([]);
    setCustomerName(draft.customerName ?? '');
    setDraftId(draft.id);
    setMessage('Panier repris : vérifiez les prix avant d’encaisser.');
    setIds({ sale: newKey(), key: newKey() });
  }

  function addPayment(method: PaymentMethod) {
    const amount = remaining > 0n ? text(remaining) : '';
    setPayments((current) => [...current, { key: newKey(), method, currency, amount, reference: '' }]);
  }

  function submit() {
    setMessage(null);
    if (!linesValid) return setMessage('Vérifiez les quantités et les prix : chaque ligne doit être renseignée.');
    if (!discountValid) return setMessage('La remise est invalide ou dépasse le sous-total.');
    if (!paymentsValid) return setMessage('Vérifiez les montants des paiements.');
    if (crossCurrency && rate === null) return setMessage('Aucun taux de change enregistré : encaissez dans la devise de la vente.');
    if (remaining > 0n && !customer) {
      return setMessage(
        canCredit
          ? 'Il manque ' + money(remaining, currency) + ' : choisissez un client pour vendre à crédit, ou complétez le paiement.'
          : 'Le paiement est incomplet. Vous n’avez pas le droit de vendre à crédit.',
      );
    }
    const paymentsOut: PosSaleInput['payments'] = [
      ...parsedPayments.map((payment) => ({
        kind: 'payment' as const,
        method: payment.method,
        currency: payment.currency,
        amount: toDecimalString(payment.minor ?? 0n),
        reference: payment.reference || undefined,
      })),
      ...(change > 0n ? [{ kind: 'change' as const, method: 'cash' as const, currency, amount: toDecimalString(change) }] : []),
    ];
    const input: PosSaleInput = {
      saleId: ids.sale,
      idempotencyKey: ids.key,
      draftId,
      branchId,
      currency,
      customer: customer ?? undefined,
      customerName: customer ? undefined : customerName.trim() || undefined,
      dueDate: remaining > 0n && dueDate ? dueDate : undefined,
      discount: discount ? toDecimalString(discount) : undefined,
      items: lines.map((line, index) => ({
        productId: line.productId,
        unitId: line.unitId,
        name: line.name,
        unitLabel: line.unitLabel,
        factor: line.factor ?? 1,
        quantity: line.quantity,
        unitPrice: toDecimalString(parsedLines[index]?.price ?? 0n),
      })),
      payments: paymentsOut,
    };
    start(async () => {
      let result: PosOutcome;
      try {
        result = await backend.createSale(input);
      } catch (error) {
        // Le réseau a lâché en plein encaissement : la vente est gardée sur l'appareil, rien ne se perd.
        result =
          queueSale && isNetworkError(error)
            ? await queueSale(input)
            : { error: 'La vente n’a pas pu être enregistrée. Vérifiez la connexion et réessayez : si elle a déjà été prise en compte, rien ne sera doublé.' };
      }
      if (result.sale) {
        setLocalReceipt(result.receipt ?? null);
        setDone(result.sale);
      } else setMessage(result.error ?? 'La vente n’a pas pu être enregistrée.');
    });
  }

  function hold() {
    setMessage(null);
    if (!linesValid) return setMessage('Vérifiez les quantités et les prix avant de mettre en attente.');
    start(async () => {
      const result = await saveDraft({
        branchId,
        label: label || undefined,
        payload: {
          currency,
          customerName: customerName.trim() || undefined,
          lines: lines.map((line, index) => ({
            productId: line.productId,
            unitId: line.unitId,
            name: line.name,
            unitLabel: line.unitLabel,
            quantity: line.quantity,
            unitPrice: toDecimalString(parsedLines[index]?.price ?? 0n),
          })),
        },
      });
      if (result.error) return setMessage(result.error);
      reset();
      setMessage('Panier mis en attente : le caissier le retrouvera dans la liste.');
    });
  }

  // --- affichage ---------------------------------------------------------------
  if (done) {
    return (
      <Card className="space-y-4" role="status">
        <h2 className="text-xl font-bold">Vente {done.number} {localReceipt ? 'gardée sur l’appareil' : 'enregistrée'}</h2>
        {localReceipt ? (
          <p className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
            Elle sera envoyée dès que le réseau reviendra. Ce numéro est provisoire : le numéro définitif sera attribué à l’envoi.
          </p>
        ) : null}
        {done.duplicate ? <p className="text-sm text-muted-foreground">Cette vente avait déjà été enregistrée : rien n’a été doublé.</p> : null}
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Total</dt><dd className="font-semibold">{money(parseAmount(done.total) ?? 0n, done.currency)}</dd></div>
          <div><dt className="text-muted-foreground">Encaissé</dt><dd className="font-semibold">{money(parseAmount(done.paid) ?? 0n, done.currency)}</dd></div>
          <div><dt className="text-muted-foreground">Reste dû</dt><dd className="font-semibold">{money(parseAmount(done.balance) ?? 0n, done.currency)}</dd></div>
        </dl>
        {change > 0n ? <p className="text-lg font-bold">Monnaie rendue : {money(change, done.currency)}</p> : null}
        {localReceipt ? <InvoiceDocuments receipt={localReceipt} /> : <SaleReceipt saleId={done.id} />}
        <div className="flex flex-wrap gap-2">
          <Button onClick={reset}>Nouvelle vente</Button>
          {localReceipt ? null : <Button asChild variant="outline"><AppLink href={`/sales/${done.id}`}>Voir la vente</AppLink></Button>}
        </div>
      </Card>
    );
  }

  const noCash = payments.some((payment) => payment.method === 'cash' && !openCash.includes(payment.currency));

  return (
    <div className="space-y-4">
      {drafts.length > 0 ? (
        <Card className="space-y-2">
          <h2 className="font-bold">Paniers en attente</h2>
          <ul className="divide-y text-sm">
            {drafts.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold">{draft.label || `${draft.lines.length} article${draft.lines.length > 1 ? 's' : ''}`}</span>
                  <span className="block text-xs text-muted-foreground">{draft.at} · {draft.currency}</span>
                </span>
                <Button size="sm" variant="outline" onClick={() => loadDraft(draft)} disabled={lines.length > 0}>Reprendre</Button>
              </li>
            ))}
          </ul>
          {lines.length > 0 ? <p className="text-xs text-muted-foreground">Videz le panier en cours pour en reprendre un autre.</p> : null}
        </Card>
      ) : null}

      <Card>
        <div ref={searchBox} className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <label htmlFor="pos-search" className="block text-sm font-medium">Produit (nom, référence ou code-barres)</label>
            <input
              id="pos-search"
              type="search"
              value={term}
              onChange={(event) => {
                setTerm(event.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onClick={() => setOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setOpen(false);
                // Un lecteur de codes-barres « tape » le code puis Entrée : on ajoute le premier résultat.
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (query && results?.[0]) addProduct(results[0]);
                }
              }}
              autoComplete="off"
              className={input}
            />
          </div>
          <div>
            <label htmlFor="pos-currency" className="block text-sm font-medium">Devise de la vente</label>
            <select
              id="pos-currency"
              value={currency}
              disabled={lines.length > 0}
              onChange={(event) => setCurrency(event.target.value as Currency)}
              className={input}
            >
              <option value="USD">USD (dollar)</option>
              <option value="CDF">CDF (franc)</option>
            </select>
          </div>
        </div>
        {lines.length > 0 ? <p className="text-xs text-muted-foreground">La devise se choisit avant d’ajouter des produits.</p> : null}
        <Button type="button" size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? 'Fermer la liste ▴' : 'Voir les produits ▾'}
        </Button>
        {!open ? null : shown === null ? (
          <p role="status" className="text-sm text-muted-foreground">Chargement des produits…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">{query ? 'Aucun produit trouvé.' : 'Aucun produit à vendre pour le moment.'}</p>
        ) : (
          <>
            <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border bg-card text-sm">
              {shown.map((product) => {
                const base = suggestedPrice({ price: product.price, currency: product.currency }, currency, rate);
                return (
                  <li key={product.id} className="space-y-2 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="block font-semibold">{product.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {product.sku ? `${product.sku} · ` : ''}en stock : {product.stock} {product.unit}
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => addProduct(product)}>
                        {product.unit} · {base === null ? 'prix à saisir' : money(base, currency)}
                      </Button>
                      {product.units.map((unit) => {
                        const price = suggestedPrice({ price: unit.price, currency: unit.currency }, currency, rate);
                        return (
                          <Button key={unit.id} size="sm" variant="outline" onClick={() => addProduct(product, unit.id)}>
                            {unit.label} · {price === null ? 'prix à saisir' : money(price, currency)}
                          </Button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
            {shown.length >= (query ? SEARCH_LIMIT : LIST_LIMIT) ? (
              <p className="text-xs text-muted-foreground">Liste coupée : tapez le nom pour préciser.</p>
            ) : null}
          </>
        )}
        </div>
      </Card>

      {/* Bandeau et cadre orange : le panier se repère d'un coup d'œil parmi les autres blocs. */}
      <Card className="space-y-3 border-2 border-primary">
        <div className="-mx-5 -mt-5 flex items-center justify-between gap-2 rounded-t-[10px] bg-primary px-5 py-2 text-primary-foreground">
          <h2 className="font-bold">Panier</h2>
          <span className="text-sm font-semibold">{lines.length} article{lines.length > 1 ? 's' : ''} · {money(total, currency)}</span>
        </div>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">Le panier est vide. Cherchez un produit ci-dessus.</p>
        ) : (
          <ul className="divide-y">
            {lines.map((line, index) => {
              const parsed = parsedLines[index];
              const stockNeeded = parsed?.qty != null && line.factor != null ? (Number(parsed.qty) / 1000) * line.factor : null;
              return (
                <li key={line.key} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span>
                      <span className="block font-semibold">{line.name}</span>
                      <span className="block text-xs text-muted-foreground">{line.unitLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted"
                    >
                      Retirer
                    </button>
                  </div>
                  <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                    <div>
                      <label htmlFor={`qty-${line.key}`} className="block text-xs font-medium">Quantité</label>
                      <input
                        id={`qty-${line.key}`}
                        inputMode="decimal"
                        value={line.quantity}
                        aria-invalid={parsed?.qty === null || undefined}
                        onChange={(event) => setLines((current) => current.map((entry) => (entry.key === line.key ? { ...entry, quantity: event.target.value } : entry)))}
                        className={input}
                      />
                    </div>
                    <div>
                      <label htmlFor={`price-${line.key}`} className="block text-xs font-medium">Prix unitaire ({currency})</label>
                      <input
                        id={`price-${line.key}`}
                        inputMode="decimal"
                        value={line.price}
                        readOnly={!canOverride}
                        aria-invalid={parsed?.price === null || undefined}
                        onChange={(event) => setLines((current) => current.map((entry) => (entry.key === line.key ? { ...entry, price: event.target.value } : entry)))}
                        className={input}
                      />
                    </div>
                    <p className="pb-2.5 text-right font-semibold">
                      {parsed?.qty != null && parsed.price != null ? money(lineTotal(parsed.qty, parsed.price), currency) : '—'}
                    </p>
                  </div>
                  {stockNeeded !== null && line.stock !== undefined && stockNeeded > line.stock ? (
                    <p className="text-xs text-destructive">Stock insuffisant : {line.stock} disponible(s).</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {canDiscount && lines.length > 0 ? (
          <div className="max-w-xs">
            <label htmlFor="pos-discount" className="block text-sm font-medium">Remise ({currency})</label>
            <input id="pos-discount" inputMode="decimal" value={discountText} onChange={(event) => setDiscountText(event.target.value)} className={input} />
          </div>
        ) : null}

        <div className="max-w-md">
          <label htmlFor="pos-client-name" className="block text-sm font-medium">Nom du client (facultatif)</label>
          <input
            id="pos-client-name"
            value={customer ? customer.name : customerName}
            readOnly={customer !== null}
            onChange={(event) => setCustomerName(event.target.value)}
            maxLength={120}
            autoComplete="off"
            className={input}
          />
          {customer ? (
            <button type="button" onClick={() => setCustomer(null)} className="min-h-11 text-sm font-semibold underline">Retirer la fiche client</button>
          ) : null}
        </div>

        <dl className="space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between"><dt>Sous-total</dt><dd>{money(subtotal, currency)}</dd></div>
          {discount ? <div className="flex justify-between"><dt>Remise</dt><dd>− {money(discountValid && discount !== null ? discount : 0n, currency)}</dd></div> : null}
          <div className="flex justify-between text-lg font-bold"><dt>Total</dt><dd>{money(total, currency)}</dd></div>
        </dl>
      </Card>

      {canPay && lines.length > 0 ? (
        <Card className="space-y-3">
          <h2 className="font-bold">Paiement</h2>
          {payments.length > 0 ? (
            <ul className="space-y-3">
              {payments.map((payment) => (
                <li key={payment.key} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
                  <div>
                    <label htmlFor={`m-${payment.key}`} className="block text-xs font-medium">Mode</label>
                    <select id={`m-${payment.key}`} value={payment.method} className={input}
                      onChange={(event) => setPayments((current) => current.map((entry) => (entry.key === payment.key ? { ...entry, method: event.target.value as PaymentMethod } : entry)))}>
                      {PAYMENT_METHODS.map((method) => <option key={method} value={method}>{METHOD_LABELS[method]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`c-${payment.key}`} className="block text-xs font-medium">Devise reçue</label>
                    <select id={`c-${payment.key}`} value={payment.currency} className={input}
                      onChange={(event) => setPayments((current) => current.map((entry) => (entry.key === payment.key ? { ...entry, currency: event.target.value as Currency } : entry)))}>
                      <option value="CDF">CDF</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`a-${payment.key}`} className="block text-xs font-medium">Montant reçu</label>
                    <input id={`a-${payment.key}`} inputMode="decimal" value={payment.amount} className={input}
                      onChange={(event) => setPayments((current) => current.map((entry) => (entry.key === payment.key ? { ...entry, amount: event.target.value } : entry)))} />
                  </div>
                  <button type="button" onClick={() => setPayments((current) => current.filter((entry) => entry.key !== payment.key))}
                    className="min-h-11 rounded-lg px-3 text-sm font-semibold text-destructive hover:bg-muted">Retirer</button>
                  {payment.method !== 'cash' ? (
                    <div className="sm:col-span-4">
                      <label htmlFor={`r-${payment.key}`} className="block text-xs font-medium">Référence (facultatif)</label>
                      <input id={`r-${payment.key}`} value={payment.reference} className={input}
                        onChange={(event) => setPayments((current) => current.map((entry) => (entry.key === payment.key ? { ...entry, reference: event.target.value } : entry)))} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => addPayment('cash')}>+ Espèces</Button>
            <Button size="sm" variant="outline" onClick={() => addPayment('mobile_money')}>+ Mobile money</Button>
            <Button size="sm" variant="outline" onClick={() => addPayment('bank_card')}>+ Carte</Button>
            <Button size="sm" variant="outline" onClick={() => addPayment('bank_transfer')}>+ Virement</Button>
          </div>
          {noCash ? (
            <p role="alert" className="text-sm text-destructive">
              Aucune caisse ouverte dans la devise d’un paiement en espèces : ouvrez-la dans « Caisse ».
            </p>
          ) : null}
          {crossCurrency && rate === null ? (
            <p role="alert" className="text-sm text-destructive">Aucun taux de change enregistré : la conversion est impossible.</p>
          ) : null}
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt>Encaissé</dt><dd>{money(net, currency)}</dd></div>
            {change > 0n ? <div className="flex justify-between text-lg font-bold"><dt>Monnaie à rendre</dt><dd>{money(change, currency)}</dd></div> : null}
            {remaining > 0n ? <div className="flex justify-between font-semibold text-destructive"><dt>Reste à payer</dt><dd>{money(remaining, currency)}</dd></div> : null}
          </dl>

          {needsCustomer ? (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-semibold">Vente à crédit</p>
              {!canCredit ? (
                <p className="text-sm text-muted-foreground">Vous n’avez pas le droit de vendre à crédit : complétez le paiement.</p>
              ) : customer ? (
                <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>Client : <strong>{customer.name}</strong></span>
                  <button type="button" onClick={() => setCustomer(null)} className="min-h-11 px-3 text-sm font-semibold underline">Changer</button>
                </p>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="pos-customer" className="block text-sm font-medium">Client (nom ou téléphone)</label>
                  <input id="pos-customer" value={customerTerm} onChange={(event) => setCustomerTerm(event.target.value)} autoComplete="off" className={input} />
                  {customerTerm.trim() && customerResults.length > 0 ? (
                    <ul className="divide-y rounded-lg border text-sm">
                      {customerResults.map((entry) => (
                        <li key={entry.id}>
                          <button type="button" className="min-h-11 w-full px-3 py-2 text-left hover:bg-muted"
                            onClick={() => { setCustomer(entry); setCustomerTerm(''); setCustomerResults([]); }}>
                            {entry.name}{entry.phone ? ` · ${entry.phone}` : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : customerTerm.trim() ? (
                    <p className="text-xs text-muted-foreground">Aucun client trouvé. Créez d’abord sa fiche dans « Clients ».</p>
                  ) : null}
                </div>
              )}
              {canCredit && customer ? (
                <div className="max-w-xs">
                  <label htmlFor="pos-due" className="block text-sm font-medium">Échéance (facultatif)</label>
                  <input id="pos-due" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={input} />
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {message ? <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{message}</p> : null}

      {lines.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          {canPay ? (
            <Button size="lg" onClick={submit} pending={pending}>
              {pending ? 'Enregistrement…' : `Encaisser ${money(total, currency)}`}
            </Button>
          ) : null}
          <div className="flex flex-wrap items-end gap-2">
            {offlineMode ? null : <div>
              <label htmlFor="pos-label" className="block text-xs font-medium">Nom du panier (facultatif)</label>
              <input id="pos-label" value={label} onChange={(event) => setLabel(event.target.value)} className={`${input} w-48`} />
            </div>}
            {offlineMode ? null : <Button variant="outline" onClick={hold} disabled={pending}>Mettre en attente</Button>}
          </div>
          <Button variant="ghost" onClick={reset} disabled={pending}>Vider le panier</Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{message ? '' : canPay ? '' : 'Vous préparez les paniers : le caissier les encaisse.'}</p>
      )}
    </div>
  );
}
