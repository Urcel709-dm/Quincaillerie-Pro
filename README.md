# Quincaillerie Pro

*La gestion intelligente de votre quincaillerie.*

Application web et mobile de gestion commerciale pour plusieurs quincailleries :
ventes, stock, caisse, achats, crédits, dépenses et rapports, en CDF et en USD,
avec impression thermique et travail hors connexion.

## État : phase 2 sur 12 (connexion et inscriptions), en cours

| Élément | État |
| --- | --- |
| Dossier de conception | décisions validées le 1er décembre 2026, TVA et imprimantes en attente |
| Schéma Supabase, droits, fonctions transactionnelles | écrit, testé en local |
| Projet Next.js, conventions, vérifications | en place |
| Connexion, inscription validée, mot de passe oublié, administration des demandes | écrits et essayés contre le vrai service d'authentification ; **la base reste à installer** ([8](docs/08-supabase-et-connexion.md)) |
| Écrans de gestion | **réservés**, sans données |
| Mode clair et sombre, indicateurs de chargement | en place |
| Application installable avec logo, proposée dès la première ouverture | prête ; **demande une mise en ligne** pour les téléphones |
| Enregistrement de tous les états de sortie en PDF | en place (exemples avec données fictives) |
| Impression sur POS Android | ticket de test prêt ; **jamais essayée sur un appareil** |
| Projet Supabase | créé et relié (`.env.local`) ; **tables pas encore installées** |
| Intégration continue sur GitHub | réussie le 1er décembre 2026 (commit `3ec3e28`) |

## Démarrer

Node.js 26.

```
npm ci
npm run dev
```

Tout vérifier : `npm run check`.

## Lire le dossier

1. [Architecture, accès et navigation](docs/01-architecture.md)
2. [Données et règles de gestion](docs/02-donnees-et-regles.md)
3. [Hors connexion et synchronisation](docs/03-hors-connexion.md)
4. [Impression et documents](docs/04-impression.md)
5. [Décisions, tests et phasage](docs/05-plan-et-decisions.md)
6. [Environnement et conventions](docs/06-conventions.md)
7. [Application installable, apparence, chargements et PDF](docs/07-application-installable.md)
8. [Supabase, connexion et inscriptions](docs/08-supabase-et-connexion.md) — **à lire pour installer la base**
9. [Déploiement sur Vercel](docs/09-deploiement-vercel.md)
10. [Maquettes](docs/maquettes.html) — à ouvrir dans un navigateur

## Base de données

| Migration | Contenu |
| --- | --- |
| `0001_socle` | entreprises, boutiques, membres, permissions |
| `0002_catalogue_stock` | produits, stocks, mouvements, transferts, inventaires |
| `0003_commerce` | tiers, taux, caisse, ventes, factures, achats, dépenses |
| `0004_audit_sync` | audit, idempotence, synchronisation |
| `0005_rls` | Row Level Security et droits sur les tables |
| `0006_fonctions` | opérations transactionnelles |
| `0007_sync_rapports` | synchronisation, rapports, vues |
| `0008_stockage` | espaces de fichiers privés |
| `0009_droits` | liste des fonctions appelables |
| `0010_inscriptions` | inscriptions validées, accès de l'utilisateur |

`npm run test:db` rejoue ces migrations sur un PostgreSQL en mémoire, sans
serveur ni compte.
