import { describe, expect, it } from 'vitest';
import { convert, formatMoney, parseAmount, parseRate, toDecimalString } from '@/lib/money';

const plain = (text: string) => text.replace(/ /g, ' ');

describe('saisie des montants', () => {
  it('accepte virgule, point et espaces', () => {
    expect(parseAmount('1 250,50')).toBe(125050n);
    expect(parseAmount('1 250.5')).toBe(125050n);
    expect(parseAmount('0')).toBe(0n);
    expect(parseAmount('12.')).toBe(1200n);
  });

  it('refuse ce qui n’est pas un montant', () => {
    for (const input of ['', ' ', '-5', 'abc', '1,234', '1.2.3', '1e3', ',5']) {
      expect(parseAmount(input), input).toBeNull();
    }
  });

  it('n’a pas d’erreur d’arrondi binaire', () => {
    expect(parseAmount('0.1')! + parseAmount('0.2')!).toBe(parseAmount('0.3'));
  });

  it('exige un taux positif', () => {
    expect(parseRate('2850')).toBe(2_850_000_000n);
    expect(parseRate('0')).toBeNull();
    expect(parseRate('-1')).toBeNull();
  });
});

describe('affichage', () => {
  it('écrit les francs sans centimes inutiles et les dollars avec', () => {
    expect(plain(formatMoney(124500000n, 'CDF'))).toBe('1 245 000 FC');
    expect(plain(formatMoney(150n, 'CDF'))).toBe('1,50 FC');
    expect(plain(formatMoney(31000n, 'USD'))).toBe('310,00 $');
    expect(plain(formatMoney(-100050n, 'USD'))).toBe('-1 000,50 $');
  });

  it('produit l’écriture attendue par la base', () => {
    expect(toDecimalString(5n)).toBe('0.05');
    expect(toDecimalString(-125050n)).toBe('-1250.50');
  });
});

describe('conversion', () => {
  const rate = parseRate('2850')!;
  it('convertit dans les deux sens', () => {
    expect(convert(4000n, 'USD', 'CDF', rate)).toBe(11_400_000n); // 40 $ = 114 000 FC
    expect(convert(8_750_000n, 'CDF', 'USD', rate)).toBe(3070n); // 87 500 FC = 30,70 $
    expect(convert(123n, 'CDF', 'CDF', rate)).toBe(123n);
  });

  it('refuse un taux nul', () => {
    expect(() => convert(100n, 'USD', 'CDF', 0n)).toThrow(RangeError);
  });
});
