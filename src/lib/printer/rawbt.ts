// Pont vers l'application Android « RawBT », qui transmet les octets à
// l'imprimante (intégrée au POS, Bluetooth ou USB). Un site web ne peut pas
// parler directement à ces imprimantes.
// Format d'adresse repris du connecteur RawBT de la bibliothèque escpos-php.

export const RAWBT_STORE_URL = 'https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter';

export function rawbtUrl(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `intent:base64,${btoa(binary)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}
