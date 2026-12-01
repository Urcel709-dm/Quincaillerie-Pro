import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';

// Le jeton est dans l'adresse : ne pas la transmettre à d'autres sites.
export const metadata: Metadata = {
  title: 'Invitation',
  referrer: 'no-referrer',
  robots: { index: false },
};

export default function InvitationPage() {
  return (
    <Card className="space-y-2">
      <h1 className="text-lg font-bold">Rejoindre une entreprise</h1>
      <p className="text-sm text-muted-foreground">
        L’acceptation des invitations sera activée en phase 3.
      </p>
    </Card>
  );
}
