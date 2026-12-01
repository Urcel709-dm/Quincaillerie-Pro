import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { RegisterForm } from '@/components/auth-forms';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Inscription' };

export default function RegisterPage() {
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Demande d’inscription</h1>
        <p className="text-sm text-muted-foreground">
          Chaque nouvelle entreprise est validée par un administrateur avant son activation. Vous
          pourrez vous connecter pour suivre l’état de votre demande.
        </p>
        <RegisterForm />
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
