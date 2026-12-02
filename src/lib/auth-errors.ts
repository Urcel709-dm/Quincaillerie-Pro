// Messages lisibles pour les erreurs du service d'authentification.
// On ne révèle jamais si une adresse existe ou non.

type AuthFailure = { code?: string; status?: number; message?: string; name?: string };

const BUSY = 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';

/**
 * Le site lui-même est mal relié au projet Supabase (clé refusée, adresse
 * introuvable) : ce n'est pas la faute de la personne, on le dit clairement.
 * Aucune valeur de configuration n'est affichée.
 */
function configProblem({ code, status, message, name }: AuthFailure): string | null {
  if (status === 401 || status === 403 || code === 'invalid_api_key' || /api key/i.test(message ?? '')) {
    return 'Le site n’est pas bien relié au service de connexion (clé du projet refusée). Signalez-le à l’administrateur du site.';
  }
  if (name === 'AuthRetryableFetchError' || status === 0) {
    return 'Le service de connexion est injoignable (adresse du projet incorrecte ou service arrêté). Signalez-le à l’administrateur du site.';
  }
  return null;
}

export function signInMessage(failure: AuthFailure): string {
  const { code, status } = failure;
  const config = configProblem(failure);
  if (config) return config;
  if (code === 'email_not_confirmed') {
    return 'Adresse e-mail pas encore confirmée : ouvrez le message reçu à l’inscription.';
  }
  if (code === 'over_request_rate_limit' || status === 429) return BUSY;
  if (code === 'invalid_credentials') return 'Adresse e-mail ou mot de passe incorrect.';
  return 'Connexion impossible pour le moment. Réessayez.';
}

export function signUpMessage(failure: AuthFailure): string {
  const { code, status } = failure;
  const config = configProblem(failure);
  if (config) return config;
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
