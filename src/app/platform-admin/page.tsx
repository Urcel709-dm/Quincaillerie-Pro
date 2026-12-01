import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = { title: 'Administration de la plateforme' };

export default function PlatformAdminPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
      <h1 className="text-2xl font-bold">Administration de la plateforme</h1>
      <Card className="space-y-2">
        <p>Demandes d’inscription, entreprises, abonnements et statistiques globales.</p>
        <p className="text-sm text-muted-foreground">
          Réservé au super administrateur. Les demandes d’inscription seront traitées dès la phase 2.
        </p>
      </Card>
    </main>
  );
}
