// Apparence : automatique (réglage de l'appareil), claire ou sombre. Le choix
// est gardé sur l'appareil. En automatique, aucune marque n'est posée sur la
// page : la feuille de style suit seule le réglage du système.

export const THEME_KEY = 'qp-theme';

export type ThemeChoice = 'auto' | 'light' | 'dark';

const CHANGE_EVENT = 'qp-theme-change';

export function parseTheme(value: unknown): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'auto';
}

// Choix de la page en cours, quand le stockage est refusé (navigation privée).
let fallback: ThemeChoice = 'auto';

export function readTheme(): ThemeChoice {
  try {
    return parseTheme(window.localStorage.getItem(THEME_KEY));
  } catch {
    return fallback;
  }
}

function apply(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'auto') delete root.dataset.theme;
  else root.dataset.theme = choice;
}

export function chooseTheme(choice: ThemeChoice) {
  fallback = choice;
  try {
    if (choice === 'auto') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Le choix vaut au moins jusqu'à la fermeture de la page.
  }
  apply(choice);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Suit les changements faits ici ou dans un autre onglet. */
export function subscribeTheme(onChange: () => void) {
  const fromOtherTab = () => {
    apply(readTheme());
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', fromOtherTab);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', fromOtherTab);
  };
}
