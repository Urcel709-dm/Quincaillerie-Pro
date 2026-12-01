import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { BOOT_SCRIPT, INSTALL_PROMPT_KEY } from '@/lib/boot-script';
import { chromeVersion, detectPlatform } from '@/lib/pwa/platform';
import { parseTheme, THEME_KEY } from '@/lib/theme';

const file = (path: string) => new URL(`../../public${path}`, import.meta.url);

/** Dimensions lues dans l'en-tête d'un PNG. */
const pngSize = (path: string) => {
  const data = readFileSync(file(path));
  return `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`;
};

describe('application installable', () => {
  const app = manifest();

  it('a un nom, un affichage en application et des icônes aux bonnes tailles', () => {
    expect(app.display).toBe('standalone');
    expect(app.name).toBe('Quincaillerie Pro');
    for (const icon of app.icons ?? []) expect(pngSize(icon.src), icon.src).toBe(icon.sizes);
    expect(app.icons?.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(
      expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));
  });

  it('met en cache uniquement la page hors connexion et une icône', () => {
    const worker = readFileSync(file('/sw.js'), 'utf8');
    const listed = /const FILES = \[([^\]]+)\]/.exec(worker)?.[1];
    expect(listed).toBe("OFFLINE, '/icons/icon-192.png'");
    expect(() => readFileSync(file('/offline.html'))).not.toThrow();
  });

  it('reconnaît l’appareil', () => {
    const android = 'Mozilla/5.0 (Linux; Android 11; V2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    expect(detectPlatform(android)).toBe('android');
    expect(detectPlatform(iphone)).toBe('ios');
    expect(detectPlatform(mac, 5)).toBe('ios'); // iPad
    expect(detectPlatform(mac, 0)).toBe('mac-safari');
    expect(detectPlatform(windows)).toBe('desktop');
    expect(chromeVersion(android)).toBe(120);
    expect(chromeVersion(iphone)).toBeNull();
  });
});

describe('script de démarrage', () => {
  const run = (stored: string | null) => {
    const dataset: Record<string, string> = {};
    const listeners: Record<string, (event: unknown) => void> = {};
    const window = {
      addEventListener: (name: string, fn: (event: unknown) => void) => { listeners[name] = fn; },
      dispatchEvent: () => true,
    } as Record<string, unknown>;
    new Function('window', 'document', 'localStorage', 'Event', BOOT_SCRIPT)(
      window,
      { documentElement: { dataset } },
      { getItem: (key: string) => (key === THEME_KEY ? stored : null) },
      class {},
    );
    return { dataset, listeners, window };
  };

  it('applique seulement un choix explicite', () => {
    expect(run('dark').dataset.theme).toBe('dark');
    expect(run('light').dataset.theme).toBe('light');
    expect(run(null).dataset.theme).toBeUndefined();
    expect(run('<script>').dataset.theme).toBeUndefined();
    expect(parseTheme('n’importe quoi')).toBe('auto');
  });

  it('met de côté l’invitation à installer', () => {
    const { listeners, window } = run(null);
    let prevented = false;
    const event = { preventDefault: () => { prevented = true; } };
    listeners.beforeinstallprompt?.(event);
    expect(prevented).toBe(true);
    expect(window[INSTALL_PROMPT_KEY]).toBe(event);
  });

  it('garde les mêmes couleurs sombres en automatique et avec le bouton', () => {
    const css = readFileSync(new URL('../../src/app/globals.css', import.meta.url), 'utf8');
    const block = (selector: string) => {
      const start = css.indexOf('{', css.indexOf(selector));
      return css.slice(start + 1, css.indexOf('}', start)).split('\n').map((l) => l.trim()).filter(Boolean);
    };
    expect(block(":root[data-theme='dark']")).toEqual(block(":root:not([data-theme='light'])"));
  });
});
