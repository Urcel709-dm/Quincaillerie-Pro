'use client';

import { useFormStatus } from 'react-dom';
import * as React from 'react';
import { Button } from '@/components/ui/button';

/** Bouton d'envoi d'un formulaire : montre l'attente tant que l'action tourne. */
export function SubmitButton({
  children,
  pendingLabel,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'type' | 'pending'> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" pending={pending} {...props}>
      {pending ? (pendingLabel ?? children) : children}
    </Button>
  );
}
