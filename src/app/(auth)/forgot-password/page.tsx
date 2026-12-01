import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { ForgotPasswordForm } from '@/components/auth-forms';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Mot de passe oublié' };

export default function ForgotPasswordPage() {
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Mot de passe oublié</h1>
        <p className="text-sm text-muted-foreground">
          Saisissez votre adresse : nous vous envoyons un lien pour en choisir un nouveau.
        </p>
        <ForgotPasswordForm />
      </Card>
      <p className="text-sm">
        <AppLink href="/login" className="font-semibold underline">
          Retour à la connexion
        </AppLink>
      </p>
    </>
  );
}
