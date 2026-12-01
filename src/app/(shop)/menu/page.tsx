import type { Metadata } from 'next';
import { Download } from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { ScreenList } from '@/components/screen-list';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { visibleScreens } from '@/lib/navigation';
import { PERMISSIONS } from '@/lib/permissions';

export const metadata: Metadata = { title: 'Tous les écrans' };

export default function MenuPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Tous les écrans</h1>
      <Button asChild variant="outline" className="w-full">
        <AppLink href="/installer">
          <Download aria-hidden className="size-5" />
          Installer l’application
        </AppLink>
      </Button>
      <Card>
        <ScreenList screens={visibleScreens(new Set(PERMISSIONS))} />
      </Card>
    </div>
  );
}
