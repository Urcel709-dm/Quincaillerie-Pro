import type { Metadata } from 'next';
import { AppLink } from '@/components/app-link';
import { Brand } from '@/components/brand';
import { InstallApp } from '@/components/install-app';
import { ThemeToggle } from '@/components/theme-toggle';

export const metadata: Metadata = { title: 'Installer l’application' };

export default function InstallPage() {
  return (
    <main className="mx-auto max-w-lg space-y-5 px-4 py-8">
      <div className="flex items-center justify-between gap-3">
        <AppLink href="/">
          <Brand size={40} className="text-lg" />
        </AppLink>
        <ThemeToggle />
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Installer l’application</h1>
        <p className="text-muted-foreground">
          Sur Android, iPhone et ordinateur, avec son logo et en plein écran.
        </p>
      </div>
      <InstallApp />
    </main>
  );
}
