# 1. Architecture, accès et navigation

Référence : *Cahier des charges Quincaillerie Pro*, version 1.0, décembre 2026.

## 1.1 Le produit en une page

Une plateforme unique héberge plusieurs **entreprises**. Chaque entreprise a une
ou plusieurs **boutiques**. Le catalogue est commun à l'entreprise ; le stock, la
caisse, les ventes et les dépenses appartiennent à une boutique.

```
Plateforme
└── Entreprise (organization)          catalogue, clients, fournisseurs, taux, rôles
    ├── Boutique A (branch)            stock, ventes, caisses, achats, dépenses
    ├── Boutique B
    └── Membres (rôle + boutiques affectées)
```

## 1.2 Architecture technique

```
┌───────────────── Appareil (téléphone, tablette, ordinateur) ──────────────────┐
│  Next.js (PWA)          Service Worker : écrans et ressources en cache        │
│  ├─ Écrans  ──────────► Services (règles d'écran, validation Zod)             │
│  ├─ Impression          ├─ en ligne ───────────────┐                          │
│  │  58 / 80 mm / A4     └─ hors ligne ► Dexie (IndexedDB) : données + file    │
└─────────────────────────────────────────────────────┼─────────────────────────┘
                                                      │ HTTPS, session utilisateur
┌──────────────────────────────── Supabase ───────────▼─────────────────────────┐
│  Auth        PostgreSQL                                   Storage (privé)     │
│              ├─ lecture : tables + vues, filtrées par RLS  logos, photos,     │
│              ├─ référentiels : écriture sous RLS           justificatifs      │
│              └─ opérations : fonctions transactionnelles                      │
└───────────────────────────────────────────────────────────────────────────────┘
              Hébergement : Vercel · Code : GitHub
```

| Couche | Choix | Rôle |
| --- | --- | --- |
| Application | Next.js (App Router) + TypeScript strict | Écrans, routes, rendu |
| Interface | Tailwind CSS + shadcn/ui | Composants accessibles, mobile d'abord |
| Validation | Zod | Mêmes schémas côté écran et côté serveur |
| Données | Supabase PostgreSQL | Source de vérité, règles et transactions |
| Local | Dexie.js (IndexedDB) | Catalogue en cache et file d'attente |
| PWA | Manifest + Service Worker | Installation, démarrage sans réseau |
| Impression | Module `printer` (ESC/POS + système) | Voir [04](04-impression.md) |

### Décision structurante : les règles vivent dans la base

Toute opération qui touche à l'argent ou au stock est **une fonction SQL
transactionnelle**. L'application n'a aucun droit d'écriture sur ces tables.

Conséquences : une vente est enregistrée entièrement ou pas du tout ; le même
code sert en ligne et à la synchronisation ; un appel direct à l'API ne permet
rien de plus que l'écran.

Les routes serveur Next.js restent minces. Elles ne servent qu'à ce que la base
ne sait pas faire : envoyer une invitation, produire un PDF ou un export Excel
côté serveur, tâches d'administration avec la clé secrète.

## 1.3 Structure du code

```
src/
  app/                 pages et layouts
    (auth)/            login, register, invitation
    (shop)/            écrans de la boutique
    platform-admin/
  components/          ui (shadcn) et composants métier
  lib/
    supabase/          clients navigateur et serveur
    offline/           base Dexie, cache de référence
    sync/              file d'attente, envoi, tirage, conflits
    printer/           mise en page ticket, encodage, transports
    money/             calculs décimaux et conversions (affichage)
  services/            un service par module (ventes, achats…)
  types/               types générés depuis la base
  validations/         schémas Zod
supabase/migrations/   ← livré
tests/db/              ← livré
```

Côté navigateur, les montants ne passent jamais par des nombres flottants :
centimes entiers (`bigint`), et la base recalcule de toute façon.

## 1.4 Sécurité : quatre barrières

| # | Barrière | Ce qu'elle empêche |
| --- | --- | --- |
| 1 | Clés étrangères composées `(organization_id, …)` | Relier l'objet d'une entreprise à celui d'une autre |
| 2 | Droits SQL (`GRANT`) | Écrire directement dans ventes, paiements, stock, caisse ; supprimer |
| 3 | Row Level Security sur les 48 tables | Lire ou écrire hors de son entreprise, de ses boutiques, de ses permissions |
| 4 | Contrôle de permission dans chaque fonction | Effectuer une action interdite par appel direct |

Compléments : journaux en ajout seul (même pour un administrateur de la base),
audit avant/après des actions sensibles, coûts et prix d'achat rangés dans des
tables séparées, fichiers privés servis par adresses temporaires, clé
`service_role` jamais envoyée au navigateur.

L'affichage ou le masquage d'un menu n'est qu'un confort : il n'est jamais une
protection.

## 1.5 Rôles et permissions

Le propriétaire a toujours tous les droits. Les trois autres rôles reçoivent les
valeurs ci-dessous, **modifiables par entreprise** (`set_role_permission`). Un
droit ne s'exerce que sur les boutiques affectées au membre.

