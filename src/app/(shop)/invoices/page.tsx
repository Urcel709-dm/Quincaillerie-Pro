import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PdfExamples } from '@/components/pdf-examples';

export const metadata: Metadata = { title: 'Factures' };

export default function Page() {
  return (
    <div className="space-y-4">
      <ComingSoon href="/invoices" />
      <PdfExamples documents={[{ id: 'invoice', label: 'Facture A4' }]} ticket />
    </div>
  );
}
