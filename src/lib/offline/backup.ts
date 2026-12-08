// Copie de secours des opérations pas encore appliquées par le serveur, avec les
// reçus des ventes concernées. C'est une preuve à conserver (et à ressaisir au
// besoin), pas un fichier que l'application sait réimporter.

import type { LocalSaleRecord } from '@/lib/offline/db';
import type { OutboxOp } from '@/lib/sync/model';

export function buildBackup(ops: readonly OutboxOp[], sales: readonly LocalSaleRecord[], now: number) {
  const unsent = ops.filter((op) => op.state !== 'synced' && op.state !== 'discarded').sort((a, b) => a.createdAt - b.createdAt);
  const wanted = new Set(unsent.map((op) => op.opId));
  return {
    application: 'Quincaillerie Pro',
    exportedAt: new Date(now).toISOString(),
    operations: unsent,
    receipts: sales.filter((sale) => wanted.has(sale.opId)).map((sale) => sale.receipt),
  };
}
