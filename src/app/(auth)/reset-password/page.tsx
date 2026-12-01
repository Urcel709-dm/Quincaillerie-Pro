import type { Metadata } from 'next';
import { ResetPasswordForm } from '@/components/auth-forms';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Nouveau mot de passe' };

// On n'arrive ici qu'avec la session ouverte par le lien reçu par e-mail.
export default function ResetPasswordPage() {
  return (
    <Card className="space-y-4">
      <h1 className="text-lg font-bold">Nouveau mot de passe</h1>
      <ResetPasswordForm />
    </Card>
  );
}
