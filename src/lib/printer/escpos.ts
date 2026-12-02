// Traduction d'un reçu en commandes ESC/POS, le langage des imprimantes à tickets.

import type { Raster } from './logo';
import type { ReceiptLine } from './receipt';

export type Encoding = 'ascii' | 'cp858' | 'utf8';

export type EscPosOptions = {
  encoding: Encoding;
  /** Lignes vides avant la découpe, pour que le texte dépasse de l'imprimante. */
  feed: number;
  cut: boolean;
};

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const LF = 0x0a;

// Table de caractères « Europe de l'Ouest » (CP858), caractères utiles en français.
const CP858: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'ç': 0x87, 'ê': 0x88,
  'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'É': 0x90, 'ô': 0x93, 'ö': 0x94, 'û': 0x96,
  'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, '£': 0x9c, '×': 0x9e, 'á': 0xa0, 'í': 0xa1,
  'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, '«': 0xae, '»': 0xaf, 'Â': 0xb6, 'À': 0xb7,
  'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, '€': 0xd5, 'Î': 0xd7, 'Ï': 0xd8, 'Ô': 0xe2, 'Û': 0xea,
  'Ù': 0xeb, '°': 0xf8, '²': 0xfd,
};

const ASCII: Record<string, string> = { '°': 'o', '²': '2', '³': '3', '×': 'x', '«': '"', '»': '"', 'Ø': 'D', 'ø': 'd' };

/** Version sans accents, caractère pour caractère : la mise en page ne bouge pas. */
export function toAscii(text: string): string {
  return Array.from(text, (char) => {
    const plain = ASCII[char] ?? char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /^[\x20-\x7e]$/.test(plain) ? plain : '?';
  }).join('');
}

function encodeText(text: string, encoding: Encoding): number[] {
  if (encoding === 'utf8') return Array.from(new TextEncoder().encode(text));
  if (encoding === 'ascii') return Array.from(toAscii(text), (c) => c.charCodeAt(0));
  return Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    if (code >= 0x20 && code < 0x7f) return code;
    return CP858[char] ?? toAscii(char).charCodeAt(0);
  });
}

export function encodeEscPos(lines: ReceiptLine[], { encoding, feed, cut }: EscPosOptions, logo?: Raster | null): Uint8Array {
  const bytes: number[] = [ESC, 0x40]; // remise à zéro
  // Beaucoup d'imprimantes démarrent en mode chinois : on en sort.
  if (encoding !== 'utf8') bytes.push(FS, 0x2e);
  if (encoding === 'cp858') bytes.push(ESC, 0x74, 19);

  if (logo && logo.width > 0 && logo.height > 0 && logo.height <= 0xffff && logo.width / 8 <= 0xffff) {
    // Image centrée (GS v 0), suivie d'un saut de ligne.
    const across = logo.width / 8;
    bytes.push(ESC, 0x61, 1, GS, 0x76, 0x30, 0, across & 0xff, across >> 8, logo.height & 0xff, logo.height >> 8);
    for (const byte of logo.data) bytes.push(byte);
    bytes.push(LF);
  }

  for (const line of lines) {
    bytes.push(ESC, 0x61, line.align === 'center' ? 1 : 0);
    bytes.push(ESC, 0x45, line.bold ? 1 : 0);
    bytes.push(GS, 0x21, line.tall ? 0x01 : 0x00);
    bytes.push(...encodeText(line.text, encoding), LF);
  }

  bytes.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0);
  for (let i = 0; i < feed; i++) bytes.push(LF);
  if (cut) bytes.push(GS, 0x56, 0x42, 0x00); // ignoré sans massicot
  return Uint8Array.from(bytes);
}
