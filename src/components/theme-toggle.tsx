'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { chooseTheme, readTheme, subscribeTheme, type ThemeChoice } from '@/lib/theme';
import { cn } from '@/lib/utils';

const OPTIONS: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'auto', label: 'Automatique', icon: Monitor },
  { value: 'light', label: 'Clair', icon: Sun },
  { value: 'dark', label: 'Sombre', icon: Moon },
];

/** Trois boutons : suivre l'appareil, mode clair, mode sombre. */
export function ThemeToggle({ className }: { className?: string }) {
  // Au rendu serveur, le choix est inconnu : « automatique » par défaut.
  const current = useSyncExternalStore(subscribeTheme, readTheme, () => 'auto' as const);

  return (
    <div role="group" aria-label="Apparence" className={cn('inline-flex gap-0.5 rounded-lg border border-current/30 p-0.5', className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => chooseTheme(value)}
          aria-pressed={current === value}
          title={label}
          className={cn(
            'grid size-9 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
            current === value ? 'bg-primary text-primary-foreground' : 'hover:bg-current/10',
          )}
        >
          <Icon aria-hidden className="size-4" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
