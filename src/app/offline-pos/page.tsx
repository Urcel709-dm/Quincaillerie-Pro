import type { Metadata } from 'next';
import { OfflinePos } from '@/components/offline-pos';
import { PinGate } from '@/components/pin-gate';
import { SyncProvider } from '@/components/sync-provider';

export const metadata: Metadata = { title: 'Caisse hors ligne' };

// Aucune donnée du serveur ici : la page est la même pour tout le monde et peut
// être gardée par le navigateur. Le profil, le catalogue et la file viennent de
// la base locale de l'appareil.
export default function Page() {
  return (
    <SyncProvider canSell={false}>
      <PinGate>
        <OfflinePos />
      </PinGate>
    </SyncProvider>
  );
}
