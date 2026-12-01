'use client';

import { INSTALL_PROMPT_EVENT, INSTALL_PROMPT_KEY } from '@/lib/boot-script';
import type { InstallState } from './banner';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

type PromptHolder = Window & { [INSTALL_PROMPT_KEY]?: InstallPromptEvent };

const INSTALLED_KEY = 'qp-installed';
const LATER_KEY = 'qp-install-later';
const CHANGE = 'qp-install-change';

let justInstalled = false;
let requested = false;
// Repli quand le navigateur refuse le stockage.
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null) {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // La valeur vaut jusqu'à la fermeture de la page.
  }
}

const changed = () => window.dispatchEvent(new Event(CHANGE));
const holder = () => window as PromptHolder;

export function readInstallState(): InstallState {
  // Ouverte comme une application : rien à proposer.
  if (window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true) {
    return 'installed';
  }
  if (justInstalled) return 'just-installed';
  // Le navigateur ne propose l'installation que si l'application est absente :
  // sa proposition l'emporte sur le souvenir d'une ancienne installation.
  if (holder()[INSTALL_PROMPT_KEY]) return 'ready';
  return read(INSTALLED_KEY) ? 'installed' : 'manual';
}

export function readDismissedAt(): number | null {
  const value = Number(read(LATER_KEY));
  return value > 0 ? value : null;
}

export const readRequested = () => requested;

export function subscribeInstall(onChange: () => void) {
  const available = () => {
    write(INSTALLED_KEY, null);
    onChange();
  };
  const done = () => {
    justInstalled = true;
    write(INSTALLED_KEY, '1');
    delete holder()[INSTALL_PROMPT_KEY];
    onChange();
  };
  window.addEventListener(INSTALL_PROMPT_EVENT, available);
  window.addEventListener(CHANGE, onChange);
  window.addEventListener('appinstalled', done);
  return () => {
    window.removeEventListener(INSTALL_PROMPT_EVENT, available);
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener('appinstalled', done);
  };
}

/** Ouvre la fenêtre d'installation du navigateur (utilisable une seule fois). */
export async function promptInstall() {
  const event = holder()[INSTALL_PROMPT_KEY];
  if (!event) return;
  delete holder()[INSTALL_PROMPT_KEY];
  try {
    await event.prompt();
    if ((await event.userChoice).outcome === 'accepted') {
      justInstalled = true;
      write(INSTALLED_KEY, '1');
    } else {
      postponeInstall();
    }
  } finally {
    changed();
  }
}

/** « Plus tard » : la proposition reviendra le lendemain. */
export function postponeInstall() {
  requested = false;
  write(LATER_KEY, String(Date.now()));
  changed();
}

export function closeInstallDone() {
  justInstalled = false;
  requested = false;
  changed();
}

/** Bouton « Installer l'application » : tout de suite si possible. */
export function requestInstall() {
  requested = true;
  if (holder()[INSTALL_PROMPT_KEY]) return promptInstall();
  changed();
  return Promise.resolve();
}
