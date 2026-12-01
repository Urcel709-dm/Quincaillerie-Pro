import { Download } from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { Brand } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4 py-12">
      <ThemeToggle className="self-end" />
      <div className="space-y-2">
        <h1>
          <Brand size={56} className="text-3xl tracking-tight" />
        </h1>
        <p className="text-lg text-muted-foreground">La gestion intelligente de votre quincaillerie.</p>
      </div>
      <p>
        Ventes, stock, caisse, achats, crédits et rapports de vos boutiques, en francs congolais et en
        dollars.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg">
          <AppLink href="/login">Se connecter</AppLink>
        </Button>
        <Button asChild size="lg" variant="outline">
          <AppLink href="/installer">
            <Download aria-hidden className="size-5" />
            Installer l’application
          </AppLink>
        </Button>
        <Button asChild size="lg" variant="ghost">
          <AppLink href="/dashboard">Parcourir les écrans prévus</AppLink>
        </Button>
      </div>
    </main>
  );
}
