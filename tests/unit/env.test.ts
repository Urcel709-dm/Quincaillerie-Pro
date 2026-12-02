import { describe, expect, it } from 'vitest';
import { isSecretSupabaseKey, readPublicEnv } from '@/lib/env';

// Jetons fabriqués pour le test : signature factice, aucune valeur réelle.
const jwt = (role: string) =>
  ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'signature-factice'].join('.');
const valid = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://exemple.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('anon'),
};

describe('configuration', () => {
  it('lit une configuration complète', () => {
    expect(readPublicEnv(valid).NEXT_PUBLIC_SITE_URL).toBe('http://localhost:3000');
    expect(readPublicEnv({ ...valid, NEXT_PUBLIC_SITE_URL: '' }).NEXT_PUBLIC_SITE_URL).toBe('http://localhost:3000');
  });

  it('nettoie les valeurs collées avec un espace, des guillemets ou une barre finale', () => {
    const env = readPublicEnv({
      ...valid,
      NEXT_PUBLIC_SUPABASE_URL: ' "https://exemple.supabase.co/" \n',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: `${valid.NEXT_PUBLIC_SUPABASE_ANON_KEY}\n`,
    });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('https://exemple.supabase.co');
    expect(env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe(valid.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  });

  it('nomme les variables manquantes', () => {
    expect(() => readPublicEnv({})).toThrow(/NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  });

  it('refuse une clé secrète à la place de la clé publique', () => {
    expect(isSecretSupabaseKey(jwt('service_role'))).toBe(true);
    expect(isSecretSupabaseKey('sb_secret_exemple_de_cle_factice')).toBe(true);
    expect(isSecretSupabaseKey(jwt('anon'))).toBe(false);
    expect(isSecretSupabaseKey('sb_publishable_exemple_factice')).toBe(false);
    expect(() => readPublicEnv({ ...valid, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('service_role') })).toThrow(/secrète/);
  });
});
