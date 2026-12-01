'use client';

import type { jsPDF } from 'jspdf';
import { FileDown, Share2 } from 'lucide-react';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { canSharePdf, savePdf, sharePdf } from '@/lib/pdf/save';
import { useAction } from '@/lib/use-action';

const never = () => () => {};

/**
 * Boutons « Enregistrer en PDF » et « Partager » d'un état de sortie. Les écrans
 * fournissent seulement la fabrication du document ; la bibliothèque PDF n'est
 * chargée qu'au premier clic.
 */
export function PdfActions({
  title,
  fileName,
  build,
}: {
  /** Nom du document, lu par les lecteurs d'écran. */
  title: string;
  fileName: string;
  build: () => Promise<jsPDF>;
}) {
  const shareable = useSyncExternalStore(never, canSharePdf, () => false);
  const [saved, setSaved] = useState(false);
  const save = useCallback(async () => {
    setSaved(false);
    savePdf(await build(), fileName);
    setSaved(true);
  }, [build, fileName]);
  const share = useCallback(async () => sharePdf(await build(), fileName), [build, fileName]);
  const saving = useAction(save);
  const sharing = useAction(share);
  const error = saving.error ?? sharing.error;

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" pending={saving.pending} aria-label={`Enregistrer en PDF : ${title}`} onClick={() => saving.run()}>
          {saving.pending ? null : <FileDown aria-hidden className="size-4" />}
          {saving.pending ? 'Préparation du PDF…' : 'Enregistrer en PDF'}
        </Button>
        {shareable ? (
          <Button size="sm" variant="outline" pending={sharing.pending} aria-label={`Partager : ${title}`} onClick={() => sharing.run()}>
            {sharing.pending ? null : <Share2 aria-hidden className="size-4" />}
            Partager
          </Button>
        ) : null}
      </div>
      {saved ? <p role="status" className="text-xs text-success">PDF enregistré : {fileName}</p> : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error.title}. {error.detail}</p> : null}
    </div>
  );
}
