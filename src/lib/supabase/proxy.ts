import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { readPublicEnv } from '@/lib/env';
import { routeAccess } from '@/lib/route-access';

function configured() {
  try {
    return readPublicEnv();
  } catch {
    return null;
  }
}

/**
 * Rafraîchit la session (les cookies de connexion expirent) puis applique
 * l'accès par adresse. Sans projet Supabase configuré, personne n'est connecté.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  let authenticated = false;

  const env = configured();
  if (env) {
    const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookies) => {
          for (const { name, value } of cookies) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookies) response.cookies.set(name, value, options);
        },
      },
    });
    try {
      // Vérifie la signature du jeton : on ne se fie pas au seul cookie.
      const { data } = await supabase.auth.getClaims();
      authenticated = Boolean(data?.claims);
    } catch {
      authenticated = false;
    }
  }

  const decision = routeAccess(request.nextUrl.pathname, authenticated);
  if (!decision) return response;

  const target = request.nextUrl.clone();
  target.pathname = decision.redirect;
  target.search = decision.next ? `?next=${encodeURIComponent(decision.next)}` : '';
  const redirect = NextResponse.redirect(target);
  // Garde les cookies rafraîchis par le contrôle ci-dessus.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}
