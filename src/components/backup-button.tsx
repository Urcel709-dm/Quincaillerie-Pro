'use client';

import { useSync } from '@/components/sync-provider';
import { Button } from '@/components/ui/button';
import { buildBackup } from '@/lib/offline/backup';
import { localDb } from '@/lib/offline/db';

/** Télécharge les opérations en attente. Fonctionne sans réseau ; absent s'il n'y a rien. */
export function BackupButton() {
  const { counts } = useSync();
  if (counts.pending + counts.failed === 0) return null;

  async function save() {
    const db = localDb();
    const [ops, sales] = await Promise.all([db.outbox.toArray(), db.localSales.toArray()]);
    const now = Date.now();
    const url = URL.createObjectURL(new Blob([JSON.stringify(buildBackup(ops, sales, now), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `quincaillerie-secours-${new Date(now).toISOString().slice(0, 16).replace(':', 'h')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <Button type="button" variant="outline" size="sm" onClick={() => void save()}>
      Exporter les opérations en attente
    </Button>
  );
}
