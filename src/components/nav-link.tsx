'use client';

import { usePathname } from 'next/navigation';
import { AppLink } from '@/components/app-link';
import { cn } from '@/lib/utils';

/** Lien de navigation qui signale la page courante. */
export function NavLink({
  href,
  className,
  activeClassName,
  children,
}: {
  href: string;
  className?: string;
  activeClassName: string;
  children: React.ReactNode;
}) {
  const active = usePathname() === href;
  return (
    <AppLink href={href} aria-current={active ? 'page' : undefined} className={cn(className, active && activeClassName)}>
      {children}
    </AppLink>
  );
}
