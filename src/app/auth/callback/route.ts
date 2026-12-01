import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/route-access';
import { exchangeCode } from '@/services/session';

/**
 * Redirection vers un chemin du site, sans écrire de nom de domaine : le
 * navigateur reste sur l'adresse qu'il utilise (et garde donc ses cookies),
 * quel que soit le nom que le serveur se donne derrière un relais.
 */
const goTo = (path: string) => new NextResponse(null, { status: 303, headers: { Location: path } });

// Page d'arrivée des liens reçus par e-mail (confirmation, mot de passe oublié).
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next')) ?? '/dashboard';
  if (code && (await exchangeCode(code))) return goTo(next);
  return goTo('/login?error=link');
}
