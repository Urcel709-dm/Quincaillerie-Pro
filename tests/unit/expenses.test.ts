import { describe, expect, it } from 'vitest';
import {
  attachmentExtension,
  attachmentProblem,
  cancelExpenseSchema,
  expenseSchema,
  MAX_ATTACHMENT_BYTES,
} from '@/validations/expenses';

const id = '4b7d7e0e-52a5-4a52-9a7e-3a7f0f5f0a11';
const p = '0d4f7a52-6f2c-4a3e-9d57-2f1c4e8b7a33';

describe('dépense', () => {
  const base = { branchId: id, categoryId: p, description: 'Transport du ciment', amount: '12 500,5', currency: 'CDF', method: 'cash' };

  it('normalise le montant et laisse la date vide', () => {
    const parsed = expenseSchema.parse({ ...base, spentOn: '' });
    expect(parsed.amount).toBe('12500.50');
    expect(parsed.spentOn).toBeUndefined();
  });

  it('refuse montant nul, libellé trop court, devise ou mode inconnus, date invalide', () => {
    expect(expenseSchema.safeParse({ ...base, amount: '0' }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, description: 'x' }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, currency: 'EUR' }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, method: 'chèque' }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, spentOn: '12/01/2026' }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, spentOn: '2026-12-01' }).success).toBe(true);
  });

  it('exige un motif d’annulation', () => {
    expect(cancelExpenseSchema.safeParse({ id, reason: 'x' }).success).toBe(false);
    expect(cancelExpenseSchema.safeParse({ id, reason: 'Saisie en double' }).success).toBe(true);
  });
});

describe('justificatif', () => {
  const file = (size: number, type: string) => ({ size, type }) as File;

  it('accepte images et PDF jusqu’à la limite', () => {
    expect(attachmentProblem(file(1000, 'image/jpeg'))).toBeNull();
    expect(attachmentProblem(file(MAX_ATTACHMENT_BYTES, 'application/pdf'))).toBeNull();
  });

  it('refuse un fichier trop gros ou d’un autre type', () => {
    expect(attachmentProblem(file(MAX_ATTACHMENT_BYTES + 1, 'image/png'))).toMatch(/4 Mo/);
    expect(attachmentProblem(file(10, 'text/html'))).toMatch(/PDF/);
  });

  it('choisit l’extension d’après le type, jamais d’après le nom envoyé', () => {
    expect(attachmentExtension('image/webp')).toBe('webp');
    expect(attachmentExtension('application/pdf')).toBe('pdf');
    expect(attachmentExtension('x/y')).toBe('bin');
  });
});
