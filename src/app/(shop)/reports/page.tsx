import type { Metadata } from 'next';
import { ReportActions } from '@/components/report-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { findScreen } from '@/lib/navigation';
import { PERIOD_KINDS, parseReportParams, REPORT_IDS, REPORT_TYPES } from '@/lib/reports';
import { buildReport, todayInKinshasa } from '@/services/reports';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Rapports' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const { organization } = await requirePermission('reports.view');
  const raw = await searchParams;
  const params = parseReportParams(
    { type: one(raw.type), period: one(raw.period), date: one(raw.date), branch: one(raw.branch) },
    todayInKinshasa(),
    organization.branches,
  );
  const definition = REPORT_TYPES[params.type];

  let spec = null;
  let problem: string | null = null;
  try {
    spec = await buildReport(
      params,
      { organizationId: organization.id, organizationName: organization.name, branches: organization.branches },
      new Date(),
    );
  } catch (error) {
    problem = error instanceof Error ? error.message : 'Rapport indisponible pour le moment.';
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{findScreen('/reports').label}</h1>
        <Badge>{definition.label}</Badge>
      </div>

      <form method="get" className="grid items-end gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Select id="type" label="Rapport" defaultValue={params.type}>
          {REPORT_IDS.map((id) => (
            <option key={id} value={id}>{REPORT_TYPES[id].label}</option>
          ))}
        </Select>
        <Select id="branch" label="Boutique" defaultValue={params.branchId ?? ''}>
          {definition.branch === 'optional' ? <option value="">Toutes</option> : null}
          {organization.branches.map((branch) => (
            <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>
          ))}
        </Select>
        <Select id="period" label="Période" defaultValue={params.kind}>
          {PERIOD_KINDS.map((kind) => (
            <option key={kind.id} value={kind.id}>{kind.label}</option>
          ))}
        </Select>
        <div className="space-y-1.5">
          <label htmlFor="date" className="block text-sm font-medium">Jour de référence</label>
          <input id="date" name="date" type="date" defaultValue={params.date}
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <Button type="submit">Afficher</Button>
        <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-5">
          {definition.period
            ? 'La période contient le jour de référence (semaine du lundi au dimanche).'
            : 'Ce rapport donne la situation à ce jour : la période ne s’applique pas.'}
        </p>
      </form>

      {problem ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">{problem}</p>
      ) : null}

      {spec ? (
        <>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">{spec.title}</h2>
            <p className="text-sm text-muted-foreground">
              {[spec.branch, ...(spec.meta ?? []).map(([label, value]) => `${label} : ${value}`)].filter(Boolean).join(' · ')}
            </p>
          </div>
          {spec.sections.map((section, index) => (
            <section key={index} className="space-y-2">
              {section.heading ? <h3 className="font-bold">{section.heading}</h3> : null}
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full min-w-max text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      {section.columns.map((column, i) => (
                        <th key={i} scope="col" className={`px-3 py-2 font-semibold ${column.align === 'right' ? 'text-right' : ''}`}>{column.header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {section.rows.length === 0 ? (
                      <tr><td colSpan={section.columns.length} className="px-3 py-4 text-center text-muted-foreground">{section.empty ?? 'Aucune ligne.'}</td></tr>
                    ) : (
                      section.rows.map((row, r) => (
                        <tr key={r}>
                          {row.map((cell, c) => (
                            <td key={c} className={`px-3 py-2 ${section.columns[c]?.align === 'right' ? 'text-right tabular-nums' : ''}`}>{cell}</td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {section.totals && section.totals.length > 0 ? (
                    <tfoot>
                      {section.totals.map((row, r) => (
                        <tr key={r} className="border-t font-bold">
                          {row.map((cell, c) => (
                            <td key={c} className={`px-3 py-2 ${section.columns[c]?.align === 'right' ? 'text-right tabular-nums' : ''}`}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tfoot>
                  ) : null}
                </table>
              </div>
            </section>
          ))}
          {(spec.notes ?? []).map((note, index) => (
            <p key={index} className="text-xs text-muted-foreground">{note}</p>
          ))}
          <ReportActions spec={spec} fileLabel={`${definition.label} ${params.date}`} />
        </>
      ) : null}
    </div>
  );
}
