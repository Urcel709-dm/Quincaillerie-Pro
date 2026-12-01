import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';

export const metadata: Metadata = { title: 'Inscription' };

export default function RegisterPage() {
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Demande d’inscription</h1>
        <p className="text-sm text-muted-foreground">
          Chaque nouvelle entreprise est validée par un administrateur avant son activation.
        </p>
        <p className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
          L’inscription sera activée en phase 2.
        </p>
        <fieldset disabled className="space-y-4">
          <Field id="full-name" label="Nom complet" autoComplete="name" />
          <Field id="company" label="Nom de la quincaillerie" autoComplete="organization" />
          <Field id="phone" label="Téléphone" type="tel" autoComplete="tel" />
          <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" />
          <Field id="password" label="Mot de passe" type="password" autoComplete="new-password" />
          <Button className="w-full">Envoyer la demande</Button>
        </fieldset>
      </Card>
      <p className="text-sm">
        Déjà inscrit ?{' '}
        <AppLink href="/login" className="font-semibold underline">
          Se connecter
        </AppLink>
      </p>
    </>
  );
}
