import type { Metadata } from 'next';
import { CompanyForm } from '@/components/company-form';
import { ExchangeRateForm } from '@/components/exchange-rates';
import { PermissionMatrix } from '@/components/permission-matrix';
import { Card } from '@/components/ui/card';
import { findScreen } from '@/lib/navigation';
import { listRates } from '@/services/cash';
import { listPermissionCatalog, listRolePermissions } from '@/services/organization';
import { getCompany, logoDataUrl } from '@/services/company-queries';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Paramètres' };

const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Kinshasa' });

export default async function Page() {
  const { organization } = await requirePermission('settings.manage', 'exchange_rates.manage');
  const isOwner = organization.role === 'owner';
  const canEditCompany = organization.permissions.includes('settings.manage');
  const company = await getCompany(organization.id);
  const logo = company ? await logoDataUrl(organization.id, company.logo_path) : null;
  const rates = organization.permissions.includes('exchange_rates.manage') ? await listRates(organization.id) : [];
  const [catalog, granted] = isOwner
    ? await Promise.all([listPermissionCatalog(), listRolePermissions(organization.id)])
    : [[], {}];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{findScreen('/settings').label}</h1>

      {company ? (
        <CompanyForm company={company} logo={logo} canEdit={canEditCompany} />
      ) : (
        <Card className="space-y-1">
          <p className="font-bold">{organization.name}</p>
          <p className="text-sm text-muted-foreground">Les informations de l’entreprise sont illisibles pour le moment.</p>
        </Card>
      )}

      {organization.permissions.includes('exchange_rates.manage') ? (
        <section className="space-y-3" aria-labelledby="rates">
          <h2 id="rates" className="font-bold">Taux de change</h2>
          <ExchangeRateForm current={rates[0] ? String(rates[0].cdf_per_usd) : null} />
          {rates.length > 0 ? (
            <Card className="p-0">
              <ul className="divide-y text-sm">
                {rates.map((rate) => (
                  <li key={rate.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                    <span>1 USD = <strong>{String(rate.cdf_per_usd)}</strong> CDF{rate.note ? ` · ${rate.note}` : ''}</span>
                    <span className="text-muted-foreground">{when.format(new Date(rate.effective_at))}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="roles">
        <h2 id="roles" className="font-bold">Droits des rôles</h2>
        {isOwner ? (
          <>
            <p className="text-sm text-muted-foreground">
              Cochez ce que chaque rôle peut faire. Le propriétaire a toujours tous les droits. Un droit ne
              s’exerce que dans les boutiques affectées à la personne. Les changements s’appliquent à la prochaine
              ouverture de session.
            </p>
            <PermissionMatrix permissions={catalog} granted={granted} />
          </>
        ) : (
          <Card>
            <p className="text-sm text-muted-foreground">Seul le propriétaire modifie les droits des rôles.</p>
          </Card>
        )}
      </section>
    </div>
  );
}
