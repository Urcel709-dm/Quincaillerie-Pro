// Messages lisibles pour les erreurs du service d'authentification.
// On ne révèle jamais si une adresse existe ou non.

type AuthFailure = { code?: string; status?: number; message?: string };

const BUSY = 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';

export function signInMessage({ code, status }: AuthFailure): string {
  if (code === 'email_not_confirmed') {
    return 'Adresse e-mail pas encore confirmée : ouvrez le message reçu à l’inscription.';
  }
  if (code === 'over_request_rate_limit' || status === 429) return BUSY;
  if (code === 'invalid_credentials') return 'Adresse e-mail ou mot de passe incorrect.';
  return 'Connexion impossible pour le moment. Réessayez.';
}

export function signUpMessage({ code, status }: AuthFailure): string {
  if (code === 'user_already_exists' || code === 'email_exists') {
    return 'Cette adresse est déjà utilisée. Connectez-vous, ou demandez un nouveau mot de passe.';
  }
  if (code === 'weak_password') return 'Mot de passe trop faible : ajoutez des chiffres ou des lettres.';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429) {
    return 'Trop de demandes pour le moment. Patientez quelques minutes avant de réessayer.';
  }
  if (code === 'signup_disabled') return 'Les inscriptions sont fermées pour le moment.';
  return 'Inscription impossible pour le moment. Réessayez.';
}

export function resetMessage({ code, status }: AuthFailure): string | null {
  // Une adresse inconnue donne le même message de succès qu'une adresse connue.
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || status === 429) return BUSY;
  return null;
}
