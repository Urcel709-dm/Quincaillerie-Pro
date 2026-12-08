# 11. Plan : architecture « Offline-First » complète

État : **proposition à valider**. Aucun code n'a été modifié.
Analyse faite sur le commit `674d98d`.

## 11.1 L'architecture actuelle

- **Application web installable (PWA)** : Next.js 16, React 19. Ni native ni hybride.
  La base locale reste donc **IndexedDB avec Dexie.js** (déjà installé). SQLite
  demanderait de refaire l'application en natif ou hybride : écarté.
- **Écrans rendus par le serveur** : chaque page de l'entreprise lit Supabase sur le
  serveur, et les écritures passent par des « actions serveur ». Le navigateur ne
  parle jamais directement à Supabase.
- **Droits** : RLS et fonctions SQL. C'est la base qui décide, jamais l'appareil.
- **Hors ligne existant** : une seule page, `/offline-pos`.

### Ce qui existe déjà et se garde

| Élément | État |
| --- | --- |
| File d'attente (`outbox`) avec identifiants uniques | en place |
| Envoi sans doublon (`sync_push`, identifiant d'opération) | en place, testé en base |
| Réception incrémentale par curseur (`sync_pull`) | en place pour 6 tables |
| Conflits arbitrés par un responsable (`/sync`) | en place |
| Vente hors ligne, numéro provisoire, reçu | en place, **jamais essayé sur un vrai téléphone** |
| Bandeau d'état | en place, à compléter |

### Les manques

1. **La lecture n'est pas locale.** Toutes les pages attendent le serveur. C'est
   l'écart principal avec votre demande.
2. **Seules les ventes** s'enregistrent hors ligne dans l'interface. Le serveur sait
   déjà recevoir les règlements de crédit, les dépenses et les clients, mais aucun
   écran ne les met en file. Le document 3 annonce plus que ce qui est fait.
3. **Réception partielle** : produits, unités, stocks, clients, taux. Les catégories
   sont envoyées mais pas gardées. Ventes, paiements, fournisseurs, achats, dépenses
   et mouvements ne descendent pas.

### Les défauts à corriger en premier

| Défaut | Conséquence |
| --- | --- |
| La base locale n'est pas séparée par entreprise, et la recherche ne filtre pas par entreprise | Sur un appareil utilisé par **deux quincailleries**, des produits, clients et taux de l'une peuvent apparaître chez l'autre. Le serveur refuse les écritures croisées, mais l'affichage local est faux. |
| Un appareil déjà préparé le reste pour sa première boutique | Un compte d'une autre entreprise sur le même appareil n'est jamais préparé. |
| La synchro passe par des actions serveur, dont les identifiants changent à chaque déploiement | Une page gardée en cache et ouverte après une mise à jour peut échouer à envoyer, jusqu'au rechargement. Les ventes restent dans la file. |
| Le service worker peut ne rien avoir à afficher | Le navigateur montre `ERR_FAILED` au lieu d'une page « hors connexion ». Cause probable, non prouvée, de la panne vue sur `/pos`. |

## 11.2 Architecture cible

```
Écrans (mêmes composants, même design)
        │ lisent et écrivent
        ▼
Base locale Dexie, une par couple (entreprise, utilisateur)
        │ copie ◄── /api/sync/pull   (curseur, RLS)
        │ file  ──► /api/sync/push   (identifiant unique)
        ▼
Supabase : seule référence pour le stock, les prix, les droits et les bénéfices
```

Choix principaux :

- **Écrans locaux** : une coquille client, gardée par le service worker, lit Dexie et
  s'affiche sans attendre. Les écrans y passent un par un ; les anciens restent en
  place tant que le nouveau n'est pas validé.
- **Points d'accès stables** `/api/sync/*` à la place des actions serveur pour la
  synchro. Même session, mêmes contrôles, aucune clé secrète.
- **La référence reste le serveur.** L'appareil affiche des valeurs « estimées » tant
  qu'une opération n'est pas confirmée. Les coûts et les bénéfices ne sont pas copiés
  sur les téléphones : les rapports de bénéfice restent en ligne.

### Ce qui se fait hors ligne

| Opération | Hors ligne | Raison |
| --- | --- | --- |
| Vente (comptant, mixte, crédit) | oui (existe) | |
| Règlement de crédit | oui (à brancher) | y compris sur une vente encore en file, envoyée avant |
| Nouveau client, dépense | oui (à brancher) | le justificatif part avec la synchro |
| Consulter produits, stocks, ventes, clients, crédits, fournisseurs, achats, dépenses | oui | selon les droits |
| Annulation, retour, réception d'achat, transfert, inventaire, ajustement | **non** | modifient un stock que l'appareil isolé ne connaît pas |
| Ouvrir ou clôturer une caisse, employés, paramètres | **non** | même raison, ou sécurité |

## 11.3 Étapes

Chaque étape se termine par `npm run check`, un commit local, puis votre accord avant
l'envoi sur GitHub.

| # | Étape | Contenu | Base Supabase |
| --- | --- | --- | --- |
| 0 | Réparer | Base locale séparée par entreprise et utilisateur, avec reprise des ventes en attente sans perte ; service worker qui a toujours une page à montrer ; `/api/sync/*` | rien |
| 1 | Descente complète | Migration 0011 : journal des changements pour ventes, lignes, paiements, fournisseurs, achats, dépenses, mouvements ; inscription des lignes existantes ; `sync_pull` filtré par droits | **ajouts seulement** |
| 2 | Lecture locale | Écrans de consultation depuis Dexie : produits, stocks, clients, puis ventes, crédits, achats, dépenses | rien |
| 3 | Écritures hors ligne | Règlements, clients, dépenses ; ordre des dépendances dans la file ; interface mise à jour aussitôt | à confirmer |
| 4 | Indicateur | En ligne, hors ligne, synchronisation, synchronisé, erreur, nombre en attente, dernière synchro | rien |
| 5 | Sécurité locale | Purge de la copie quand un droit est retiré (jamais de la file) ; code PIN à l'ouverture hors ligne ; export de secours de la file | rien |
| 6 | Essais | Voir 11.4 | projet d'essai |

La migration 0011 ne supprime ni ne réinitialise rien. Je vous la montre avant que
vous l'exécutiez dans Supabase.

## 11.4 Essais avant de déclarer le travail terminé

Automatiques :

- coupure pendant un envoi, réponse perdue, double envoi : une seule vente ;
- deux appareils vendent le dernier article : une vente passe, l'autre en conflit ;
- règlement d'un crédit créé hors ligne : la vente part avant le règlement ;
- deux entreprises sur un même appareil : aucune donnée croisée ;
- mise à jour du schéma local avec une file non vide : rien de perdu ;
- stock = stock initial − ventes appliquées, après chaque scénario.

Ils demandent d'ajouter `fake-indexeddb` (outil de test seulement).

Réels : sur **un projet Supabase d'essai**, jamais sur vos données, avec deux
appareils en mode avion. Les essais sur téléphone et sur le POS restent à faire par
vous.

## 11.5 Limites à connaître

- Une PWA n'est pas WhatsApp : l'envoi en arrière-plan, application fermée, n'est pas
  garanti. La synchro a lieu quand l'application est ouverte.
- Le navigateur peut effacer les données locales si l'utilisateur les vide. Une vente
  non synchronisée serait alors perdue. « Ne jamais perdre » ne peut pas être garanti
  contre cela ; d'où le stockage persistant, l'avertissement et l'export de secours.
- IndexedDB n'est pas chiffrée. Le code PIN bloque l'écran, pas une extraction par
  quelqu'un qui maîtrise le téléphone. Gardez le verrouillage du téléphone actif.
- Vos rôles « administrateur » correspondent ici à propriétaire et gérant.

## 11.6 Vos décisions

Recommandations proposées par défaut :

1. Hors ligne en écriture : ventes, règlements, clients, dépenses (tableau 11.2).
2. Historique gardé sur l'appareil : **90 jours** de ventes, dépenses et achats ; tous
   les produits, clients, fournisseurs et crédits ouverts.
3. Code PIN à l'ouverture hors ligne : **oui**.
4. Créer un projet Supabase d'essai gratuit avant l'étape 6 : à faire par vous.
