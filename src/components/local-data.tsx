'use client';

import { liveQuery } from 'dexie';
import { useEffect, useMemo, useState } from 'react';
import { CustomerForm, ExpenseForm, PaymentForm } from '@/components/local-forms';
import { SyncBanner } from '@/components/sync-banner';
import { useSync } from '@/components/sync-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { listHistory, listLocalSales, localDb } from '@/lib/offline/db';
import { HISTORY_ENTITIES } from '@/lib/offline/history';
import { localLocked } from '@/lib/offline/lock';
import { buildView, searchRows, sectionOfPath, visibleSections, type LocalData, type SectionId, type ViewRow } from '@/lib/offline/views';

// L'adresse demandée (« /products » ouvert sans réseau) est lue avant que le
// routeur ne la réécrive.
const openedAt = typeof window === 'undefined' ? '' : window.location.pathname;

const SHOWN = 100;

type Loaded = Omit<LocalData, 'branchId' | 'userId' | 'ops'> & { syncedAt: number | null };

async function readLocal(userId: string): Promise<Loaded> {
  const db = localDb();
  const [products, stocks, customers, categories, localSales, synced, ...history] = await Promise.all([
    db.products.toArray(),
    db.branchProducts.toArray(),
    db.customers.toArray(),
    db.categories.toArray(),
    listLocalSales(userId),
    db.meta.get(`synced-at:${userId}`),
    ...HISTORY_ENTITIES.map((entity) => listHistory(userId, entity)),
  ]);
  return {
    products,
    stocks,
    customers,
    categories,
    localSales,
    syncedAt: (synced?.value as number | undefined) ?? null,
    history: Object.fromEntries(HISTORY_ENTITIES.map((entity, i) => [entity, (history[i] ?? []).map((r) => r.data)])) as Loaded['history'],
  };
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-xl space-y-3 p-6">
      <h1 className="text-2xl font-bold">Données de l’appareil</h1>
      <p className="text-sm text-muted-foreground">{children}</p>
      <a href="/dashboard" className="font-semibold underline">Ouvrir l’application</a>
    </main>
  );
}

/** Consultation sans serveur : tout vient de la copie gardée sur l'appareil. */
export function LocalDataScreen() {
  const { profile, device, ops, online, syncNow } = useSync();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [locked, setLocked] = useState<boolean | null>(null);
  const [section, setSection] = useState<SectionId | null>(() => sectionOfPath(openedAt));
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<'new' | NonNullable<ViewRow['debt']> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const userId = profile?.userId;

  useEffect(() => {
    // Lu après l'affichage : le serveur ne connaît pas ce réglage de l'appareil.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLocked(localLocked());
  }, []);

  useEffect(() => {
    if (!userId || locked !== false) return;
    // En direct : une synchronisation ou une vente met la liste à jour.
    const subscription = liveQuery(() => readLocal(userId)).subscribe({ next: setLoaded });
    return () => subscription.unsubscribe();
  }, [userId, locked]);

  const sections = useMemo(() => visibleSections(profile?.rights), [profile]);
  const current = sections.find((s) => s.id === section) ?? sections[0];
  const view = useMemo(
    () => (loaded && current && device ? buildView(current.id, { ...loaded, ops, branchId: device.branchId, userId: profile!.userId }) : null),
    [loaded, current, device, ops, profile],
  );
  const rows = useMemo(() => (view ? searchRows(view.rows, query) : []), [view, query]);

  if (locked) return <Message>Vous êtes déconnecté. Reconnectez-vous avec du réseau pour consulter les données.</Message>;
  if (locked === null) return <Message>Chargement…</Message>;
  if (!profile || !device || !current) {
    return <Message>Cet appareil n’est pas encore préparé. Connectez-vous avec du réseau une fois : les données seront copiées ici.</Message>;
  }

  // Les boutons suivent les droits du profil ; le serveur les revérifie à l'envoi.
  const granted = new Set((profile.rights ?? '').split(' ').slice(1));
  const canPay = current.id === 'credits' && granted.has('payments.record');
  const add =
    current.id === 'customers' && granted.has('customers.manage') ? 'Nouveau client'
    : current.id === 'expenses' && granted.has('expenses.create') ? 'Nouvelle dépense'
    : null;
  const common = {
    userId: profile.userId,
    onClose: () => setForm(null),
    onSaved: () => {
      setForm(null);
      setNotice('Enregistré sur l’appareil. L’envoi se fait dès que le réseau le permet.');
      void syncNow();
    },
  };
  const categories = (loaded?.history.expense_categories ?? []).map((c) => ({ id: String(c.id), name: String(c.name) }));

  return (
    <div className="mx-auto max-w-5xl pb-24">
      <SyncBanner />
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">Données de l’appareil</h1>
          <div className="ml-auto flex gap-3 text-sm">
            <a href="/offline-pos" className="font-semibold underline">Caisse</a>
            {online ? <a href="/dashboard" className="font-semibold underline">Application complète</a> : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {profile.company.name} · {profile.branch.name} · {profile.userName}
          {loaded?.syncedAt ? ` · mis à jour le ${new Date(loaded.syncedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
          . L’historique couvre 90 jours et les montants restant dus.
        </p>

        <nav aria-label="Rubriques" className="flex flex-wrap gap-2">
          {sections.map((s) => (
            <Button key={s.id} size="sm" variant={s.id === current.id ? 'default' : 'outline'} aria-pressed={s.id === current.id}
              onClick={() => { setSection(s.id); setQuery(''); setForm(null); setNotice(null); }}>
              {s.label}
            </Button>
          ))}
        </nav>

        {notice ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">{notice}</p> : null}
        {add && form === null ? <Button onClick={() => { setForm('new'); setNotice(null); }}>{add}</Button> : null}
        {form === 'new' && current.id === 'customers' ? <CustomerForm {...common} /> : null}
        {form === 'new' && current.id === 'expenses' ? <ExpenseForm {...common} branchId={device.branchId} categories={categories} /> : null}
        {form && form !== 'new' ? <PaymentForm key={form.saleId} {...common} debt={form} who={form.who} /> : null}

        <div className="space-y-1.5">
          <label htmlFor="local-q" className="block text-sm font-medium">Rechercher</label>
          <input id="local-q" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>

        {view ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
            <span>{rows.length} ligne(s)</span>
            {view.totals.map((total) => <span key={total}>{total}</span>)}
          </p>
        ) : null}

        {!view ? (
          <p role="status" className="text-sm text-muted-foreground">Lecture des données…</p>
        ) : rows.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {query ? 'Rien ne correspond.' : 'Rien à afficher sur cet appareil.'}
          </p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {rows.slice(0, SHOWN).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0">
                  <span className="block font-semibold">{r.title}</span>
                  <span className="block text-xs text-muted-foreground">{r.details}</span>
                </span>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {r.flag ? <Badge className="bg-warning-muted text-warning">{r.flag}</Badge> : null}
                  {r.value}
                  {canPay && r.debt ? (
                    <Button size="sm" variant="outline" onClick={() => { setForm(r.debt!); setNotice(null); window.scrollTo({ top: 0 }); }}>Encaisser</Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        {rows.length > SHOWN ? <p className="text-sm text-muted-foreground">{SHOWN} premières lignes : précisez la recherche.</p> : null}
      </div>
    </div>
  );
}
