// Montants en centimes entiers (bigint) : aucune erreur d'arrondi binaire.
// La base recalcule toujours ; ce module sert à la saisie et à l'affichage, et
// doit arrondir exactement comme elle (un test compare les deux).

export type Currency = 'CDF' | 'USD';

/** Montant en centièmes de l'unité. */
export type Minor = bigint;

/** Nombre de CDF pour 1 USD, multiplié par un million (NUMERIC(18,6)). */
export type Rate = bigint;

const RATE_SCALE = 1_000_000n;

function parseDecimal(input: string, decimals: number): bigint | null {
  // Espaces (y compris insécables) tolérés ; virgule ou point décimal.
  const text = input.replace(/\s/g, '').replace(',', '.');
  const match = /^(\d{1,16})(?:\.(\d*))?$/.exec(text);
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  if (fraction.length > decimals) return null;
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

/** « 1 250,50 » → 125050n. Renvoie null pour une saisie invalide ou négative. */
export function parseAmount(input: string): Minor | null {
  return parseDecimal(input, 2);
}

export function parseRate(input: string): Rate | null {
  const rate = parseDecimal(input, 6);
  return rate !== null && rate > 0n ? rate : null;
}

/**
 * Montant lu dans la base : nombre ou texte décimal, éventuellement négatif.
 * Au-delà de deux décimales, arrondi comme round() de PostgreSQL.
 */
export function fromDatabase(value: number | string): Minor {
  const text = typeof value === 'number' ? value.toFixed(2) : value.trim();
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new RangeError(`Montant illisible : ${text}`);
  const [, sign = '', whole = '', fraction = ''] = match;
  const cents = BigInt(whole + fraction.slice(0, 2).padEnd(2, '0')) + (Number(fraction[2] ?? 0) >= 5 ? 1n : 0n);
  return sign ? -cents : cents;
}

/** Écriture attendue par la base : « -1250.50 ». */
export function toDecimalString(amount: Minor): string {
  const absolute = amount < 0n ? -amount : amount;
  const digits = absolute.toString().padStart(3, '0');
  return `${amount < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** « 1 245 000 FC », « 310,00 $ ». Les centimes de franc ne s'affichent que s'ils existent. */
export function formatMoney(amount: Minor, currency: Currency): string {
  const [signed = '0', cents = '00'] = toDecimalString(amount).split('.');
  const grouped = signed.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  const showCents = currency === 'USD' || cents !== '00';
  const symbol = currency === 'USD' ? '$' : 'FC';
  return `${grouped}${showCents ? `,${cents}` : ''}\u00a0${symbol}`;
}

// Division arrondie au plus proche, la demie s'éloignant de zéro (comme
// round() de PostgreSQL). Le diviseur est positif.
function divideRounded(value: bigint, divisor: bigint): bigint {
  const absolute = value < 0n ? -value : value;
  const quotient = (absolute * 2n + divisor) / (divisor * 2n);
  return value < 0n ? -quotient : quotient;
}

export function convert(amount: Minor, from: Currency, to: Currency, rate: Rate): Minor {
  if (from === to) return amount;
  if (rate <= 0n) throw new RangeError('Le taux de change doit être positif.');
  return from === 'USD'
    ? divideRounded(amount * rate, RATE_SCALE)
    : divideRounded(amount * RATE_SCALE, rate);
}
