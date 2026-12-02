import type { Metadata } from 'next';
import { SyncScreen } from '@/components/sync-screen';
import { findScreen } from '@/lib/navigation';
import { requirePermission } from '@/services/session';
import { listServerConflicts } from '@/services/sync';

export const metadata: Metadata = { title: 'Synchronisation' };

export default async function Page() {
  const { organization } = await requirePermission('sales.create');
  const canResolve = organization.permissions.includes('sync.resolve');
  const conflicts = canResolve ? await listServerConflicts() : [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{findScreen('/sync').label}</h1>
      <p className="text-sm text-muted-foreground">
        Les ventes faites sans réseau sont gardées sur l’appareil puis envoyées dès que possible. Rien n’est perdu : un problème reste visible ici jusqu’à sa résolution.
      </p>
      <SyncScreen branches={organization.branches} conflicts={conflicts} canResolve={canResolve} />
    </div>
  );
}
