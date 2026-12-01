// L'application et la base doivent dire la même chose : droits, codes d'erreur
// et arrondis des conversions. Ces tests comparent le TypeScript aux migrations.
import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_ERRORS } from '@/lib/errors';
import { convert, toDecimalString, type Currency } from '@/lib/money';
import { PERMISSIONS, ROLES } from '@/lib/permissions';
import { createDatabase } from '../db/harness.mjs';

let db: Awaited<ReturnType<typeof createDatabase>>;
beforeAll(async () => {
  db = await createDatabase();
});

describe('contrat entre l’application et la base', () => {
  it('mêmes permissions', async () => {
    const rows = await db.admin<{ code: string }>('select code from permissions');
    expect([...PERMISSIONS].sort()).toEqual(rows.map((r) => r.code).sort());
  });

  it('mêmes rôles', async () => {
    const rows = await db.admin<{ role: string }>('select unnest(enum_range(null::member_role))::text as role');
    expect(rows.map((r) => r.role)).toEqual([...ROLES]);
  });

  it('chaque code métier des migrations a un libellé, et inversement', () => {
    const folder = new URL('../../supabase/migrations/', import.meta.url);
    const sql = readdirSync(folder).map((f) => readFileSync(new URL(f, folder), 'utf8')).join('\n');
    const raised = new Set([...sql.matchAll(/errcode = '(QP\d{3})'/g)].map((m) => m[1]));
    expect([...raised].sort()).toEqual(Object.keys(BUSINESS_ERRORS).sort());
  });

  it('les conversions arrondissent comme PostgreSQL', async () => {
    // Suite pseudo-aléatoire fixe : un échec se reproduit à l'identique.
    let seed = 20261201n;
    const next = (max: bigint) => {
      seed = (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % (1n << 64n);
      return (seed >> 16n) % max;
    };
    const cases: { amount: bigint; from: Currency; to: Currency; rate: bigint }[] = [];
    for (let i = 0; i < 400; i++) {
      const from: Currency = i % 2 === 0 ? 'USD' : 'CDF';
      cases.push({
        amount: next(10_000_000_000n) - (i % 7 === 0 ? 5_000_000_000n : 0n),
        from,
        to: from === 'USD' ? 'CDF' : 'USD',
        rate: 1_000_000_000n + next(3_000_000_000n), // entre 1 000 et 4 000
      });
    }
    // Cas exactement à mi-chemin, positifs et négatifs.
    for (const amount of [1n, -1n, 3n, -3n]) {
      cases.push({ amount, from: 'USD', to: 'CDF', rate: 2_850_500_000n });
      cases.push({ amount: amount * 1000n, from: 'CDF', to: 'USD', rate: 2_000_000_000n });
    }
    const asText = (value: bigint) => `${value / 1_000_000n}.${String(value % 1_000_000n).padStart(6, '0')}`;
    const rows = await db.admin<{ result: string }>(
      `select app.convert((c->>'a')::numeric, (c->>'f')::currency_code, (c->>'t')::currency_code,
                          (c->>'r')::numeric)::text as result
         from jsonb_array_elements($1::jsonb) with ordinality as x(c, n) order by n`,
      [JSON.stringify(cases.map((c) => ({ a: toDecimalString(c.amount), f: c.from, t: c.to, r: asText(c.rate) })))],
    );
    expect(rows).toHaveLength(cases.length);
    cases.forEach((c, i) => {
      expect(toDecimalString(convert(c.amount, c.from, c.to, c.rate)), JSON.stringify(rows[i])).toBe(rows[i]?.result);
    });
  });
});
