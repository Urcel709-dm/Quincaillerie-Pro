import { AppLink } from '@/components/app-link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-4">
      <h1 className="text-2xl font-bold">Page introuvable</h1>
      <p className="text-muted-foreground">Cette adresse ne correspond à aucun écran.</p>
      <Button asChild>
        <AppLink href="/">Retour à l’accueil</AppLink>
      </Button>
    </main>
  );
}
