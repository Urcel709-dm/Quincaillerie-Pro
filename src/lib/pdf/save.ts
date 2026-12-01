// Enregistrement et partage d'un document, dans le navigateur.

import type { jsPDF } from 'jspdf';

/** « Rapport journalier », « 01/12/2026 » → rapport-journalier-01-12-2026.pdf */
export function pdfFileName(...parts: string[]): string {
  const name = parts.join(' ')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${name || 'document'}.pdf`;
}

export function savePdf(doc: jsPDF, fileName: string) {
  const url = URL.createObjectURL(doc.output('blob'));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Laisse au navigateur le temps de lire le fichier.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const asFile = (blob: Blob, fileName: string) => new File([blob], fileName, { type: 'application/pdf' });

/** Vrai si l'appareil sait transmettre un PDF à une autre application. */
export function canSharePdf(): boolean {
  try {
    return typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [asFile(new Blob(['%PDF-']), 'essai.pdf')] });
  } catch {
    return false;
  }
}

export async function sharePdf(doc: jsPDF, fileName: string) {
  try {
    await navigator.share({ files: [asFile(doc.output('blob'), fileName)], title: fileName });
  } catch (error) {
    // Fermer la fenêtre de partage n'est pas une erreur.
    if ((error as Error).name === 'AbortError') return;
    // Certains appareils refusent le partage après une longue préparation.
    savePdf(doc, fileName);
  }
}
