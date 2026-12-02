'use client';

import { useState, useTransition } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { ROLE_LABELS } from '@/lib/permissions';
import { setRolePermission } from '@/services/roles';

const EDITABLE = ['manager', 'cashier', 'seller'] as const;
type EditableRole = (typeof EDITABLE)[number];

export type PermissionView = { code: string; module: string; label: string };

// Modules du catalogue de droits (migration 0001) ; un module inconnu garde son nom.
const MODULES: Record<string, string> = {
  pilotage: 'Pilotage',
  catalogue: 'Catalogue',
  stock: 'Stock',
  ventes: 'Ventes',
  tiers: 'Clients et fournisseurs',
  achats: 'Achats',
  finances: 'Finances',
};

const moduleLabel = (module: string) => MODULES[module] ?? module.charAt(0).toUpperCase() + module.slice(1);

/**
 * Droits de chaque rôle, modifiables par le propriétaire. Une case change le
 * droit aussitôt ; si la base refuse, la case revient à son état d'origine.
 */
export function PermissionMatrix({
  permissions,
  granted,
}: {
  permissions: readonly PermissionView[];
  granted: Record<string, string[]>;
}) {
  const [state, setState] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const role of EDITABLE) for (const code of granted[role] ?? []) initial[`${role}:${code}`] = true;
    return initial;
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(role: EditableRole, code: string, allowed: boolean) {
    const key = `${role}:${code}`;
    setError(null);
    setBusy(key);
    setState((current) => ({ ...current, [key]: allowed }));
    startTransition(async () => {
      const result = await setRolePermission(role, code, allowed).catch(() => ({ error: 'Connexion perdue. Réessayez.' }));
      if (result.error) {
        setState((current) => ({ ...current, [key]: !allowed }));
        setError(result.error);
      }
      setBusy(null);
    });
  }

  const groups = [...new Set(permissions.map((permission) => permission.module))];

  return (
    <div className="space-y-3">
      {error ? <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[32rem] text-sm">
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="p-3 font-semibold">Droit</th>
              <th scope="col" className="p-3 text-center font-semibold">{ROLE_LABELS.owner}</th>
              {EDITABLE.map((role) => (
                <th key={role} scope="col" className="p-3 text-center font-semibold">{ROLE_LABELS[role]}</th>
              ))}
            </tr>
          </thead>
          {groups.map((module) => (
            <tbody key={module}>
              <tr className="bg-muted/50">
                <th colSpan={2 + EDITABLE.length} scope="colgroup" className="p-2 px-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {moduleLabel(module)}
                </th>
              </tr>
              {permissions
                .filter((permission) => permission.module === module)
                .map((permission) => (
                  <tr key={permission.code} className="border-b last:border-0">
                    <th scope="row" className="p-3 text-left font-normal">{permission.label}</th>
                    <td className="p-3 text-center text-muted-foreground" aria-label="Toujours accordé">✓</td>
                    {EDITABLE.map((role) => {
                      const key = `${role}:${permission.code}`;
                      return (
                        <td key={role} className="p-3 text-center">
                          {busy === key ? (
                            <Spinner className="mx-auto size-4" />
                          ) : (
                            <input
                              type="checkbox"
                              checked={state[key] === true}
                              disabled={busy !== null}
                              onChange={(event) => toggle(role, permission.code, event.target.checked)}
                              aria-label={`${permission.label} — ${ROLE_LABELS[role]}`}
                              className="size-5 accent-primary"
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
