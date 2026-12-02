'use client';

import { useCallback } from 'react';
import { PdfActions } from '@/components/pdf-actions';
import { pdfFileName } from '@/lib/pdf/save';

export type PdfExpense = {
  spent_on: string;
  category: string;
  description: string;
  method: string;
  currency: 'CDF' | 'USD';
  amount: number | string;
  cancelled_at: string | null;
};

/** État des dépenses de la période affichée, en PDF. */
export function ExpensesPdf({
  rows,
  period,
  companyName,
  branchName,
}: {
  rows: PdfExpense[];
  period: { from: string; to: string; label: string };
  companyName: string;
  branchName: string;
}) {
  const build = useCallback(async () => {
    const [{ expensesDocument }, { renderPdf }] = await Promise.all([import('@/lib/pdf/outputs'), import('@/lib/pdf/document')]);
    return renderPdf(
      expensesDocument(rows, period, {
        company: { name: companyName },
        branch: branchName,
        generatedAt: new Date(),
        timeZone: 'Africa/Kinshasa',
      }),
    );
  }, [rows, period, companyName, branchName]);
  return <PdfActions title="Dépenses" fileName={pdfFileName('depenses', branchName, period.from, period.to)} build={build} />;
}