| Permission | Code | Propriétaire | Gérant | Caissier | Vendeur |
| --- | --- | :-: | :-: | :-: | :-: |
| Voir le tableau de bord | `dashboard.view` | ✓ | ✓ | ✓ | — |
| Consulter les rapports | `reports.view` | ✓ | ✓ | — | — |
| Exporter les rapports | `reports.export` | ✓ | ✓ | — | — |
| Consulter les produits | `products.view` | ✓ | ✓ | ✓ | ✓ |
| Créer, modifier, archiver les produits | `products.manage` | ✓ | ✓ | — | — |
| Voir les prix d'achat et les bénéfices | `products.view_cost` | ✓ | ✓ | — | — |
| Modifier les prix | `prices.edit` | ✓ | ✓ | — | — |
| Consulter le stock | `stock.view` | ✓ | ✓ | ✓ | ✓ |
| Entrées, sorties, pertes, ajustements | `stock.adjust` | ✓ | ✓ | — | — |
| Réaliser les inventaires | `stock.count` | ✓ | ✓ | — | — |
| Transférer entre boutiques | `stock.transfer` | ✓ | ✓ | — | — |
| Autoriser un stock négatif | `stock.allow_negative` | ✓ | ✓ | — | — |
| Enregistrer des ventes | `sales.create` | ✓ | ✓ | ✓ | ✓ |
| Voir ses propres ventes | `sales.view` | ✓ | ✓ | ✓ | ✓ |
| Voir toutes les ventes | `sales.view_all` | ✓ | ✓ | — | — |
| Encaisser | `payments.record` | ✓ | ✓ | ✓ | — |
| Remise plafonnée | `sales.discount` | ✓ | ✓ | ✓ | — |
| Remise sans plafond | `sales.discount_unlimited` | ✓ | ✓ | — | — |
| Prix ou taux différent | `sales.price_override` | ✓ | ✓ | — | — |
| Vendre à crédit | `sales.credit` | ✓ | ✓ | ✓ | — |
| Annuler une vente | `sales.cancel` | ✓ | ✓ | — | — |
| Enregistrer un retour | `sales.return` | ✓ | ✓ | — | — |
| Consulter les clients | `customers.view` | ✓ | ✓ | ✓ | ✓ |
| Gérer les clients | `customers.manage` | ✓ | ✓ | ✓ | — |
| Consulter / gérer les fournisseurs | `suppliers.*` | ✓ | ✓ | — | — |
| Achats : consulter, créer, réceptionner, payer | `purchases.*`, `supplier_payments.record` | ✓ | ✓ | — | — |
| Consulter et saisir des dépenses | `expenses.view`, `expenses.create` | ✓ | ✓ | ✓ | — |
| Annuler une dépense | `expenses.cancel` | ✓ | ✓ | — | — |
| Ouvrir/clôturer, mouvements de caisse | `cash.operate`, `cash.movements` | ✓ | ✓ | ✓ | — |
| Voir toutes les caisses | `cash.view_all` | ✓ | ✓ | — | — |
| Saisir les taux de change | `exchange_rates.manage` | ✓ | ✓ | — | — |
| Gérer les employés | `members.manage` | ✓ | ✓ ¹ | — | — |
| Journal d'audit | `audit.view` | ✓ | ✓ | — | — |
| Traiter les conflits de synchronisation | `sync.resolve` | ✓ | ✓ | — | — |
| Gérer les boutiques | `branches.manage` | ✓ | — | — | — |
| Modifier les paramètres | `settings.manage` | ✓ | — | — | — |

¹ Un gérant ne gère que les caissiers et vendeurs de ses propres boutiques.

Le **vendeur** prépare un panier (`sale_drafts`) que le caissier encaisse. Avec
la valeur par défaut `sales.create` sans `payments.record`, il ne peut valider
lui-même qu'une vente sans paiement, et celle-ci exige `sales.credit`, qu'il n'a
pas : il ne valide donc aucune vente tant que le propriétaire ne l'y autorise pas.

Le **super administrateur** de la plateforme voit les entreprises, les
abonnements et des statistiques globales, et peut suspendre une entreprise
(consultation seule). Il n'a pas accès aux ventes ni aux données commerciales
détaillées. Il est désigné uniquement depuis l'éditeur SQL.

## 1.6 Pages et navigation

| Route | Écran | Permission requise |
| --- | --- | --- |
| `/login`, `/register` | Connexion, inscription | — |
| `/invitation/[token]` | Rejoindre une entreprise *(ajout)* | compte connecté |
| `/dashboard` | Tableau de bord | `dashboard.view` |
| `/pos` | Nouvelle vente | `sales.create` |
| `/sales` | Ventes | `sales.view` |
| `/invoices` | Factures | `sales.view` |
| `/products`, `/categories` | Catalogue | `products.view` |
| `/inventory`, `/inventory/movements` | Stock | `stock.view` |
| `/inventory/transfers`, `/inventory/counts` | Transferts, inventaires *(ajout)* | `stock.transfer`, `stock.count` |
| `/customers`, `/credits` | Clients, créances | `customers.view` |
| `/suppliers` | Fournisseurs | `suppliers.view` |
| `/purchases` | Achats | `purchases.view` |
| `/expenses` | Dépenses | `expenses.view` |
| `/cash-register` | Caisse | `cash.operate` |
| `/reports` | Rapports | `reports.view` |
| `/sync` | File d'attente et conflits *(ajout)* | `sales.create` |
| `/printer` | Réglages d'impression de l'appareil *(ajout)* | `sales.create` |
| `/installer` | Installer l'application *(ajout)* | — |
| `/branches` | Boutiques | `branches.manage` |
| `/employees` | Employés | `members.manage` |
| `/settings` | Paramètres, taux, appareils | `settings.manage` ou `exchange_rates.manage` |
| `/platform-admin` | Administration plateforme | super administrateur |

**Navigation.** Sur téléphone, une barre basse à cinq entrées selon le rôle (par
exemple Caisse, Ventes, Stock, Caisse du jour, Plus). Sur tablette et
ordinateur, un menu latéral. Un sélecteur de boutique reste visible en haut ;
« Toutes les boutiques » n'apparaît que pour la consultation.

Les maquettes des écrans principaux sont dans [`maquettes.html`](maquettes.html).
