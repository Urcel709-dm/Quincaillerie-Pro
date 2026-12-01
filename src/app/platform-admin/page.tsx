import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { ReviewRegistration } from '@/components/review-registration';
import { SignOutButton } from '@/components/sign-out-button';
import { Card } from '@/components/ui/card';
import { listPendingRegistrations } from '@/services/registrations';
import { requirePlatformAdmin } from '@/services/session';

export const metadata: Metadata = { title: 'Administration de la plateforme' };

const date = (value: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export default async function PlatformAdminPage() {
  const access = await requirePlatformAdmin();
  const pending = await listPendingRegistrations();
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Administration de la plateforme</h1>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{access.user.full_name}</span>
          {access.organizations.length > 0 ? (
            <AppLink href="/dashboard" className="underline">
              Mon entreprise
            </AppLink>
          ) : null}
          <SignOutButton />
        </div>
      </div>
      <h2 className="font-bold">Demandes d’inscription ({pending.length})</h2>
      {pending.length === 0 ? (
        <Card>
          <p className="text-sm text-muted-foreground">Aucune demande en attente.</p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {pending.map((request) => (
            <li key={request.user_id}>
              <Card className="space-y-3">
                <div>
                  <p className="font-bold">{request.company_name}</p>
                  <p className="text-sm">
                    {request.full_name} · {request.email}
                    {request.phone ? ` · ${request.phone}` : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">Demandé le {date(request.requested_at)}</p>
                </div>
                <ReviewRegistration userId={request.user_id} company={request.company_name} />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
