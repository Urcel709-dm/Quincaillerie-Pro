# 6. Environnement et conventions

## 6.1 Installer et lancer

Node.js 26 (version indiquée dans `.nvmrc`, minimum 22.12).

```
npm ci
npm run dev
```

L'application s'ouvre sur `http://localhost:3000`. Aucun compte Supabase n'est
nécessaire en phase 1. À partir de la phase 2, copier `.env.example` en
`.env.local` et le remplir.

| Commande | Rôle |
| --- | --- |
| `npm run dev` | serveur de développement |
| `npm run lint` | règles de code, aucun avertissement toléré |
| `npm run typecheck` | types des routes puis TypeScript |
| `npm test` | tests unitaires et contrat application ↔ base |
| `npm run test:db` | règles, droits et transactions de la base |
| `npm run build`, `npm start` | version de production |
| `npm run check` | tout, dans l'ordre de l'intégration continue |
| `npm run icons` | refait les icônes à partir du logo |
| `npm run db:bundle` | réunit les migrations en `supabase/bundle.sql` pour l'éditeur SQL (`-- 0010` : à partir de la 0010) |
| `npm run check:supabase` | contrôle le projet Supabase avec la clé publique, en lecture seule |

## 6.2 Organisation

| Dossier | Contenu |
| --- | --- |
| `src/app` | pages et mises en page ; `(auth)` sans menu, `(shop)` avec menu |
| `src/components` | composants ; `ui/` au style shadcn/ui |
| `src/lib` | outils sans dépendance à un écran |
| `src/services` | accès aux données, un module par domaine |
| `src/validations` | schémas Zod |
| `src/types` | types générés depuis la base |
| `supabase/migrations` | schéma de la base |
| `tests/unit`, `tests/contract` | Vitest |
| `tests/db` | `node --test` sur PostgreSQL en mémoire |

Les dossiers encore vides contiennent un `README.md` qui dit quand ils seront
remplis.

## 6.3 Règles

**Langue.** Textes affichés, commentaires et documentation en français. Code,
tables et colonnes en anglais.

**Argent.** `bigint` en centimes via `@/lib/money`. Jamais `number` ni
`parseFloat` (refusé par ESLint). Un montant est toujours accompagné de sa
devise. La base recalcule tout.

**Données.** Les écrans appellent un service ; ils n'importent pas Supabase
(refusé par ESLint).

**Liens et chargements.** `AppLink` à la place de `next/link` (refusé par
ESLint) ; `useAction` et `<Button pending>` pour toute action
([7.5](07-application-installable.md)).

**Formulaires.** Action serveur dans `src/services` (validation Zod puis appel), état rendu par `useActionState`, `SubmitButton` pour l'attente, valeurs non secrètes remises après une erreur. Un fichier `'use server'` n'exporte que des actions.

**Droits.** Masquer un lien n'est pas une protection. Toute règle d'accès
s'écrit dans la base, avec un test dans `tests/db/securite.test.mjs`.

**Erreurs.** Passer par `describeError` : seuls les messages métier sont montrés.

**Interface.** Téléphone d'abord, cibles tactiles de 44 px, champs avec libellé,
états de chargement et d'erreur explicites, thèmes clair et sombre.

**Secrets.** Rien dans Git hors `.env.example` (le projet Supabase est dans `.env.local`). Seules les variables
`NEXT_PUBLIC_*` vont au navigateur ; l'application refuse une clé secrète à la
place de la clé publique.

## 6.4 Base de données

- Tant que les migrations n'ont été exécutées sur aucun projet Supabase, elles
  peuvent être corrigées en place. **Ensuite, on n'en modifie plus aucune :** on
  ajoute `0010_…`, `0011_…`.
- Toute nouvelle table : RLS activé et droits explicites.
- Toute nouvelle fonction appelable : l'ajouter à la liste des droits, sinon elle
  reste fermée.
- Une permission ajoutée en base doit l'être dans `src/lib/permissions.ts` (un
  test le vérifie), de même qu'un code d'erreur `QPxxx` dans `src/lib/errors.ts`.

## 6.5 Git et intégration continue

Branche principale `main`. Un travail = une branche = une demande de fusion.
`.github/workflows/ci.yml` exécute lint, types, tests, compilation et audit des
dépendances.

## 6.6 Versions et points de veille

| Outil | Version |
| --- | --- |
| Next.js / React | 16.4 / 19.3 |
| TypeScript | 5.9 (la version 7 n'est pas encore prise en charge par les règles de code) |
| Tailwind CSS | 4.3 |
| ESLint | 9, annoncé en fin de support : passer à la 10 quand les extensions de `eslint-config-next` la déclareront |
| Vitest | 5.1 |

`sharp` fabrique les icônes ; `jspdf` et `jspdf-autotable` les documents PDF. Dexie (phase 11) et la bibliothèque Excel (phase 10) seront installées au moment voulu.
