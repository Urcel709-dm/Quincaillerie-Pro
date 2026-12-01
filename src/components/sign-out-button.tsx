'use client';

import { LogOut } from 'lucide-react';
import { SubmitButton } from '@/components/ui/submit-button';
import { signOut } from '@/services/auth';

export function SignOutButton({ className }: { className?: string }) {
  return (
    <form action={signOut}>
      <SubmitButton variant="ghost" size="sm" className={className} pendingLabel="Déconnexion…">
        <LogOut aria-hidden className="size-4" />
        Se déconnecter
      </SubmitButton>
    </form>
  );
}
