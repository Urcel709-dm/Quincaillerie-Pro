import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { LoginForm } from '@/components/auth-forms';
import { Card } from '@/components/ui/card';
import { safeNext } from '@/lib/route-access';
import { isConfigured } from '@/services/session';

export const metadata: Metadata = { title: 'Connexion' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { next, error } = await searchParams;
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Connexion</h1>
        {!isConfigured() ? (
          <p role="alert" className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
            Connexion non configurée : l’adresse du projet Supabase manque (fichier .env.local).
          </p>
        ) : null}
        {error === 'link' ? (
          <p role="alert" className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
            Ce lien n’est plus valide. Connectez-vous, ou demandez-en un nouveau.
          </p>
        ) : null}
        <LoginForm next={safeNext(next) ?? undefined} />
      </Card>
      <p className="text-sm">
        Pas encore de compte ?{' '}
        <AppLink href="/register" className="font-semibold underline">
          Demander une inscription
        </AppLink>
      </p>
    </>
  );
}
