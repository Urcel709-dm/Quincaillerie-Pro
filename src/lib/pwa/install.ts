'use client';

import { INSTALL_PROMPT_EVENT, INSTALL_PROMPT_KEY } from '@/lib/boot-script';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

type PromptHolder = Window & { [INSTALL_PROMPT_KEY]?: InstallPromptEvent };

export type InstallState = 'installed' | 'ready' | 'manual';

const CHANGE = 'qp-install-change';
let installed = false;

export function readInstallState(): InstallState {
  if (installed || window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true) {
    return 'installed';
  }
  return (window as PromptHolder)[INSTALL_PROMPT_KEY] ? 'ready' : 'manual';
}

export function subscribeInstall(onChange: () => void) {
  const done = () => {
    installed = true;
    delete (window as PromptHolder)[INSTALL_PROMPT_KEY];
    onChange();
  };
  window.addEventListener(INSTALL_PROMPT_EVENT, onChange);
  window.addEventListener(CHANGE, onChange);
  window.addEventListener('appinstalled', done);
  return () => {
    window.removeEventListener(INSTALL_PROMPT_EVENT, onChange);
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener('appinstalled', done);
  };
}

/** Ouvre la fenêtre d'installation du navigateur (utilisable une seule fois). */
export async function promptInstall() {
  const holder = window as PromptHolder;
  const event = holder[INSTALL_PROMPT_KEY];
  if (!event) return;
  delete holder[INSTALL_PROMPT_KEY];
  try {
    await event.prompt();
    if ((await event.userChoice).outcome === 'accepted') installed = true;
  } finally {
    window.dispatchEvent(new Event(CHANGE));
  }
}
