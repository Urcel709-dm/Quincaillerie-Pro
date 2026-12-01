import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores(['.next/**', 'next-env.d.ts', 'coverage/**']),
  {
    // Convention : les montants ne passent jamais par un nombre flottant.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: 'Utiliser parseAmount de @/lib/money.' },
      ],
    },
  },
  {
    // Convention : les écrans passent par les services, qui sauront
    // travailler hors connexion.
    files: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          // Convention : un lien montre que la page se charge.
          paths: [{ name: 'next/link', message: 'Utiliser AppLink de @/components/app-link.' }],
          patterns: [
            {
              group: ['@/lib/supabase/*', '@supabase/*'],
              message: 'Passer par un service de @/services.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/components/app-link.tsx'],
    rules: { 'no-restricted-imports': 'off' },
  },
]);
