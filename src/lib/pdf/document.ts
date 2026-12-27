// Gabarit commun des documents A4 : en-tête de l'entreprise, tableaux, totaux et
// numérotation des pages. Chaque état de sortie ne décrit que son contenu.

import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

export type PdfCompany = {
  name: string;
  legalName?: string | null;
  address?: string | null;
  phone?: string | null;
  rccm?: string | null;
  nationalId?: string | null;
  taxNumber?: string | null;
  /** Logo en « data URL » (PNG ou JPEG) ; imprimé en haut à gauche de l'en-tête. */
  logo?: string | null;
};

export type PdfColumn = { header: string; align?: 'left' | 'right' };

export type PdfSection = {
  heading?: string;
  columns: PdfColumn[];
  rows: string[][];
  /** Lignes de total, en gras sous le tableau. */
  totals?: string[][];
  /** Texte affiché quand il n'y a aucune ligne. */
  empty?: string;
  /** Petit bloc sans en-tête, calé à droite : les totaux d'une facture. */
  summary?: boolean;
  /** Lignes à mettre en évidence (indices dans `rows`). */
  strong?: number[];
};

export type PdfSpec = {
  title: string;
  company: PdfCompany;
  branch?: string | null;
  /** Informations du document : numéro, période, client… */
  meta?: [label: string, value: string][];
  /** Mention bien visible : exemple, annulée, réimpression. */
  banner?: string;
  sections: PdfSection[];
  notes?: string[];
  landscape?: boolean;
  /** Mise en page serrée (facture) : petit logo, lignes rapprochées. */
  compact?: boolean;
  generatedAt: Date;
  timeZone?: string;
};

const STEEL: [number, number, number] = [31, 58, 82];

const SPECIAL: Record<string, string> = {
  '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', 'œ': 'oe', 'Œ': 'OE',
  '\u202f': '\u00a0', '€': 'EUR', 'ɛ': 'e', 'ɔ': 'o',
};

/**
 * Texte sûr pour les polices standard du PDF (Europe de l'Ouest). Les espaces
 * insécables sont gardés : un montant ne doit pas être coupé.
 */
export function pdfText(value: string): string {
  return Array.from(value.normalize('NFC'), (char) => {
    const mapped = SPECIAL[char];
    if (mapped !== undefined) return mapped;
    const code = char.codePointAt(0) ?? 0;
    if (char === '\n') return ' ';
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x202e)) return '';
    if (code <= 0xff) return char;
    if (/\p{M}/u.test(char)) return ''; // accent isolé que la police ne sait pas poser
    const plain = char.normalize('NFD').replace(/\p{M}/gu, '');
    return /^[\x20-\x7e]+$/.test(plain) ? plain : '?';
  }).join('');
}

/**
 * Dessine le logo dans le cadre donné, en gardant ses proportions. Renvoie la taille
 * occupée, ou nul s'il n'y a pas de logo ou s'il est illisible.
 */
export function drawLogo(doc: jsPDF, logo: string | null | undefined, x: number, y: number, maxWidth: number, maxHeight: number, center = false) {
  if (!logo || !logo.startsWith('data:image/')) return null;
  try {
    const props = doc.getImageProperties(logo);
    const scale = Math.min(maxWidth / props.width, maxHeight / props.height);
    const width = props.width * scale;
    const height = props.height * scale;
    doc.addImage(logo, props.fileType, center ? x + (maxWidth - width) / 2 : x, y, width, height, undefined, 'FAST');
    return { width, height };
  } catch {
    return null;
  }
}

const lastTableEnd = (doc: jsPDF) => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;

