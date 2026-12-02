import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { RegisterForm } from '@/components/auth-forms';
import { Card } from '@/components/ui/card';
import { safeNext } from '@/lib/route-access';

export const metadata: Metadata = { title: 'Inscription' };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const next = safeNext((await searchParams).next) ?? undefined;
  const invited = next?.startsWith('/invitation/') === true;
  return (
    <>
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">{invited ? 'Créer mon compte' : 'Demande d’inscription'}</h1>
        <p className="text-sm text-muted-foreground">
          {invited
            ? 'Utilisez l’adresse e-mail à laquelle l’invitation a été envoyée. Vous rejoindrez ensuite l’entreprise qui vous a invité.'
            : 'Chaque nouvelle entreprise est validée par un administrateur avant son activation. Vous pourrez vous connecter pour suivre l’état de votre demande.'}
        </p>
        <RegisterForm next={next} />
      </Card>
      <p className="text-sm">
        Déjà inscrit ?{' '}
        <AppLink href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="font-semibold underline">
          Se connecter
        </AppLink>
      </p>
    </>
  );
}
