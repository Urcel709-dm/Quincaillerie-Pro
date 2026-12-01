import { AppLink } from '@/components/app-link';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <AppLink href="/">
          <Brand size={36} className="text-lg" />
        </AppLink>
        <ThemeToggle />
      </div>
      {children}
    </main>
  );
}
