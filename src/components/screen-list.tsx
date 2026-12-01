import { NavLink } from '@/components/nav-link';
import { NAV_GROUPS, type Screen } from '@/lib/navigation';
import { cn } from '@/lib/utils';

/** Écrans autorisés, regroupés : menu latéral et page « Plus » du téléphone. */
export function ScreenList({ screens, className }: { screens: Screen[]; className?: string }) {
  return (
    <div className={cn('space-y-4', className)}>
      {NAV_GROUPS.map((group) => {
        const items = screens.filter((screen) => screen.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group}>
            <p className="px-3 pb-1 text-xs font-semibold opacity-70">{group}</p>
            <ul>
              {items.map((screen) => (
                <li key={screen.href}>
                  <NavLink
                    href={screen.href}
                    className="block rounded-lg px-3 py-2 text-sm outline-none hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-ring"
                    activeClassName="bg-primary font-semibold text-primary-foreground hover:bg-primary"
                  >
                    {screen.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
