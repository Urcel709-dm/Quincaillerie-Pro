'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const never = () => () => {};

/**
 * Ticket invisible à l'écran, seul élément imprimé par « Imprimer » du système.
 * Placé directement sous <body> pour que la feuille de style masque le reste.
 */
export function PrintTicket({ text }: { text: string }) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return inBrowser ? createPortal(<pre className="print-ticket">{text}</pre>, document.body) : null;
}
