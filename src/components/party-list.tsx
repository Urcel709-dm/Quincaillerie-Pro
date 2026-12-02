import { AppLink } from '@/components/app-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type Party = { id: string; name: string; phone: string | null; email: string | null; contact_name?: string | null };

/** Recherche et liste d'un répertoire (clients ou fournisseurs) ; chaque ligne ouvre la fiche. */
export function PartyList({
  base,
  parties,
  q,
  archived,
  empty,
}: {
  base: '/customers' | '/suppliers';
  parties: Party[];
  q: string;
  archived: boolean;
  empty: string;
}) {
  return (
    <div className="space-y-4">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <div className="min-w-48 flex-1 space-y-1.5">
          <label htmlFor="q" className="block text-sm font-medium">Rechercher</label>
          <input
            id="q"
            name="q"
            defaultValue={q}
            placeholder="Nom, téléphone, e-mail"
            className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="archived" value="1" defaultChecked={archived} className="size-4 accent-primary" />
          Archivés
        </label>
        <Button type="submit">Filtrer</Button>
      </form>
      {parties.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {parties.map((party) => (
            <li key={party.id}>
              <AppLink href={`${base}/${party.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted">
                <span>
                  <span className="block font-semibold">{party.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[party.contact_name, party.phone, party.email].filter(Boolean).join(' · ') || 'Aucune coordonnée'}
                  </span>
                </span>
                {archived ? <Badge>Archivé</Badge> : null}
              </AppLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
