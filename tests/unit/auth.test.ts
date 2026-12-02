import { describe, expect, it } from 'vitest';
import { accessSchema, landingFor, type Access } from '@/lib/access';
import { resetMessage, signInMessage, signUpMessage } from '@/lib/auth-errors';
import { routeAccess, safeNext } from '@/lib/route-access';
import { fieldErrors, forgotSchema, loginSchema, registerSchema, resetSchema } from '@/validations/auth';

const valid = {
  fullName: 'Marie Kasa', companyName: 'Quincaillerie Kasa', phone: '+243 81 234 5678',
  email: ' Marie@Exemple.CD ', password: 'motdepasse1', confirm: 'motdepasse1',
};

describe('formulaires', () => {
  it('accepte une inscription complète et nettoie l’adresse', () => {
    const result = registerSchema.parse(valid);
    expect(result.email).toBe('marie@exemple.cd');
    expect(registerSchema.parse({ ...valid, phone: '' }).phone).toBeUndefined();
  });

  it('dit quel champ est faux, en français', () => {
    const bad = registerSchema.safeParse({ ...valid, fullName: 'M', email: 'pas-une-adresse', password: 'court', confirm: 'autre', phone: 'abc' });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const fields = fieldErrors(bad.error);
      expect(Object.keys(fields).sort()).toEqual(['confirm', 'email', 'fullName', 'password', 'phone']);
      expect(fields.email).toBe('Adresse e-mail invalide.');
    }
    const mismatch = registerSchema.safeParse({ ...valid, confirm: 'différent' });
    expect(mismatch.success ? null : fieldErrors(mismatch.error)).toEqual({ confirm: 'Les deux mots de passe sont différents.' });
  });

  it('refuse un mot de passe trop long pour le hachage (72 octets)', () => {
    const long = 'é'.repeat(37); // 74 octets
    expect(registerSchema.safeParse({ ...valid, password: long, confirm: long }).success).toBe(false);
    const ok = 'é'.repeat(36);
    expect(registerSchema.safeParse({ ...valid, password: ok, confirm: ok }).success).toBe(true);
  });

  it('valide connexion, oubli et nouveau mot de passe', () => {
    expect(loginSchema.safeParse({ email: 'a@b.cd', password: '' }).success).toBe(false);
    expect(loginSchema.parse({ email: 'A@B.CD', password: 'x' }).email).toBe('a@b.cd');
    expect(forgotSchema.safeParse({ email: 'nope' }).success).toBe(false);
    expect(resetSchema.safeParse({ password: 'motdepasse1', confirm: 'motdepasse2' }).success).toBe(false);
  });
});

describe('accès aux adresses', () => {
  it('renvoie un visiteur vers la connexion en gardant sa destination', () => {
    expect(routeAccess('/dashboard', false)).toEqual({ redirect: '/login', next: '/dashboard' });
    expect(routeAccess('/platform-admin', false)).toEqual({ redirect: '/login', next: '/platform-admin' });
    expect(routeAccess('/pending', false)).toEqual({ redirect: '/login', next: '/pending' });
    expect(routeAccess('/reset-password', false)).toEqual({ redirect: '/login', next: '/reset-password' });
  });

  it('laisse un visiteur voir l’accueil, la connexion et les liens reçus', () => {
    for (const path of ['/', '/login', '/register', '/forgot-password', '/auth/callback', '/invitation/abc']) {
      expect(routeAccess(path, false), path).toBeNull();
    }
    // Un préfixe ne suffit pas : « /loginx » n'est pas public.
    expect(routeAccess('/loginx', false)).not.toBeNull();
  });

  it('envoie une personne connectée vers l’application', () => {
    expect(routeAccess('/', true)).toEqual({ redirect: '/dashboard' });
    expect(routeAccess('/login', true)).toEqual({ redirect: '/dashboard' });
    expect(routeAccess('/pos', true)).toBeNull();
    expect(routeAccess('/reset-password', true)).toBeNull();
    expect(routeAccess('/auth/callback', true)).toBeNull();
  });

  it('n’accepte comme retour qu’un chemin de ce site', () => {
    expect(safeNext('/pos')).toBe('/pos');
    expect(safeNext('/sales?x=1')).toBe('/sales?x=1');
    for (const bad of ['https://autre.site', '//autre.site', '/\\autre.site', 'javascript:alert(1)', '', null, undefined, 12, '/a\nb', `/${'a'.repeat(250)}`]) {
      expect(safeNext(bad), String(bad)).toBeNull();
    }
  });
});