export function renderPdf(spec: PdfSpec, { compress = true } = {}): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: spec.landscape ? 'landscape' : 'portrait', compress });
  const compact = spec.compact === true;
  const MARGIN = compact ? 12 : 14;
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const right = width - MARGIN;
  doc.setProperties({ title: pdfText(spec.title), creator: 'Quincaillerie Pro' });

  const write = (text: string, x: number, y: number, size: number, bold = false, align: 'left' | 'right' = 'left') => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    doc.text(pdfText(text), x, y, { align });
  };

  // En-tête : entreprise à gauche, titre et informations à droite.
  const half = (width - 2 * MARGIN) / 2 - 4;
  let left = MARGIN + 4;
  const { company } = spec;
  // Logo à gauche, coordonnées à sa droite. Un logo illisible n'empêche pas le document.
  let textX = MARGIN;
  let logoBottom = 0;
  const logo = drawLogo(doc, company.logo, MARGIN, MARGIN, compact ? 18 : 38, compact ? 14 : 20);
  if (logo) {
    textX = MARGIN + logo.width + 4;
    logoBottom = MARGIN + logo.height;
  }
  const block = (text: string | null | undefined, size = compact ? 8 : 9, bold = false) => {
    if (!text) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    for (const line of doc.splitTextToSize(pdfText(text), half - (textX - MARGIN)) as string[]) {
      doc.text(line, textX, left);
      left += size * (compact ? 0.4 : 0.45);
    }
  };
  block(company.name, compact ? 12 : 14, true);
  if (company.legalName !== company.name) block(company.legalName);
  block(spec.branch);
  block(company.address);
  block(company.phone ? `Tél. ${company.phone}` : null);
  block([company.rccm && `RCCM ${company.rccm}`, company.nationalId && `Id. Nat. ${company.nationalId}`,
    company.taxNumber && `N° Impôt ${company.taxNumber}`].filter(Boolean).join('  '));

  let top = MARGIN + 5;
  doc.setTextColor(...STEEL);
  write(spec.title, right, top, compact ? 14 : 15, true, 'right');
  doc.setTextColor(0);
  top += compact ? 5.5 : 7;
  for (const [label, value] of spec.meta ?? []) {
    doc.setFont('helvetica', 'normal').setFontSize(compact ? 8.5 : 9);
    for (const line of doc.splitTextToSize(pdfText(`${label} : ${value}`), half) as string[]) {
      doc.text(line, right, top, { align: 'right' });
      top += compact ? 3.7 : 4.2;
    }
  }

  let y = Math.max(left, top, logoBottom) + (compact ? 0 : 3);
  if (compact) {
    doc.setDrawColor(...STEEL).setLineWidth(0.6).line(MARGIN, y, right, y);
    y += 3;
  }
  if (spec.banner) {
    doc.setTextColor(168, 50, 42);
    write(`*** ${spec.banner} ***`, MARGIN, y + 2, 12, true);
    doc.setTextColor(0);
    y += 8;
  }

  for (const section of spec.sections) {
    if (section.heading) {
      if (y > height - 40) {
        doc.addPage();
        y = MARGIN + 4;
      }
      write(section.heading, MARGIN, y + 3, 11, true);
      y += 6;
    }
    const align = (cells: string[]) =>
      cells.map((cell, i) => ({ content: pdfText(cell), styles: { halign: section.columns[i]?.align ?? 'left' } as const }));
    autoTable(doc, {
      startY: y,
      margin: { left: section.summary ? right - 85 : MARGIN, right: MARGIN, bottom: 16 },
      head: section.summary ? undefined : [align(section.columns.map((c) => c.header))],
      body: section.rows.length > 0
        ? section.rows.map(align)
        : [[{ content: pdfText(section.empty ?? 'Aucune ligne pour cette période.'), colSpan: section.columns.length }]],
      foot: section.totals?.map(align),
      showFoot: 'lastPage',
      theme: section.summary ? 'plain' : compact ? 'striped' : 'grid',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: compact ? 8.5 : 9, cellPadding: compact ? 1.2 : 1.8, lineColor: [211, 219, 227], textColor: [23, 34, 45] },
      didParseCell: (data) => {
        if (data.section !== 'body' || !section.strong?.includes(data.row.index)) return;
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fontSize = 10.5;
        data.cell.styles.fillColor = [233, 237, 242];
      },
      headStyles: { fillColor: STEEL, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [233, 237, 242], textColor: [23, 34, 45], fontStyle: 'bold' },
    });
    y = (lastTableEnd(doc) ?? y) + (compact ? 3 : 6);
  }

  for (const note of spec.notes ?? []) {
    doc.setFont('helvetica', 'normal').setFontSize(9);
    for (const line of doc.splitTextToSize(pdfText(note), width - 2 * MARGIN) as string[]) {
      if (y > height - 18) {
        doc.addPage();
        y = MARGIN + 4;
      }
      doc.text(line, MARGIN, y);
      y += 4.5;
    }
  }

  const stamp = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: spec.timeZone })
    .format(spec.generatedAt);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setTextColor(110);
    write(`Édité le ${stamp}`, MARGIN, height - 8, 8);
    write(`Page ${page} sur ${pages}`, right, height - 8, 8, false, 'right');
    doc.setTextColor(0);
  }
  return doc;
}
