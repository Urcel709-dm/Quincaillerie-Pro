import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';
import { PdfExamples } from '@/components/pdf-examples';
import { REPORT_EXAMPLES } from '@/lib/pdf/examples';

export const metadata: Metadata = { title: 'Rapports' };

export default function Page() {
  return (
    <div className="space-y-4">
      <ComingSoon href="/reports" />
      <PdfExamples documents={REPORT_EXAMPLES} />
    </div>
  );
}
