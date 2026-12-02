'use client';

import { useActionState } from 'react';
import { AppLink } from '@/components/app-link';
import { FormMessage } from '@/components/form-message';
import { Field } from '@/components/ui/field';
import { SubmitButton } from '@/components/ui/submit-button';
import { requestPasswordReset, signIn, signUp, updatePassword } from '@/services/auth';
import type { FormState } from '@/validations/auth';

const initial: FormState = {};

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signIn, initial);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" inputMode="email" required defaultValue={state.values?.email} error={state.fields?.email} />
      <Field id="password" label="Mot de passe" type="password" autoComplete="current-password" required error={state.fields?.password} />
      <SubmitButton className="w-full" pendingLabel="Connexion…">Se connecter</SubmitButton>
      <p className="text-center text-sm">
        <AppLink href="/forgot-password" className="font-semibold underline">Mot de passe oublié ?</AppLink>
      </p>
    </form>
  );
}

/**
 * `next` : adresse où revenir après l'inscription. Une personne invitée rejoint
 * une entreprise qui existe déjà : on ne lui demande pas le nom d'une quincaillerie.
 */
export function RegisterForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signUp, initial);
  const invited = next?.startsWith('/invitation/') === true;
  if (state.success) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field id="fullName" label="Votre nom complet" autoComplete="name" required defaultValue={state.values?.fullName} error={state.fields?.fullName} />
      {invited ? (
        <input type="hidden" name="companyName" value="Employé invité" />
      ) : (
        <Field id="companyName" label="Nom de la quincaillerie" autoComplete="organization" required defaultValue={state.values?.companyName} error={state.fields?.companyName} />
      )}
      <Field id="phone" label="Téléphone (facultatif)" type="tel" autoComplete="tel" inputMode="tel" defaultValue={state.values?.phone} error={state.fields?.phone} />
      <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" inputMode="email" required defaultValue={state.values?.email} error={state.fields?.email} />
      <Field id="password" label="Mot de passe" type="password" autoComplete="new-password" required hint="Au moins 8 caractères." error={state.fields?.password} />
      <Field id="confirm" label="Confirmer le mot de passe" type="password" autoComplete="new-password" required error={state.fields?.confirm} />
      <SubmitButton className="w-full" pendingLabel="Envoi de la demande…">Envoyer la demande</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(requestPasswordReset, initial);
  if (state.success) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" inputMode="email" required defaultValue={state.values?.email} error={state.fields?.email} />
      <SubmitButton className="w-full" pendingLabel="Envoi…">Recevoir un lien</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, action] = useActionState(updatePassword, initial);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <Field id="password" label="Nouveau mot de passe" type="password" autoComplete="new-password" required hint="Au moins 8 caractères." error={state.fields?.password} />
      <Field id="confirm" label="Confirmer le mot de passe" type="password" autoComplete="new-password" required error={state.fields?.confirm} />
      <SubmitButton className="w-full" pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
    </form>
  );
}
