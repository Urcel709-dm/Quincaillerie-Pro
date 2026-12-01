'use client';

import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

function PendingBar() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" className="nav-progress">
      <span className="sr-only">Chargement de la page…</span>
    </span>
  );
}

/**
 * Lien interne de l'application. Si la page tarde à venir (réseau lent), une
 * barre de chargement apparaît en haut de l'écran. Utiliser ce composant à la
 * place de next/link (règle ESLint).
 */
export function AppLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <PendingBar />
    </Link>
  );
}
