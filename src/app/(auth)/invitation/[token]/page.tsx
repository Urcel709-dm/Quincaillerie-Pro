import type { Metadata } from 'next';
import { AcceptInvitation } from '@/components/accept-invitation';
import { AppLink } from '@/components/app-link';
import { Card } from '@/components/ui/card';
import { invitationTokenSchema } from '@/validations/organization';
import { getAccess } from '@/services/session';

// Le jeton est dans l'adresse : ne pas la transmettre à d'autres sites.
export const metadata: Metadata = {
  title: 'Invitation',
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!invitationTokenSchema.safeParse(token).success) {
    return (
      <Card className="space-y-2">
        <h1 className="text-lg font-bold">Invitation introuvable</h1>
        <p className="text-sm text-muted-foreground">
          Ce lien est incomplet. Demandez-en un nouveau à la personne qui vous a invité.
        </p>
      </Card>
    );
  }

  const access = await getAccess();
  const here = `/invitation/${token}`;

  if (!access) {
    return (
      <Card className="space-y-4">
        <h1 className="text-lg font-bold">Rejoindre une entreprise</h1>
        <p className="text-sm text-muted-foreground">
          Vous êtes invité à rejoindre une quincaillerie. Connectez-vous avec l’adresse e-mail à laquelle
          l’invitation a été envoyée. Si vous n’avez pas encore de compte, créez-le avec cette même adresse,
          puis rouvrez ce lien.
        </p>
        <div className="flex flex-wrap gap-2">
          <AppLink
            href={`/login?next=${encodeURIComponent(here)}`}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Se connecter
          </AppLink>
          <AppLink
            href={`/register?next=${encodeURIComponent(here)}`}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-input px-4 text-sm font-semibold hover:bg-muted"
          >
            Créer mon compte
          </AppLink>
        </div>
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <h1 className="text-lg font-bold">Rejoindre une entreprise</h1>
      <p className="text-sm text-muted-foreground">
        Connecté en tant que <span className="font-semibold text-foreground">{access.user.full_name}</span>.
        L’invitation n’est valable que si elle a été envoyée à l’adresse de ce compte.
      </p>
      <AcceptInvitation token={token} />
    </Card>
  );
}
