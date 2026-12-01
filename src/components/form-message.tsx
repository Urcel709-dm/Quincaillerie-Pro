import type { FormState } from '@/validations/auth';

/** Résultat global d'un formulaire : erreur, ou confirmation. */
export function FormMessage({ state }: { state: FormState }) {
  if (state.error) {
    return <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.error}</p>;
  }
  if (state.success) {
    return <p role="status" className="rounded-lg bg-success-muted px-3 py-2 text-sm text-success">{state.success}</p>;
  }
  return null;
}
