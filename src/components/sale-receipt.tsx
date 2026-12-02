'use client';

import { useEffect, useState } from 'react';
import { InvoiceDocuments } from '@/components/invoice-documents';
import { Card } from '@/components/ui/card';
import { loadInvoice } from '@/services/invoice-actions';
import type { InvoiceDocument } from '@/services/invoices';

/** Après une vente : charge la facture figée puis propose le ticket et les PDF. */
export function SaleReceipt({ saleId }: { saleId: string }) {
  const [state, setState] = useState<{ invoice: InvoiceDocument | null } | 'error' | null>(null);
  useEffect(() => {
    let alive = true;
    loadInvoice(saleId).then(
      (invoice) => { if (alive) setState({ invoice }); },
      () => { if (alive) setState('error'); },
    );
    return () => { alive = false; };
  }, [saleId]);

  if (state === null) return <p className="text-sm text-muted-foreground">Préparation du ticket…</p>;
  if (state === 'error' || !state.invoice) {
    return <p className="text-sm text-muted-foreground">Ticket indisponible pour l’instant ; retrouvez-le dans Factures.</p>;
  }
  return (
    <Card className="space-y-2">
      <h3 className="font-bold">Ticket et facture</h3>
      <InvoiceDocuments receipt={state.invoice.receipt} />
    </Card>
  );
}
