import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { accessSchema, landingFor, type Access, type AccessOrganization } from '@/lib/access';
import { readPublicEnv } from '@/lib/env';
import type { Permission } from '@/lib/permissions';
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

/** Connecté, mais impossible de lire ses droits : base pas à jour, service en panne… */
export class AccessUnavailableError extends Error {
  constructor() {
    super('Impossible de lire les droits de la personne connectée.');
    this.name = 'AccessUnavailableError';
  }
}

/**
 * Personne connectée et ses droits, lus dans la base (une seule fois par
 * requête). `null` : personne n'est connecté.
 *
 * Si la personne est connectée mais que ses droits sont illisibles, on lève une
 * erreur au lieu de répondre `null` : sinon elle serait renvoyée vers la
 * connexion, puis aussitôt vers l'application, en boucle.
 */
export const getAccess = cache(async (): Promise<Access | null> => {
  if (!isConfigured()) return null;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return null;
  const { data, error } = await supabase.rpc('my_access');
  if (error || !data) throw new AccessUnavailableError();
  const parsed = accessSchema.safeParse(data);
  if (!parsed.success) throw new AccessUnavailableError();
  return parsed.data;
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

/**
 * Pour un écran qui exige un droit : renvoie vers le menu qui n'y a pas accès.
 * Le menu cache déjà le lien ; ceci couvre l'adresse tapée à la main. La vraie
 * protection reste dans la base.
 */
export async function requirePermission(...anyOf: Permission[]): Promise<ShopAccess> {
  const shop = await requireShopAccess();
  if (!anyOf.some((permission) => shop.organization.permissions.includes(permission))) redirect('/menu');
  return shop;
}

/** Pour une action de formulaire : l'entreprise de la personne connectée, sans redirection. */
export async function shopContext(): Promise<ShopAccess | null> {
  try {
    const access = await getAccess();
    if (!access || landingFor(access)) return null;
    return { access, organization: access.organizations[0]! };
  } catch {
    return null;
  }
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