describe('messages d’authentification', () => {
  it('ne révèle pas si une adresse existe', () => {
    expect(signInMessage({ code: 'invalid_credentials' })).toBe('Adresse e-mail ou mot de passe incorrect.');
    expect(signInMessage({ code: 'user_not_found' })).toBe('Connexion impossible pour le moment. Réessayez.');
    expect(resetMessage({ code: 'user_not_found' })).toBeNull();
  });

  it('explique les limites de débit et les doublons', () => {
    expect(signInMessage({ status: 429 })).toMatch(/Trop de tentatives/);
    expect(signUpMessage({ code: 'over_email_send_rate_limit' })).toMatch(/Trop de demandes/);
    expect(signUpMessage({ code: 'user_already_exists' })).toMatch(/déjà utilisée/);
    expect(signInMessage({ code: 'email_not_confirmed' })).toMatch(/confirmée/);
    // Site mal configuré : message distinct, sans valeur de configuration.
    expect(signInMessage({ status: 401, message: 'Invalid API key' })).toMatch(/clé du projet refusée/);
    expect(signInMessage({ name: 'AuthRetryableFetchError', status: 0 })).toMatch(/injoignable/);
    expect(signUpMessage({ status: 401 })).toMatch(/clé du projet refusée/);
  });
});

describe('réponse « my_access »', () => {
  const id = '8b6f1d62-5f0e-4a43-9a3e-2f5f0f1c9a11';
  const base: Access = {
    user: { id, full_name: 'Marie', status: 'active' }, platform_admin: false, registration: null,
    organizations: [{ id, name: 'Kasa', status: 'active', role: 'owner', branches: [], permissions: ['sales.create'] }],
  };

  it('valide ce que renvoie la base et refuse le reste', () => {
    expect(accessSchema.safeParse(base).success).toBe(true);
    expect(accessSchema.safeParse({ ...base, user: { ...base.user, status: 'admin' } }).success).toBe(false);
    const forged = { ...base, organizations: [{ ...base.organizations[0], permissions: ['everything.allowed'] }] };
    expect(accessSchema.safeParse(forged).success).toBe(false);
  });

  it('choisit la destination d’après l’état du compte', () => {
    expect(landingFor(base)).toBeNull();
    expect(landingFor({ ...base, user: { ...base.user, status: 'pending' }, organizations: [] })).toBe('/pending');
    expect(landingFor({ ...base, user: { ...base.user, status: 'rejected' } })).toBe('/pending');
    expect(landingFor({ ...base, organizations: [] })).toBe('/pending');
    expect(landingFor({ ...base, organizations: [], platform_admin: true })).toBe('/platform-admin');
    // Même si son propre profil attend encore une validation.
    expect(landingFor({ ...base, user: { ...base.user, status: 'pending' }, organizations: [], platform_admin: true }))
      .toBe('/platform-admin');
  });
});

describe('fichiers publics', () => {
  it('le proxy laisse passer les fichiers statiques, jamais une page', async () => {
    const { config } = await import('@/proxy');
    const pattern = new RegExp(`^${config.matcher[0]!.replace('/((?!', '/(?!').replace(').*)', ').*')}$`);
    for (const path of ['/logo.svg', '/icons/icon-192.png', '/sw.js', '/offline.html', '/manifest.webmanifest', '/icon.svg', '/apple-icon.png', '/_next/static/chunk.js']) {
      expect(pattern.test(path), path).toBe(false);
    }
    for (const path of ['/', '/login', '/dashboard', '/platform-admin', '/auth/callback', '/pos']) {
      expect(pattern.test(path), path).toBe(true);
    }
  });
});
