// Libellés et mise en forme du stock. Les quantités ont jusqu'à trois décimales
// (mètres, kilos) ; la base reste la seule à calculer les soldes.

export const MOVEMENT_LABELS: Record<string, string> = {
  initial: 'Stock de départ',
  entry: 'Entrée',
  exit: 'Sortie',
  adjustment: 'Correction',
  loss: 'Perte',
  damaged: 'Casse',
  count: 'Inventaire',
  sale: 'Vente',
  sale_return: 'Retour client',
  purchase_receipt: 'Réception d’achat',
  transfer_out: 'Transfert sortant',
  transfer_in: 'Transfert entrant',
};

export const TRANSFER_LABELS: Record<string, string> = {
  draft: 'Brouillon',
  prepared: 'Préparé',
  shipped: 'Expédié',
  received: 'Reçu',
  cancelled: 'Annulé',
};

/** La boutique demandée si la personne y a accès, sinon la première. */
export function pickBranch<T extends { id: string }>(branches: readonly T[], requested?: string): T | undefined {
  return branches.find((branch) => branch.id === requested) ?? branches[0];
}

/** « 12,5 » ; les zéros inutiles disparaissent. */
export function formatQty(value: number | string): string {
  return Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 3 });
}

/** Valeur à remettre dans un champ de saisie : « 12.5 ». */
export function qtyInput(value: number | string): string {
  return String(Number(value));
}
