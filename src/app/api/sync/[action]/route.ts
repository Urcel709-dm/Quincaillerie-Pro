import { NextResponse, type NextRequest } from 'next/server';
import { sameOrigin } from '@/lib/same-origin';
import { loadLogo, loadOfflineProfile, pullCatalog, pullHistory, pushOperations, registerDevice } from '@/services/sync-core';

// Synchronisation hors connexion. Même session (cookies) et mêmes contrôles que le
// reste de l'application : la base vérifie les droits, le stock et les montants.

const HANDLERS: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
  profile: (body) => loadOfflineProfile(body.branchId),
  register: registerDevice,
  push: pushOperations,
  pull: pullCatalog,
  history: pullHistory,
  logo: (body) => loadLogo(body.path),
};

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  // Un autre site ne doit pas pouvoir écrire avec la session de la personne.
  if (!sameOrigin(request.headers)) return reply({ ok: false, error: 'Origine refusée.' }, 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({ ok: false, error: 'Format refusé.' }, 415);

  const { action } = await context.params;
  const handler = Object.hasOwn(HANDLERS, action) ? HANDLERS[action] : undefined;
  if (!handler) return reply({ ok: false, error: 'Adresse inconnue.' }, 404);

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ ok: false, error: 'Demande illisible.' }, 400);

  try {
    return reply(await handler(body as Record<string, unknown>));
  } catch {
    return reply({ ok: false, error: 'Le serveur a rencontré un problème. Les opérations restent sur l’appareil.' }, 500);
  }
}
