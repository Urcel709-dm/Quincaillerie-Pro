'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/form-message';
import { SubmitButton } from '@/components/ui/submit-button';
import { acceptInvitation } from '@/services/invitations';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function AcceptInvitation({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInvitation, initial);
  return (
    <form action={action} className="space-y-4">
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <SubmitButton className="w-full" pendingLabel="Un instant…">Rejoindre l’entreprise</SubmitButton>
    </form>
  );
}
