/**
 * Script exécuté pendant la lecture de la page, avant le premier affichage
 * (guide Next.js « preventing flash before hydration »). N'y placer que du code
 * constant, jamais une donnée saisie.
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
