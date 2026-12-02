import type { Metadata } from 'next';
import { PermissionMatrix } from '@/components/permission-matrix';
import { Card } from '@/components/ui/card';
import { findScreen } from '@/lib/navigation';
import { listPermissionCatalog, listRolePermissions } from '@/services/organization';
import { requirePermission } from '@/services/session';

export const metadata: Metadata = { title: 'Paramètres' };

export default async function Page() {
  const { organization } = await requirePermission('settings.manage', 'exchange_rates.manage');
  const isOwner = organization.role === 'owner';
  const [catalog, granted] = isOwner
    ? await Promise.all([listPermissionCatalog(), listRolePermissions(organization.id)])
    : [[], {}];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{findScreen('/settings').label}</h1>

      <Card className="space-y-1">
        <p className="font-bold">{organization.name}</p>
        <p className="text-sm text-muted-foreground">
          Les taux de change, les appareils et les informations de l’entreprise seront ajoutés avec les phases
          suivantes.
        </p>
      </Card>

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
