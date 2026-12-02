'use client';

import { useCallback } from 'react';
import { PdfActions } from '@/components/pdf-actions';
import { resolveLogo } from '@/lib/offline/brand';
import type { PdfCompany } from '@/lib/pdf/document';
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
  company,
  logoPath,
  branchName,
}: {
  rows: PdfExpense[];
  period: { from: string; to: string; label: string };
  company: PdfCompany;
  /** Chemin du logo ; l'image est chargée au moment de créer le PDF. */
  logoPath: string | null;
  branchName: string;
}) {
  const build = useCallback(async () => {
    const [{ expensesDocument }, { renderPdf }, logo] = await Promise.all([
      import('@/lib/pdf/outputs'),
      import('@/lib/pdf/document'),
      resolveLogo(logoPath),
    ]);
    return renderPdf(
      expensesDocument(rows, period, {
        company: { ...company, logo },
        branch: branchName,
        generatedAt: new Date(),
        timeZone: 'Africa/Kinshasa',
      }),
    );
  }, [rows, period, company, logoPath, branchName]);
  return <PdfActions title="Dépenses" fileName={pdfFileName('depenses', branchName, period.from, period.to)} build={build} />;
}
