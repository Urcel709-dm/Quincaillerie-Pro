# Quincaillerie Pro

*La gestion intelligente de votre quincaillerie.*

Application web et mobile de gestion commerciale pour plusieurs quincailleries :
ventes, stock, caisse, achats, crédits, dépenses et rapports, en CDF et en USD,
avec impression thermique et travail hors connexion.

## État : les 12 phases sont écrites ; la recette sur le vrai site reste à faire

| Élément | État |
| --- | --- |
| Base Supabase (10 migrations, RLS partout) | installée ; tests d'isolation et de droits rejoués en local |
| Connexion, inscriptions validées, entreprises, boutiques, employés, droits | en ligne |
| Produits, catégories, unités, import CSV, stocks, mouvements, transferts, inventaires | en ligne |
| Caisse de vente, paiements CDF/USD, caisse, factures, tickets, PDF | en ligne ; **impression jamais essayée sur un vrai POS Android** |
| Clients, crédits, fournisseurs, achats, dépenses | en ligne |
| Tableau de bord, 10 états de rapports (écran, PDF, CSV) | en ligne ; Excel `.xlsx` non fait |
| Hors connexion : base locale, file d'attente, synchronisation, conflits | écrit ; **jamais essayé sans réseau sur un téléphone** |
| Sécurité (en-têtes, politique de contenu, aucune clé secrète), sauvegarde | en place ([10](docs/10-recette-securite-sauvegarde.md)) ; **aucune restauration testée** |

**Avant la première vraie boutique** : dérouler la recette et la liste de mise en
service de [10](docs/10-recette-securite-sauvegarde.md).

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
10. [Recette, sécurité, sauvegarde et mise en service](docs/10-recette-securite-sauvegarde.md) — **à dérouler avant la mise en service**
11. [Maquettes](docs/maquettes.html) — à ouvrir dans un navigateur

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
