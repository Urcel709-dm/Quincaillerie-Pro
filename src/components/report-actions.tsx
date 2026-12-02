'use client';

import { Download } from 'lucide-react';
import { useCallback, useState } from 'react';
import { PdfActions } from '@/components/pdf-actions';
import { Button } from '@/components/ui/button';
import type { PdfSpec } from '@/lib/pdf/document';
import { pdfFileName } from '@/lib/pdf/save';
import { specToCsv } from '@/lib/reports';

/** PDF, partage et CSV d'un état déjà préparé par le serveur. */
export function ReportActions({ spec, fileLabel }: { spec: PdfSpec; fileLabel: string }) {
  const [saved, setSaved] = useState(false);
  const build = useCallback(async () => {
    const { renderPdf } = await import('@/lib/pdf/document');
    return renderPdf(spec);
  }, [spec]);

  const csv = () => {
    const url = URL.createObjectURL(new Blob([specToCsv(spec)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = pdfFileName(fileLabel).replace(/\.pdf$/, '.csv');
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setSaved(true);
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-start gap-2">
        <PdfActions title={spec.title} fileName={pdfFileName(fileLabel)} build={build} />
        <Button size="sm" variant="outline" onClick={csv} aria-label={`Exporter en CSV : ${spec.title}`}>
          <Download aria-hidden className="size-4" />
          Exporter en CSV
        </Button>
      </div>
      {saved ? <p role="status" className="text-xs text-success">CSV enregistré. Il s’ouvre dans Excel.</p> : null}
    </div>
  );
}
