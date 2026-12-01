import { Banknote, Boxes, LayoutDashboard, Menu, Package, Receipt, ShoppingCart } from 'lucide-react';
import { NavLink } from '@/components/nav-link';
import { ScreenList } from '@/components/screen-list';
import { mobileShortcuts, visibleScreens, type ScreenHref } from '@/lib/navigation';
import type { Permission } from '@/lib/permissions';

const SHORTCUT_ICONS: Partial<Record<ScreenHref, typeof Menu>> = {
  '/pos': ShoppingCart,
  '/sales': Receipt,
  '/inventory': Boxes,
  '/cash-register': Banknote,
  '/dashboard': LayoutDashboard,
  '/products': Package,
};

const shortcutClass =
  'flex flex-col items-center gap-1 px-1 py-2 text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
const shortcutActive = 'font-semibold text-foreground shadow-[inset_0_3px_0_var(--primary)]';

/** Menu latéral sur grand écran, barre de raccourcis sur téléphone. */
export function AppShell({
  granted,
  notice,
  children,
}: {
  granted: ReadonlySet<Permission>;
  notice?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <nav
        aria-label="Navigation principale"
        className="sticky top-0 hidden h-dvh overflow-y-auto bg-sidebar p-3 text-sidebar-foreground md:block"
      >
        <p className="px-3 py-2 text-base font-bold">Quincaillerie Pro</p>
        <ScreenList screens={visibleScreens(granted)} />
      </nav>

      <div className="min-w-0 pb-20 md:pb-0">
        <header className="bg-sidebar px-4 py-3 font-bold text-sidebar-foreground md:hidden">
          Quincaillerie Pro
        </header>
        {notice ? <div className="bg-warning-muted px-4 py-2 text-sm text-warning">{notice}</div> : null}
        <main className="mx-auto max-w-5xl p-4 md:p-8">{children}</main>
      </div>

      <nav
        aria-label="Raccourcis"
        className="fixed inset-x-0 bottom-0 grid auto-cols-fr grid-flow-col border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {mobileShortcuts(granted).map((screen) => {
          const Icon = SHORTCUT_ICONS[screen.href as ScreenHref] ?? Menu;
          return (
            <NavLink key={screen.href} href={screen.href} className={shortcutClass} activeClassName={shortcutActive}>
              <Icon aria-hidden className="size-5" />
              {screen.href === '/pos' ? 'Vendre' : screen.label}
            </NavLink>
          );
        })}
        <NavLink href="/menu" className={shortcutClass} activeClassName={shortcutActive}>
          <Menu aria-hidden className="size-5" />
          Plus
        </NavLink>
      </nav>
    </div>
  );
}
