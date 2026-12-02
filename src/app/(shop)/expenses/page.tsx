import type { Metadata } from 'next';
import { BranchTabs } from '@/components/branch-tabs';
import { CancelExpenseForm, CategoryRow, NewCategoryForm, NewExpenseForm } from '@/components/expense-forms';
import { ExpensesPdf } from '@/components/expenses-pdf';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { formatMoney, fromDatabase } from '@/lib/money';
import { findScreen } from '@/lib/navigation';
import { periodRange } from '@/lib/pdf/period';
import { METHOD_LABELS, type PaymentMethod } from '@/lib/sales';
import { pickBranch } from '@/lib/stock';
import { EXPENSES_LIMIT, listExpenseCategories, listExpenses } from '@/services/expenses-queries';
import { companyFields, getCompany } from '@/services/company-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Dépenses' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'UTC' });
const thisMonth = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Kinshasa' }).format(new Date()).slice(0, 7);

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('expenses.view');
  const params = await searchParams;
  const branch = pickBranch(organization.branches, one(params.branch));
  if (!branch) return null;
  const monthParam = one(params.month);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : thisMonth();
  const period = periodRange('month', `${month}-01`);
  const categoryParam = one(params.category);

  const [categories, allCategories] = await Promise.all([
    listExpenseCategories(organization.id),
    listExpenseCategories(organization.id, { archived: true }),
  ]);
  const names = new Map(allCategories.map((category) => [category.id, category.name]));
  const categoryId = names.has(categoryParam) ? categoryParam : undefined;
  const { rows, truncated } = await listExpenses(branch.id, { from: period.from, to: period.to, categoryId });
  const companyRow = await getCompany(organization.id);
  const company = companyRow ? companyFields(companyRow) : { name: organization.name };

  const totals = { CDF: 0n, USD: 0n };
  for (const row of rows) if (!row.cancelled_at) totals[row.currency] += fromDatabase(row.amount);

  const permissions = organization.permissions;
  const canCreate = permissions.includes('expenses.create');
  const canCancel = permissions.includes('expenses.cancel');
  const canManageCategories = permissions.includes('settings.manage');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/expenses').label}</h1>
        <Badge>{branch.code} · {branch.name}</Badge>
        {totals.CDF > 0n ? <Badge>{formatMoney(totals.CDF, 'CDF')}</Badge> : null}
        {totals.USD > 0n ? <Badge>{formatMoney(totals.USD, 'USD')}</Badge> : null}
      </div>
      <BranchTabs branches={organization.branches} current={branch.id} base="/expenses" />

      <form method="get" className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[12rem_1fr_auto]">
        <input type="hidden" name="branch" value={branch.id} />
        <div className="space-y-1.5">
          <label htmlFor="month" className="block text-sm font-medium">Mois</label>
          <input id="month" name="month" type="month" defaultValue={month}
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <Select id="category" label="Catégorie" defaultValue={categoryId ?? ''}>
          <option value="">Toutes</option>
          {allCategories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}{category.archived_at ? ' (archivée)' : ''}</option>
          ))}
        </Select>
        <Button type="submit">Afficher</Button>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Aucune dépense sur cette période.</p>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {rows.map((row) => (
              <li key={row.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className={row.cancelled_at ? 'block font-semibold line-through' : 'block font-semibold'}>{row.description}</span>
                    <span className="block text-xs text-muted-foreground">
                      {day.format(new Date(`${row.spent_on}T00:00:00Z`))} · {names.get(row.category_id) ?? 'Catégorie'} ·{' '}
                      {METHOD_LABELS[row.method as PaymentMethod] ?? row.method}
                      {row.attachmentUrl ? (
                        <>
                          {' · '}
                          <a href={row.attachmentUrl} target="_blank" rel="noreferrer" className="font-semibold underline">Justificatif</a>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {row.cancelled_at ? <Badge className="bg-destructive/10 text-destructive">Annulée</Badge> : null}
                    <span className="font-semibold">{formatMoney(fromDatabase(row.amount), row.currency)}</span>
                  </span>
                </div>
                {row.cancelled_at && row.cancel_reason ? (
                  <p className="text-xs text-muted-foreground">Motif : {row.cancel_reason}</p>
                ) : null}
                {canCancel && !row.cancelled_at ? <CancelExpenseForm id={row.id} /> : null}
              </li>
            ))}
          </ul>
          {truncated ? (
            <p className="text-sm text-muted-foreground">
              Seules les {EXPENSES_LIMIT} dépenses les plus récentes sont affichées : choisissez une catégorie pour affiner.
            </p>
          ) : null}
          <ExpensesPdf
            rows={rows.map((row) => ({
              spent_on: row.spent_on,
              category: names.get(row.category_id) ?? 'Catégorie',
              description: row.description,
              method: row.method,
              currency: row.currency,
              amount: row.amount,
              cancelled_at: row.cancelled_at,
            }))}
            period={period}
            company={company}
            logoPath={companyRow?.logo_path ?? null}
            branchName={branch.name}
          />
        </>
      )}

      {canCreate ? (
        categories.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {canManageCategories ? 'Créez d’abord une catégorie de dépenses ci-dessous.' : 'Aucune catégorie de dépenses : demandez au propriétaire d’en créer.'}
          </p>
        ) : (
          <NewExpenseForm branchId={branch.id} categories={categories} />
        )
      ) : null}

      {canManageCategories ? (
        <Card className="space-y-3">
          <h2 className="font-bold">Catégories de dépenses</h2>
          <ul className="divide-y">
            {categories.map((category) => (
              <CategoryRow key={category.id} id={category.id} name={category.name} />
            ))}
          </ul>
          <NewCategoryForm />
        </Card>
      ) : null}
    </div>
  );
}
