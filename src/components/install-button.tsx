'use client';

import { Download } from 'lucide-react';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { readInstallState, requestInstall, subscribeInstall } from '@/lib/pwa/install';
import { useAction } from '@/lib/use-action';

/** « Installer l'application » ; absent quand elle l'est déjà. */
export function InstallButton(props: Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'>) {
  const state = useSyncExternalStore(subscribeInstall, readInstallState, () => null);
  const { run, pending } = useAction(requestInstall);
  if (state === 'installed' || state === 'just-installed') return null;
  return (
    <Button {...props} pending={pending} onClick={() => run()}>
      {pending ? null : <Download aria-hidden className="size-5" />}
      Installer l’application
    </Button>
  );
}
