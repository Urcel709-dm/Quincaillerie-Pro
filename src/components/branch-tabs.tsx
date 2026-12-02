import { AppLink } from '@/components/app-link';
import { cn } from '@/lib/utils';

/** Choix de la boutique affichée : un lien par boutique, l'adresse garde le choix (?branch=). */
export function BranchTabs({
  branches,
  current,
  base,
}: {
  branches: readonly { id: string; code: string; name: string }[];
  current: string;
  base: string;
}) {
  if (branches.length < 2) return null;
  return (
    <nav aria-label="Boutique" className="flex flex-wrap gap-2">
      {branches.map((branch) => (
        <AppLink
          key={branch.id}
          href={`${base}?branch=${branch.id}`}
          aria-current={branch.id === current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-semibold',
            branch.id === current ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
          )}
        >
          {branch.code} · {branch.name}
        </AppLink>
      ))}
    </nav>
  );
}
