import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';

export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Tout sauf les fichiers statiques (images, icônes, service worker, page
  // hors connexion) : ils doivent rester lisibles avant la connexion.
  matcher: ['/((?!_next/|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|html|webmanifest)$).*)'],
};
