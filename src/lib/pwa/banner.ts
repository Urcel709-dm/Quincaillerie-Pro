// Quelle fenêtre d'installation montrer ? Décision isolée pour être testée.

import type { Platform } from './platform';

export type InstallState = 'installed' | 'just-installed' | 'ready' | 'manual';

export type BannerView =
  | 'hidden'
  | 'done' // l'installation vient de réussir
  | 'ready' // un toucher suffit
  | 'waiting' // le navigateur n'a pas encore autorisé l'installation
  | 'blocked' // il ne l'a toujours pas autorisée
  | 'ios' // Apple impose un geste manuel
  | 'mac'
  | 'in-app' // navigateur intégré à une autre application
  | 'unsupported';

/** Délai de rappel après « Plus tard ». */
export const REMIND_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Chrome n'autorise l'installation qu'après un toucher et une trentaine de
 * secondes sur la page. Au-delà de ce délai, avec de la marge, on cesse
 * d'attendre.
 */
export const GIVE_UP_AFTER_MS = 60 * 1000;

export type BannerInput = {
  state: InstallState;
  platform: Platform;
  inApp: boolean;
  /** Instant du dernier « Plus tard ». */
  dismissedAt: number | null;
  now: number;
  /** L'utilisateur a demandé l'installation avec un bouton. */
  requested: boolean;
  waitedTooLong: boolean;
};

export function bannerView(input: BannerInput): BannerView {
  const { state, platform, requested } = input;
  if (state === 'just-installed') return 'done';
  if (state === 'installed') return 'hidden';
  const postponed = input.dismissedAt !== null && input.now - input.dismissedAt < REMIND_AFTER_MS;
  if (postponed && !requested) return 'hidden';
  if (state === 'ready') return 'ready';
  if (input.inApp) return 'in-app';
  if (platform === 'ios') return 'ios';
  if (platform === 'mac-safari') return 'mac';
  if (platform === 'other') return 'unsupported';
  return input.waitedTooLong ? 'blocked' : 'waiting';
}
