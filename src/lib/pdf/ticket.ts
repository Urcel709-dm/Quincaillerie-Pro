// Reçu de caisse en PDF, au format du rouleau (58 ou 80 mm) : même mise en page
// que l'impression, pour l'enregistrer ou l'envoyer.

import { jsPDF } from 'jspdf';
import { columnsFor, type PrinterProfile } from '@/lib/printer/profile';
import { layoutReceipt, type Receipt } from '@/lib/printer/receipt';
import { drawLogo, pdfText } from './document';

export function ticketPdf(
  receipt: Receipt,
  width: PrinterProfile['width'],
  banner?: string,
  { compress = true, logo }: { compress?: boolean; logo?: string | null } = {},
): jsPDF {
  const columns = columnsFor(width);
  const lines = layoutReceipt(receipt, { columns, banner });
  // Courier : chaque caractère mesure 0,6 fois la taille de la police.
  const printable = width === 58 ? 48 : 72;
  const size = printable / columns / 0.6; // en millimètres
  const step = size * 1.3;
  const logoHeight = logo ? 18 : 0;
  const height = Math.max(width + 1, lines.length * step + 10 + (logo ? logoHeight + 3 : 0));
  const doc = new jsPDF({ unit: 'mm', format: [width, height], orientation: 'portrait', compress });
  const margin = (width - printable) / 2;

  let y = 5 + size;
  // Logo centré en tête du ticket.
  if (logo) {
    const maxWidth = Math.min(printable, 40);
    const drawn = drawLogo(doc, logo, (width - maxWidth) / 2, 4, maxWidth, logoHeight, true);
    if (drawn) {
      // Recentre selon la largeur réellement occupée.
      doc.setPage(1);
      y = 4 + drawn.height + 3 + size;
    }
  }
  for (const line of lines) {
    doc.setFont('courier', line.bold ? 'bold' : 'normal').setFontSize(size * (72 / 25.4));
    const center = line.align === 'center';
    doc.text(pdfText(line.text), center ? width / 2 : margin, y, { align: center ? 'center' : 'left' });
    y += step;
  }
  return doc;
}
