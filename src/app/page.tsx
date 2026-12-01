import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4 py-12">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Quincaillerie Pro</h1>
        <p className="text-lg text-muted-foreground">La gestion intelligente de votre quincaillerie.</p>
      </div>
      <p>
        Ventes, stock, caisse, achats, crédits et rapports de vos boutiques, en francs congolais et en
        dollars.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link href="/login">Se connecter</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/dashboard">Parcourir les écrans prévus</Link>
        </Button>
      </div>
    </main>
  );
}
