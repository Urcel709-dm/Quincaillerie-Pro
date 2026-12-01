// Codes d'erreur métier levés par la base (migration 0006). Un test vérifie que
// chacun a un libellé ici.

export const BUSINESS_ERRORS = {
  QP001: 'Stock insuffisant',
  QP002: 'Prix différent du catalogue',
  QP003: 'Caisse non ouverte',
  QP004: 'Opération déjà envoyée avec un autre contenu',
  QP005: 'Date hors limites',
  QP006: 'Taux de change absent ou périmé',
  QP007: 'Produit indisponible',
  QP008: 'Client obligatoire pour le crédit',
  QP009: 'Montant ou quantité incohérent',
  QP010: 'Action impossible dans cet état',
} as const;

export type BusinessErrorCode = keyof typeof BUSINESS_ERRORS;

export type ErrorDescription = { title: string; detail?: string };

const isBusinessCode = (code: string): code is BusinessErrorCode =>
  Object.hasOwn(BUSINESS_ERRORS, code);

/**
 * Message à montrer à l'utilisateur. Seuls les messages métier, rédigés pour
 * lui, sont affichés ; le détail technique des autres erreurs ne l'est pas.
 */
export function describeError(error: { code?: string; message?: string }): ErrorDescription {
  const code = error.code ?? '';
  if (isBusinessCode(code)) return { title: BUSINESS_ERRORS[code], detail: error.message };
  if (code === '42501') return { title: 'Vous n’avez pas ce droit' };
  return { title: 'Une erreur est survenue', detail: 'Réessayez. Si elle persiste, contactez un responsable.' };
}
