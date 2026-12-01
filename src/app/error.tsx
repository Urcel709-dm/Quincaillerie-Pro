'use client';

import { SignOutButton } from '@/components/sign-out-button';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/errors';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  const { title, detail } = describeError(error);
  return (
    <main role="alert" className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-start justify-center gap-4 px-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      {detail ? <p className="text-muted-foreground">{detail}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={reset}>Réessayer</Button>
        {/* Une personne bloquée par une erreur doit pouvoir quitter sa session. */}
        <SignOutButton />
      </div>
    </main>
  );
}
