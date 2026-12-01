import * as React from 'react';
import { cn } from '@/lib/utils';

/** Champ avec son libellé ; l'identifiant les relie pour les lecteurs d'écran. */
export function Field({ label, className, id, ...props }: React.ComponentProps<'input'> & { label: string; id: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        className={cn(
          'h-11 w-full rounded-lg border border-input bg-cardpx-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
          className,
        )}
        {...props}
      />
    </div>
  );
}
