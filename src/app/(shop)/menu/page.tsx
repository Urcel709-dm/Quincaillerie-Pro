import type { Metadata } from 'next';
import { ScreenList } from '@/components/screen-list';
import { Card } from '@/components/ui/card';
import { visibleScreens } from '@/lib/navigation';
import { PERMISSIONS } from '@/lib/permissions';

export const metadata: Metadata = { title: 'Tous les écrans' };

export default function MenuPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Tous les écrans</h1>
      <Card>
        <ScreenList screens={visibleScreens(new Set(PERMISSIONS))} />
      </Card>
    </div>
  );
}
