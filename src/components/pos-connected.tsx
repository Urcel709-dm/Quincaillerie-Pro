'use client';

import { Pos } from '@/components/pos';
import { localSearch, useQueueSale } from '@/components/use-queue-sale';

/**
 * La caisse en ligne, avec le filet hors ligne : si le réseau lâche, la recherche
 * passe sur la copie locale et la vente est gardée sur l'appareil.
 */
export function PosConnected(props: React.ComponentProps<typeof Pos>) {
  const queueSale = useQueueSale();
  return <Pos {...props} fallback={localSearch} queueSale={queueSale} />;
}
