import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { readPublicEnv } from '@/lib/env';

/** Client Supabase côté serveur, avec la session de l'utilisateur : le RLS s'applique. */
export async function createClient() {
  const env = readPublicEnv();
  const store = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Un composant serveur ne peut pas écrire de cookie : le
          // rafraîchissement de session sera assuré par src/proxy.ts (phase 2).
        }
      },
    },
  });
}
