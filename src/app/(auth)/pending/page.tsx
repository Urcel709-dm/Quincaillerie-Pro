import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { SignOutButton } from '@/components/sign-out-button';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { landingFor } from '@/lib/access';
import { getAccess } from '@/services/session';

export const metadata: Metadata = { title: 'Votre compte' };

export default async function PendingPage() {
  const access = await getAccess();
  if (!access) redirect('/login');
  const landing = landingFor(access);
  if (landing === null) redirect('/dashboard');
  if (landing === '/platform-admin') redirect('/platform-admin');

  const { status } = access.user;
  const request = access.registration;
  const content =
    status === 'pending'
      ? {
          title: 'Demande en cours de validation',
          text: `Votre demande pour « ${request?.company_name ?? 'votre entreprise'} » est reçue. Un administrateur la vérifie : revenez sur cette page pour suivre son état.`,
        }
      : status === 'rejected'
        ? {
            title: 'Demande non acceptée',
            text: `Votre demande n’a pas été acceptée.${request?.note ? ` Motif : ${request.note}` : ''}`,
          }
        : status === 'disabled'
          ? { title: 'Compte désactivé', text: 'Votre compte est désactivé. Contactez le responsable de votre entreprise.' }
          : {
              title: 'Aucune entreprise rattachée',
              text: 'Votre compte n’est rattaché à aucune entreprise. Si vous avez reçu une invitation, ouvrez le lien qu’elle contient.',
            };

  return (
    <Card className="space-y-4">
      <h1 className="text-lg font-bold">{content.title}</h1>
      <p className="text-sm">{content.text}</p>
      <p className="text-sm text-muted-foreground">Connecté : {access.user.full_name || 'compte sans nom'}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <AppLink href="/pending">Actualiser</AppLink>
        </Button>
        <SignOutButton />
      </div>
    </Card>
  );
}
