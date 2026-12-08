// Après « Se déconnecter », la consultation locale reste fermée jusqu'à la
// prochaine connexion. Rien n'est effacé : la file d'attente doit pouvoir partir.
// Ce n'est pas un chiffrement : le code PIN (facultatif) bloque en plus les écrans hors ligne.

const KEY = 'qp-locked';

/** Mémoire « code PIN déjà saisi » de l'onglet. */
export const unlockedKey = (userId: string) => `qp-pin:${userId}`;

export function setLocalLock(locked: boolean): void {
  try {
    if (locked) {
      window.localStorage.setItem(KEY, '1');
      // Le code PIN sera redemandé.
      for (const name of Object.keys(window.sessionStorage)) if (name.startsWith('qp-pin:')) window.sessionStorage.removeItem(name);
    }
    else window.localStorage.removeItem(KEY);
  } catch {
    // Stockage refusé : rien à retenir.
  }
}

export function localLocked(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
