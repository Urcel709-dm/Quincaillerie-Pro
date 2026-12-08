import type { Metadata } from 'next';
import { LocalDataScreen } from '@/components/local-data';
import { PinGate } from '@/components/pin-gate';
import { SyncProvider } from '@/components/sync-provider';

export const metadata: Metadata = { title: 'Données de l’appareil' };

// Aucune donnée du serveur ici (même principe que /offline-pos) : la page est la
// même pour tout le monde et peut être gardée par le navigateur.
export default function Page() {
  return (
    <SyncProvider canSell={false}>
      <PinGate>
        <LocalDataScreen />
      </PinGate>
    </SyncProvider>
  );
}
