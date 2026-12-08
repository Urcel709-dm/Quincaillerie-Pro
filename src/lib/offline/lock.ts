// Après « Se déconnecter », la consultation locale reste fermée jusqu'à la
// prochaine connexion. Rien n'est effacé : la file d'attente doit pouvoir partir.
// Ce n'est pas un chiffrement : le code PIN viendra à l'étape 5.

const KEY = 'qp-locked';

export function setLocalLock(locked: boolean): void {
  try {
    if (locked) window.localStorage.setItem(KEY, '1');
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
