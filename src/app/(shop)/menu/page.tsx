import type { Metadata } from 'next';
import { InstallButton } from '@/components/install-button';
import { ScreenList } from '@/components/screen-list';
import { SignOutButton } from '@/components/sign-out-button';
import { Card } from '@/components/ui/card';
import { permissionsOf } from '@/lib/access';
import { visibleScreens } from '@/lib/navigation';
import { ROLE_LABELS } from '@/lib/permissions';
import { requireShopAccess } from '@/services/session';

export const metadata: Metadata = { title: 'Tous les écrans' };

export default async function MenuPage() {
  const { access, organization } = await requireShopAccess();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Tous les écrans</h1>
      <Card className="space-y-1">
        <p className="font-bold">{access.user.full_name || 'Compte'}</p>
        <p className="text-sm text-muted-foreground">
          {ROLE_LABELS[organization.role]} · {organization.name}
        </p>
        <SignOutButton className="-ml-3" />
      </Card>
      <InstallButton variant="outline" className="w-full" />
      <Card>
        <ScreenList screens={visibleScreens(permissionsOf(organization))} />
      </Card>
    </div>
  );
}
