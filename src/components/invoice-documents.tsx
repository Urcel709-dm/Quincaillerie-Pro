'use client';

import { Printer } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { PdfActions } from '@/components/pdf-actions';
import { PrintTicket } from '@/components/print-ticket';
import { Button } from '@/components/ui/button';
import { resolveLogo } from '@/lib/offline/brand';
import { pdfFileName } from '@/lib/pdf/save';
import { logoRaster, type Raster } from '@/lib/printer/logo';
import { printReceipt } from '@/lib/printer/print';
import { columnsFor, parseProfile, readStoredProfile, subscribeProfile } from '@/lib/printer/profile';
import { layoutReceipt, toPlainText, type Receipt } from '@/lib/printer/receipt';
import { detectPlatform } from '@/lib/pwa/platform';
import { useAction } from '@/lib/use-action';
import { useUserAgent } from '@/lib/use-user-agent';

/**
 * Impression du ticket et PDF d'une facture, à partir de sa copie figée.
 * `reprint` ajoute la mention RÉIMPRESSION ; une facture annulée porte ANNULÉE.
 */
export function InvoiceDocuments({
  receipt,
  reprint = false,
  cancelled = false,
}: {
  receipt: Receipt;
  reprint?: boolean;
  cancelled?: boolean;
}) {
  const stored = useSyncExternalStore(subscribeProfile, readStoredProfile, () => undefined);
  const { userAgent, touchPoints } = useUserAgent();
  const [sent, setSent] = useState(false);
  const android = detectPlatform(userAgent, touchPoints) === 'android';
  const ready = stored !== undefined && userAgent !== '';
  const profile = parseProfile(stored ?? null, android);
  const banner = cancelled ? 'ANNULÉE' : reprint ? 'RÉIMPRESSION' : undefined;

  // Le logo est préparé à l'avance : l'impression doit partir directement du clic.
  const [thermalLogo, setThermalLogo] = useState<Raster | null>(null);
  const logoPath = receipt.company.logo_path;
  const paper = profile.width;
  useEffect(() => {
    let active = true;
    void resolveLogo(logoPath)
      .then((url) => (url ? logoRaster(url, paper) : null))
      .then((raster) => {
        if (active) setThermalLogo(raster);
      });
    return () => {
      active = false;
    };
  }, [logoPath, paper]);

  const print = useCallback(() => {
    setSent(false);
    printReceipt(receipt, profile, banner, thermalLogo);
    setSent(true);
  }, [receipt, profile, banner, thermalLogo]);
  const { run, pending, error } = useAction(print);

  const buildTicket = useCallback(
    async () => {
      const logo = await resolveLogo(receipt.company.logo_path);
      return (await import('@/lib/pdf/ticket')).ticketPdf(receipt, profile.width, banner, { logo });
    },
    [receipt, profile.width, banner],
  );
  const buildInvoice = useCallback(async () => {
    const [{ invoiceDocument }, { renderPdf }, logo] = await Promise.all([
      import('@/lib/pdf/outputs'),
      import('@/lib/pdf/document'),
      resolveLogo(receipt.company.logo_path),
    ]);
    return renderPdf(invoiceDocument(receipt, { generatedAt: new Date(), timeZone: 'Africa/Kinshasa', banner, logo }));
  }, [receipt, banner]);

  const columns = columnsFor(profile.width);
  const text = ready && profile.transport === 'system' ? toPlainText(layoutReceipt(receipt, { columns, banner }), columns) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start gap-2">
        <Button size="sm" pending={pending} disabled={!ready} onClick={() => run()}>
          {pending ? null : <Printer aria-hidden className="size-4" />}
          Imprimer le ticket
        </Button>
        <PdfActions title={`Facture ${receipt.number}`} fileName={pdfFileName('facture', receipt.number)} build={buildInvoice} />
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <PdfActions title={`Ticket ${receipt.number}`} fileName={pdfFileName('ticket', receipt.number, `${profile.width}mm`)} build={buildTicket} />
        <span className="self-center text-xs text-muted-foreground">Ticket {profile.width} mm (réglable dans Imprimante)</span>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error.title}</p> : null}
      {sent && profile.transport === 'rawbt' ? (
        <p role="status" className="text-xs text-success">Ticket transmis à RawBT. Vérifiez qu’il sort de l’imprimante.</p>
      ) : null}
      {text ? <PrintTicket text={text} /> : null}
    </div>
  );
}
