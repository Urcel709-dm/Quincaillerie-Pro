import { AppShell } from '@/components/app-shell';
import { PERMISSIONS } from '@/lib/permissions';

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  // Aperçu : tant que l'authentification n'existe pas, tous les écrans sont
  // listés. Aucune donnée n'est lue. En phase 3, les droits viendront de la base.
  return (
    <AppShell
      granted={new Set(PERMISSIONS)}
      notice="Aperçu de la structure : la connexion et les données arrivent à partir de la phase 2."
    >
      {children}
    </AppShell>
  );
}
