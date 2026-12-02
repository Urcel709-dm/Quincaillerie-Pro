'use client';

import { encodeEscPos } from './escpos';
import { columnsFor, type PrinterProfile } from './profile';
import type { Raster } from './logo';
import { rawbtUrl } from './rawbt';
import { layoutReceipt, type Receipt } from './receipt';

/**
 * Envoie un reçu à l'imprimante. À appeler directement depuis un clic : Android
 * n'ouvre une autre application que sur un geste de l'utilisateur.
 *
 * Pour l'impression par le système, le ticket doit être présent dans la page
 * (composant PrintTicket).
 */
export function printReceipt(receipt: Receipt, profile: PrinterProfile, banner?: string, logo?: Raster | null) {
  if (profile.transport === 'system') {
    window.print();
    return;
  }
  const lines = layoutReceipt(receipt, { columns: columnsFor(profile.width), banner });
  window.location.href = rawbtUrl(encodeEscPos(lines, profile, logo));
}
