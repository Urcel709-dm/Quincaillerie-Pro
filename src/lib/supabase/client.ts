import { createBrowserClient } from '@supabase/ssr';
import { readPublicEnv } from '@/lib/env';

/** Client Supabase du navigateur : agit avec les droits du compte connecté. */
export function createClient() {
  const env = readPublicEnv();
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
