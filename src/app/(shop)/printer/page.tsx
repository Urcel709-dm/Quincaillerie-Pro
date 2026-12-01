import type { Metadata } from 'next';
import { PrinterSetup } from '@/components/printer-setup';

export const metadata: Metadata = { title: 'Imprimante' };

export default function PrinterPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Imprimante</h1>
        <p className="text-muted-foreground">Réglages de cet appareil et ticket de test.</p>
      </div>
      <PrinterSetup />
    </div>
  );
}
