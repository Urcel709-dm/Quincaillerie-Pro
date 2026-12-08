import { AppShell } from '@/components/app-shell';
import { SyncBanner } from '@/components/sync-banner';
import { SyncProvider } from '@/components/sync-provider';
import { permissionsOf } from '@/lib/access';
import { ROLE_LABELS } from '@/lib/permissions';
import { requireShopAccess } from '@/services/session';

// Chaque écran de l'entreprise passe ici : sans compte actif rattaché à une
// entreprise, la personne est renvoyée ailleurs avant tout affichage.
export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const { access, organization } = await requireShopAccess();
  return (
    <SyncProvider
      userId={access.user.id}
      organizationId={organization.id}
      branchId={organization.branches[0]?.id}
      canSell={organization.permissions.includes('sales.create')}
      deviceLabel={(access.user.full_name || 'Appareil').slice(0, 80)}
    >
      <AppShell
        granted={permissionsOf(organization)}
        platformAdmin={access.platform_admin}
        user={{ name: access.user.full_name, role: ROLE_LABELS[organization.role], organization: organization.name }}
        notice={organization.status === 'suspended' ? 'Entreprise suspendue : consultation seule.' : undefined}
        banner={<SyncBanner />}
      >
        {children}
      </AppShell>
    </SyncProvider>
  );
}
