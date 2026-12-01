import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';

export const metadata: Metadata = { title: 'Connexion' };

export default function LoginPage() {
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Connexion</h1>
        <p className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
          La connexion sera activée en phase 2.
        </p>
        <fieldset disabled className="space-y-4">
          <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" />
          <Field id="password" label="Mot de passe" type="password" autoComplete="current-password" />
          <Button className="w-full">Se connecter</Button>
        </fieldset>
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
