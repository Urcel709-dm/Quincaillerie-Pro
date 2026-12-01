import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { findScreen, type ScreenHref } from '@/lib/navigation';

/** Écran réservé : annonce ce qui sera construit, sans aucune donnée fictive. */
export function ComingSoon({ href }: { href: ScreenHref }) {
  const screen = findScreen(href);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{screen.label}</h1>
        <Badge>Phase {screen.phase}</Badge>
      </div>
      <Card className="space-y-2">
        <p>{screen.summary}</p>
        <p className="text-sm text-muted-foreground">Cet écran n’est pas encore construit.</p>
      </Card>
    </div>
  );
}
