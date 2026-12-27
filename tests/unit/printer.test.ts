import { describe, expect, it } from 'vitest';
import { encodeEscPos, toAscii } from '@/lib/printer/escpos';
import { toRaster } from '@/lib/printer/logo';
import { columnsFor, defaultProfile, parseProfile } from '@/lib/printer/profile';
import { rawbtUrl } from '@/lib/printer/rawbt';
import { layoutReceipt, printable, toPlainText, wrap, type Receipt } from '@/lib/printer/receipt';
import { SAMPLE_RECEIPT } from '@/lib/printer/sample';

const text = (receipt: Receipt, columns: number, banner?: string) =>
  toPlainText(layoutReceipt(receipt, { columns, banner, timeZone: 'Africa/Kinshasa' }), columns);

describe('mise en page du reçu', () => {
  it.each([32, 48])('tient dans %i colonnes avec tous les montants', (columns) => {
    const out = text(SAMPLE_RECEIPT, columns, 'TICKET DE TEST');
    for (const line of out.split('\n')) expect(line.length, line).toBeLessThanOrEqual(columns);
    for (const piece of ['TICKET DE TEST', 'N° TEST-000001', '15/12/2026 09:30', '60 000', '12 500',
      'Remise', '-2 000', 'TOTAL FC', '87 500', 'Espèces $', '40,00', 'Monnaie rendue FC', '26 500',
      'Taux : 1 $ = 2 850 FC', 'Payé', 'Merci de votre visite !']) {
      expect(out).toContain(piece);
    }
    // Désignation longue : entière, quitte à passer sur plusieurs lignes.
    for (const word of ['Câble', 'électrique', 'souple', '2,5', 'mm²']) expect(out).toContain(word);
  });

  it('ne tronque jamais un montant, même énorme', () => {
    const big: Receipt = {
      ...SAMPLE_RECEIPT,
      lines: [{ name: 'Fer à béton', unit: 'pièce', quantity: 12345.678, unit_price: 98765432.1, discount: 0, total: 1219326295.94 }],
      total: 1219326295.94,
    };
    for (const columns of [32, 48]) {
      const out = text(big, columns);
      for (const piece of ['12345,678', '98 765 432,10', '1 219 326 295,94']) expect(out).toContain(piece);
      for (const line of out.split('\n')) expect(line.length, line).toBeLessThanOrEqual(columns);
    }
  });

  it('annonce le reste à payer et le numéro provisoire d’une vente à crédit', () => {
    const credit: Receipt = {
      ...SAMPLE_RECEIPT, payments: [], paid: 0, balance: 87500,
      customer: { name: 'Chantier Kasa' }, provisional_number: 'A1-0012',
    };
    const out = text(credit, 32);
    expect(out).toContain('RESTE À PAYER FC');
    expect(out).toContain('Client : Chantier Kasa');
    expect(out).toContain('N° provisoire A1-0012');
    // Le taux figure toujours, même sans paiement dans une autre devise.
    expect(out).toContain('Taux : 1 $ = 2 850 FC');
    expect(text({ ...credit, cdf_per_usd: null }, 32)).not.toContain('Taux');
  });

  it('retire les commandes d’imprimante glissées dans un nom', () => {
    expect(printable('Marteau\u001b@\u001dV\u0000 neuf\r\n')).toBe('Marteau@V neuf');
    const hostile: Receipt = { ...SAMPLE_RECEIPT, cashier: 'A\u001bp\u0000' };
    const bytes = encodeEscPos(layoutReceipt(hostile, { columns: 32 }), { encoding: 'ascii', feed: 0, cut: false });
    expect(Buffer.from(bytes).includes(Buffer.from([0x1b, 0x70]))).toBe(false);
  });

  it('coupe aux espaces', () => {
    expect(wrap('un deux trois', 7)).toEqual(['un deux', 'trois']);
    expect(wrap('abcdefghij kl', 4)).toEqual(['abcd', 'efgh', 'ij', 'kl']);
    expect(wrap('', 4)).toEqual([]);
  });
});

