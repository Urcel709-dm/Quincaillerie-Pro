'use client';

import { LogOut } from 'lucide-react';
import { useSync } from '@/components/sync-provider';
import { SubmitButton } from '@/components/ui/submit-button';
import { setLocalLock } from '@/lib/offline/lock';
import { signOut } from '@/services/auth';

export function SignOutButton({ className }: { className?: string }) {
  const { counts } = useSync();
  const waiting = counts.pending + counts.failed;
  return (
    <form
      action={signOut}
      onSubmit={(event) => {
        // Les ventes en attente restent sur l'appareil, mais seul ce compte peut les envoyer.
        if (waiting > 0 && !window.confirm(`Il reste ${waiting} opération(s) à envoyer. Elles restent sur cet appareil et partiront à votre prochaine connexion avec ce compte. Se déconnecter quand même ?`)) {
          event.preventDefault();
          return;
        }
        setLocalLock(true);
      }}
    >
      <SubmitButton variant="ghost" size="sm" className={className} pendingLabel="Déconnexion…">
        <LogOut aria-hidden className="size-4" />
        Se déconnecter
      </SubmitButton>
    </form>
  );
}
