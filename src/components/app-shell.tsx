import { Banknote, Boxes, LayoutDashboard, Menu, Package, Receipt, ShoppingCart } from 'lucide-react';
import { AppLink } from '@/components/app-link';
import { Brand } from '@/components/brand';
import { InstallButton } from '@/components/install-button';
import { NavLink } from '@/components/nav-link';
import { ScreenList } from '@/components/screen-list';
import { SignOutButton } from '@/components/sign-out-button';
import { ThemeToggle } from '@/components/theme-toggle';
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

export type ShellUser = { name: string; role: string; organization: string };

/** Menu latéral sur grand écran, barre de raccourcis sur téléphone. */
export function AppShell({
  granted,
  user,
  platformAdmin = false,
  notice,
  banner,
  children,
}: {
  granted: ReadonlySet<Permission>;
  user: ShellUser;
  platformAdmin?: boolean;
  notice?: React.ReactNode;
  /** Bandeau permanent (synchronisation). */
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <div className="sticky top-0 hidden h-dvh flex-col bg-sidebar text-sidebar-foreground md:flex">
        <Brand className="px-5 pt-4 pb-2 text-base" />
        <nav aria-label="Navigation principale" className="min-h-0 flex-1 overflow-y-auto p-3">
          <ScreenList screens={visibleScreens(granted)} />
          {platformAdmin ? (
            <AppLink href="/platform-admin" className="mt-4 block rounded-lg px-3 py-2 text-sm font-semibold underline">
              Administration plateforme
            </AppLink>
          ) : null}
        </nav>
        <div className="space-y-2 border-t border-current/20 p-3">
          <div className="px-3 text-sm">
            <p className="truncate font-semibold">{user.name || 'Compte'}</p>
            <p className="truncate text-xs opacity-80">
              {user.role} · {user.organization}
            </p>
          </div>
          <SignOutButton className="w-full justify-start hover:bg-black/10" />
          <InstallButton variant="ghost" size="sm" className="w-full justify-start hover:bg-black/10" />
          <ThemeToggle className="ml-3" />
        </div>
      </div>

      <div className="min-w-0 pb-20 md:pb-0">
        <header className="flex items-center justify-between gap-2 bg-sidebar px-4 py-2 text-sidebar-foreground md:hidden">
          <Brand size={28} />
          <div className="flex items-center gap-1">
            <InstallButton variant="ghost" size="sm" className="hover:bg-black/10" />
            <ThemeToggle />
          </div>
        </header>
        {banner}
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
