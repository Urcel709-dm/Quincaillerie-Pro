import { cn } from '@/lib/utils';

/** Cercle tournant. Toujours accompagné d'un texte, visible ou pour lecteur d'écran. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-5 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent', className)}
    />
  );
}

/** Bloc « en cours » pour une zone de page. */
export function Loading({ label = 'Chargement…', className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn('flex min-h-[40dvh] items-center justify-center gap-3 text-muted-foreground', className)}>
      <Spinner />
      {label}
    </div>
  );
}
