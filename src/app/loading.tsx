export default function Loading() {
  return (
    <div role="status" className="flex min-h-[40dvh] items-center justify-center gap-3 text-muted-foreground">
      <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-t-primary" />
      Chargement…
    </div>
  );
}
