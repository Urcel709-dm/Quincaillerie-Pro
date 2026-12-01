import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { accessSchema, landingFor, type Access, type AccessOrganization } from '@/lib/access';
import { readPublicEnv } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

/** Faux si l'adresse ou la clé du projet Supabase manque. */
export function isConfigured(): boolean {
  try {
    readPublicEnv();
    return true;
  } catch {
    return false;
  }
}

/**
 * Personne connectée et ses droits, lus dans la base (une seule fois par
 * requête). `null` : personne n'est connecté, ou la connexion est impossible.
 */
export const getAccess = cache(async (): Promise<Access | null> => {
  if (!isConfigured()) return null;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return null;
  const { data, error } = await supabase.rpc('my_access');
  if (error || !data) return null;
  const parsed = accessSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
});

export type ShopAccess = { access: Access; organization: AccessOrganization };

/** Pour les écrans de l'entreprise : renvoie ailleurs qui n'y a pas accès. */
export async function requireShopAccess(): Promise<ShopAccess> {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (landingFor(access)) redirect(landingFor(access)!);
  // Une seule entreprise pour l'instant ; le choix viendra avec la phase 3.
  return { access, organization: access.organizations[0]! };
}

export async function requirePlatformAdmin(): Promise<Access> {
  const access = await getAccess();
  if (!access) redirect('/login');
  if (!access.platform_admin) redirect('/dashboard');
  return access;
}

/** Échange le code d'un lien reçu par e-mail contre une session. */
export async function exchangeCode(code: string): Promise<boolean> {
  if (!isConfigured()) return false;
  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return !error;
}
