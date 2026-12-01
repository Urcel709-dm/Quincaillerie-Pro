'use client';

import { PdfActions } from '@/components/pdf-actions';
import { Card } from '@/components/ui/card';
import type { ExampleId } from '@/lib/pdf/examples';
import { pdfFileName } from '@/lib/pdf/save';

async function buildExample(id: ExampleId) {
  const [{ exampleDocument }, { renderPdf }] = await Promise.all([
    import('@/lib/pdf/examples'),
    import('@/lib/pdf/document'),
  ]);
  return renderPdf(exampleDocument(id, new Date()));
}

async function buildTicket() {
  const [{ ticketPdf }, { SAMPLE_RECEIPT }] = await Promise.all([
    import('@/lib/pdf/ticket'),
    import('@/lib/printer/sample'),
  ]);
  return ticketPdf(SAMPLE_RECEIPT, 58, 'EXEMPLE');
}

function Row({ label, build }: { label: string; build: () => Promise<import('jspdf').jsPDF> }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="font-medium">{label}</span>
      <PdfActions title={label} fileName={pdfFileName('exemple', label)} build={build} />
    </li>
  );
}

/** Exemples fictifs des documents que l'application sait produire. */
export function PdfExamples({
  documents,
  ticket = false,
}: {
  documents: { id: ExampleId; label: string }[];
  ticket?: boolean;
}) {
  return (
    <Card>
      <h2 className="font-bold">Exemples de documents PDF</h2>
      <p className="text-sm text-muted-foreground">
        Données fictives, pour juger la présentation. Les vraies données arriveront avec cet écran.
      </p>
      <ul className="divide-y">
        {documents.map((d) => (
          <Row key={d.id} label={d.label} build={() => buildExample(d.id)} />
        ))}
        {ticket ? <Row label="Reçu de caisse 58 mm" build={buildTicket} /> : null}
      </ul>
    </Card>
  );
}
