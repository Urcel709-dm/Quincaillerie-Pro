// Code PIN des écrans ouverts sans réseau. Seule une empreinte est gardée.
//
// Limite à connaître : le code bloque l'écran. Il ne chiffre pas la base locale, et
// quatre chiffres se devinent pour qui extrait les données du téléphone.

export type PinRecord = { salt: string; hash: string; fails: number; until: number };

export const PIN_FORMAT = /^\d{4,8}$/;
const FREE_TRIES = 5;

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function derive(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150_000 },
    key,
    256,
  );
  return hex(bits);
}

export async function createPin(pin: string): Promise<PinRecord> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await derive(pin, salt), fails: 0, until: 0 };
}

/** Attente après des essais ratés : 30 s au cinquième, doublée ensuite, 15 minutes au plus. */
export const waitAfter = (fails: number): number => (fails < FREE_TRIES ? 0 : Math.min(30_000 * 2 ** (fails - FREE_TRIES), 900_000));

export async function checkPin(record: PinRecord, pin: string, now: number): Promise<{ ok: boolean; wait: number; record: PinRecord }> {
  if (now < record.until) return { ok: false, wait: record.until - now, record };
  if ((await derive(pin, record.salt)) === record.hash) return { ok: true, wait: 0, record: { ...record, fails: 0, until: 0 } };
  const fails = record.fails + 1;
  const wait = waitAfter(fails);
  return { ok: false, wait, record: { ...record, fails, until: wait ? now + wait : 0 } };
}