describe('commandes ESC/POS', () => {
  const lines = [{ text: 'Câble é', align: 'center' as const, bold: true }];

  it('sans accents : seulement des caractères simples, même longueur', () => {
    expect(toAscii('Câble élec. 2,5 mm² N° çôù')).toBe('Cable elec. 2,5 mm2 No cou');
    const bytes = encodeEscPos(lines, { encoding: 'ascii', feed: 2, cut: false });
    expect(Buffer.from(bytes).toString('latin1')).toContain('Cable e\n');
    expect(bytes.every((b) => b < 0x80)).toBe(true);
    expect([...bytes.slice(0, 4)]).toEqual([0x1b, 0x40, 0x1c, 0x2e]);
  });

  it('CP858 : sélectionne la table et encode les accents', () => {
    const bytes = Buffer.from(encodeEscPos(lines, { encoding: 'cp858', feed: 0, cut: true }));
    expect(bytes.includes(Buffer.from([0x1b, 0x74, 19]))).toBe(true);
    expect(bytes.includes(Buffer.from([0x43, 0x83, 0x62, 0x6c, 0x65, 0x20, 0x82]))).toBe(true);
    expect([...bytes.subarray(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });

  it('UTF-8 : octets d’origine', () => {
    const bytes = Buffer.from(encodeEscPos(lines, { encoding: 'utf8', feed: 0, cut: false }));
    expect(bytes.includes(Buffer.from('Câble é', 'utf8'))).toBe(true);
  });

  it('prépare l’adresse RawBT sans perdre d’octet', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const url = rawbtUrl(bytes);
    const match = /^intent:base64,([A-Za-z0-9+/=]+)#Intent;scheme=rawbt;package=ru\.a402d\.rawbtprinter;end;$/.exec(url);
    expect(match).not.toBeNull();
    expect([...Buffer.from(match![1]!, 'base64')]).toEqual([...bytes]);
  });
});

describe('réglages d’impression', () => {
  it('propose RawBT sur Android et l’impression système ailleurs', () => {
    expect(defaultProfile(true).transport).toBe('rawbt');
    expect(defaultProfile(false).transport).toBe('system');
    expect([columnsFor(58), columnsFor(80)]).toEqual([32, 48]);
  });

  it('ignore un réglage abîmé', () => {
    expect(parseProfile('{pas du json', true)).toEqual(defaultProfile(true));
    expect(parseProfile('{"width":70}', true)).toEqual(defaultProfile(true));
    expect(parseProfile('{"width":80}', true).width).toBe(80);
  });
});

describe('logo sur le ticket thermique', () => {
  it('convertit des pixels en points : sombre = noir, transparent ou clair = blanc', () => {
    // 8 x 1 : noir, blanc, transparent, noir, gris foncé, gris clair, noir, blanc
    const px = [
      [0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 0], [0, 0, 0, 255],
      [50, 50, 50, 255], [220, 220, 220, 255], [0, 0, 0, 255], [255, 255, 255, 255],
    ].flat();
    const raster = toRaster(px, 8, 1);
    expect(raster.width).toBe(8);
    expect(raster.data[0]).toBe(0b10011010);
  });

  it('arrondit la largeur à un multiple de 8', () => {
    expect(toRaster(new Array(10 * 2 * 4).fill(0), 10, 2).width).toBe(16);
  });

  it('place l’image centrée (GS v 0) avant le texte', () => {
    const raster = { width: 16, height: 2, data: Uint8Array.from([1, 2, 3, 4]) };
    const bytes = [...encodeEscPos([{ text: 'A' }], { encoding: 'ascii', feed: 0, cut: false }, raster)];
    const start = bytes.findIndex((b, i) => b === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30);
    expect(start).toBeGreaterThan(0);
    expect(bytes.slice(start, start + 8)).toEqual([0x1d, 0x76, 0x30, 0, 2, 0, 2, 0]);
    expect(bytes.slice(start + 8, start + 12)).toEqual([1, 2, 3, 4]);
    expect(bytes.indexOf(0x41)).toBeGreaterThan(start + 12);
  });

  it('sans logo, rien ne change', () => {
    const without = encodeEscPos([{ text: 'A' }], { encoding: 'ascii', feed: 0, cut: false });
    expect(without.includes(0x76)).toBe(false);
  });
});
