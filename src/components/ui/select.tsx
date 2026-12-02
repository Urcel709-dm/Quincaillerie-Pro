import * as React from 'react';
import { cn } from '@/lib/utils';

type SelectProps = React.ComponentProps<'select'> & {
  label: string;
  id: string;
  error?: string;
};

/** Liste déroulante avec son libellé, au même style que les champs de saisie. */
export function Select({ label, id, error, className, children, ...props }: SelectProps) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        name={props.name ?? id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          'h-11 w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
          error && 'border-destructive',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error ? <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

type BranchChoice = { id: string; code: string; name: string };

/** Cases à cocher des boutiques : le champ « branches » est envoyé une fois par case cochée. */
export function BranchPicker({
  id,
  branches,
  selected,
  error,
  disabled,
}: {
  id: string;
  branches: readonly BranchChoice[];
  selected?: readonly string[];
  error?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-1.5" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-sm font-medium">Boutiques affectées</legend>
      <div className="grid gap-1 sm:grid-cols-2">
        {branches.map((branch) => (
          <label key={branch.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-input px-3 text-sm">
            <input
              type="checkbox"
              name="branches"
              value={branch.id}
              defaultChecked={selected?.includes(branch.id)}
              disabled={disabled}
              className="size-4 accent-primary"
            />
            <span>
              <span className="font-semibold">{branch.code}</span> · {branch.name}
            </span>
          </label>
        ))}
      </div>
      {error ? <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p> : null}
    </fieldset>
  );
}
