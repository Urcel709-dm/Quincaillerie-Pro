import { describe, expect, it } from 'vitest';
import { rpcMessage } from '@/lib/rpc-errors';
import {
  branchSchema,
  branchUpdateSchema,
  inviteSchema,
  invitationTokenSchema,
  memberUpdateSchema,
  rolePermissionSchema,
} from '@/validations/organization';

const id = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';
const other = '9c1c2c4e-1f5e-4c6e-8d27-0c1f6b8d5b22';

describe('boutiques', () => {
  it('met le code en majuscules et nettoie les champs facultatifs', () => {
    const parsed = branchSchema.parse({ code: ' centre ', name: ' Boutique du centre ', address: '  ', phone: '' });
    expect(parsed).toEqual({ code: 'CENTRE', name: 'Boutique du centre', address: undefined, phone: undefined });
  });

  it('refuse un code mal formé ou un nom trop court', () => {
    expect(branchSchema.safeParse({ code: 'A', name: 'Centre' }).success).toBe(false);
    expect(branchSchema.safeParse({ code: 'CENTRE VILLE', name: 'Centre' }).success).toBe(false);
    expect(branchSchema.safeParse({ code: 'CENTRE', name: 'C' }).success).toBe(false);
    expect(branchSchema.safeParse({ code: 'CENTRE', name: 'Centre', phone: 'abc' }).success).toBe(false);
  });

  it('ne laisse pas modifier le code à la mise à jour', () => {
    const parsed = branchUpdateSchema.parse({ id, name: 'Centre', status: 'disabled', code: 'AUTRE' });
    expect(parsed).not.toHaveProperty('code');
    expect(branchUpdateSchema.safeParse({ id, name: 'Centre', status: 'archived' }).success).toBe(false);
  });
});

describe('invitations et employés', () => {
  it('normalise l’adresse et exige une boutique pour un non-propriétaire', () => {
    expect(inviteSchema.parse({ email: ' Awa@Exemple.COM ', role: 'cashier', branches: [id] }).email).toBe('awa@exemple.com');
    const sans = inviteSchema.safeParse({ email: 'awa@exemple.com', role: 'seller', branches: [] });
    expect(sans.success).toBe(false);
    expect(sans.error?.issues[0]?.path).toEqual(['branches']);
  });

  it('accepte un propriétaire sans boutique', () => {
    expect(inviteSchema.safeParse({ email: 'chef@exemple.com', role: 'owner', branches: [] }).success).toBe(true);
    expect(memberUpdateSchema.safeParse({ memberId: id, role: 'owner', status: 'active', branches: [] }).success).toBe(true);
  });

  it('refuse un rôle ou un identifiant inconnu', () => {
    expect(inviteSchema.safeParse({ email: 'a@b.cd', role: 'admin', branches: [id] }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: 'a@b.cd', role: 'seller', branches: ['pas-un-id'] }).success).toBe(false);
    expect(memberUpdateSchema.safeParse({ memberId: id, role: 'seller', status: 'active', branches: [id, other] }).success).toBe(true);
  });

  it('reconnaît le jeton d’invitation de 64 caractères hexadécimaux', () => {
    expect(invitationTokenSchema.safeParse('a'.repeat(64)).success).toBe(true);
    expect(invitationTokenSchema.safeParse('a'.repeat(63)).success).toBe(false);
    expect(invitationTokenSchema.safeParse('../../' + 'a'.repeat(58)).success).toBe(false);
  });
});

describe('droits des rôles', () => {
  it('ne permet pas de modifier le propriétaire ni un droit inconnu', () => {
    expect(rolePermissionSchema.safeParse({ role: 'cashier', permission: 'sales.credit', allowed: true }).success).toBe(true);
    expect(rolePermissionSchema.safeParse({ role: 'owner', permission: 'sales.credit', allowed: false }).success).toBe(false);
    expect(rolePermissionSchema.safeParse({ role: 'seller', permission: 'tout.faire', allowed: true }).success).toBe(false);
  });
});

describe('messages de la base', () => {
  it('montre les messages rédigés pour la personne, jamais le détail technique', () => {
    expect(rpcMessage({ code: 'QP010', message: 'L’entreprise doit garder un propriétaire.' }, 'x')).toBe(
      'L’entreprise doit garder un propriétaire.',
    );
    expect(rpcMessage({ code: '42501', message: 'Invitation invalide, expirée ou destinée à une autre adresse.' }, 'x')).toMatch(
      /Invitation invalide/,
    );
    expect(rpcMessage({ code: '42501', message: 'permission denied for table branches' }, 'x')).toBe(
      'Vous n’avez pas le droit de faire cette action.',
    );
    expect(rpcMessage({ code: '23505', message: 'duplicate key value violates unique constraint' }, 'x')).toBe(
      'Cet élément existe déjà.',
    );
    expect(rpcMessage({ code: 'XX000', message: 'boom' }, 'Réessayez.')).toBe('Réessayez.');
  });
});
