// Un « espace local » par entreprise : sur un appareil utilisé par deux
// quincailleries, produits, clients, taux, file et reçus ne se mélangent jamais.
//
// Un onglet garde l'espace qu'il a choisi, même si un autre onglet change de
// compte : une vente ne doit pas changer d'entreprise en cours de route.

/** Base d'avant la séparation. Elle n'est jamais effacée. */
export const LEGACY_DB = 'quincaillerie-pro';

const KEY = 'qp-space';
let chosen: string | null = null;

/** Entreprise de la personne connectée, dite par le serveur. */
export function selectSpace(organizationId: string): void {
  if (chosen === organizationId) return;
  chosen = organizationId;
  try {
    window.localStorage.setItem(KEY, organizationId);
  } catch {
    // Stockage refusé : le choix vaut pour cet onglet.
  }
}

/** Entreprise de cet onglet ; sans serveur (hors ligne), la dernière utilisée sur l'appareil. */
export function currentSpace(): string | null {
  if (chosen) return chosen;
  try {
    chosen = window.localStorage.getItem(KEY);
  } catch {
    // Rien de mémorisé.
  }
  return chosen;
}

export const databaseName = (organizationId: string | null): string =>
  organizationId ? `${LEGACY_DB}:${organizationId}` : LEGACY_DB;

/** Pour les tests. */
export function forgetSpace(): void {
  chosen = null;
}
