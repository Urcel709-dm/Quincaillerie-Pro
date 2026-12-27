# 3. Hors connexion et synchronisation

## 3.1 Ce qui fonctionne sans réseau

| Possible | Réservé au mode en ligne |
| --- | --- |
| Vendre (comptant, mixte, crédit), imprimer le reçu | Annulations et retours |
| Encaisser un crédit d'une vente déjà synchronisée | Achats, réceptions, transferts |
| Créer un client | Inventaires, ajustements |
| Saisir une dépense | Ouvrir et clôturer une caisse |
| Consulter catalogue, stock estimé, clients | Rapports consolidés, employés, paramètres |

Cette limite est volontaire : les opérations réservées modifient des états
partagés qu'un appareil isolé ne peut pas connaître.

Première utilisation : l'appareil doit s'être connecté une fois, avoir ouvert une
session et chargé le catalogue.

## 3.2 Base locale (Dexie)

Une base **par entreprise** (`quincaillerie-pro:<entreprise>`). L’ancienne base unique
n’est jamais effacée : sa file, ses reçus, l’appareil et le compteur sont repris une
fois par son entreprise ; son catalogue est retéléchargé. La synchronisation passe par
des adresses fixes (`/api/sync/…`) qui vérifient l’origine et la session.

| Magasin | Contenu |
| --- | --- |
| `products`, `categories`, `productUnits`, `branchProducts`, `customers`, `exchangeRates` | copie de la boutique active, alimentée par `sync_pull` |
| `outbox` | opérations en attente : `opId`, `userId`, `type`, `payload`, `state`, `attempts`, `lastError`, `createdAt` |
| `localSales` | ventes provisoires et leur reçu, pour affichage et réimpression |
| `meta` | curseur, identifiant et code de l'appareil, compteur provisoire, session de caisse ouverte |

Aucun prix d'achat ni coût n'est copié sur l'appareil.

### Historique (migration 0011)

`sync_history` envoie ventes (avec lignes et paiements), achats (sans coût par article),
fournisseurs, dépenses et mouvements : 90 jours, plus tout ce qui reste à payer. Le RLS
décide de ce que chacun reçoit ; la copie (`history`) est rangée **par personne** et
retéléchargée si ses droits changent.

### Consultation depuis l’appareil (`/local`)

Page sans donnée serveur, gardée par le navigateur : produits, stocks (ventes en attente
déduites), clients, ventes, crédits, fournisseurs, achats, dépenses, selon les droits du
profil local. Sans réseau, les adresses de ces listes y mènent. « Se déconnecter » la
ferme jusqu’à la prochaine connexion (ce n’est pas un chiffrement : code PIN à l’étape 5).
Les écrans en ligne ne changent pas.

### Saisies hors ligne (étape 3)

Sur `/local`, selon les droits : nouveau client (nom, téléphone, adresse), règlement d’un
crédit (y compris sur une vente encore en file), dépense (sans justificatif). Chaque saisie
part par la même file que les ventes. Un règlement attend la réponse de sa vente, une vente
attend celle de son nouveau client. Aucune migration.

Le serveur décide à l’envoi : un paiement en espèces sans caisse ouverte devient un conflit
à arbitrer.

### Indicateur d’état (étape 4)

Bandeau en haut des écrans d’un appareil préparé : En ligne · Synchronisé, Synchronisation
en cours, Hors connexion, Serveur injoignable, Erreur de synchronisation ou Session expirée,
avec le nombre d’opérations en attente, en échec, et l’heure de la dernière synchro réussie.

### Sécurité sur l’appareil (étape 5)

- **Droits** : à chaque synchronisation, les droits sont relus. S’ils changent, la copie
  (catalogue et historique) est effacée puis retéléchargée ; si l’accès est retiré, elle est
  effacée avec le profil. La file d’attente et les reçus ne sont jamais touchés. L’effacement
  n’a lieu que lorsque l’appareil retrouve le réseau avec la session de la personne.
- **Code PIN** (facultatif, réglé dans « Synchronisation ») : demandé à l’ouverture de la
  caisse hors ligne et de `/local`, et après 5 minutes en arrière-plan. Empreinte PBKDF2,
  attente croissante après 5 essais. Il ne chiffre pas la base.
- **Copie de secours** : export JSON des opérations en attente et de leurs reçus. Il n’est
  pas réimportable.

### Démarrage

Lancée sans réseau (« / » ou « /dashboard »), l’application ouvre la consultation locale,
qui mène à la caisse. Quand une copie existe, un réseau qui ne répond pas n’est attendu
que 8 secondes.

### Décisions du responsable

À chaque synchronisation, l’appareil redemande l’état de ses opérations en conflit ou
refusées (même identifiant : rien n’est rejoué). Acceptées ou abandonnées, elles quittent
la liste des échecs et ne pèsent plus sur le stock estimé.

### Essais de bout en bout

`tests/contract/hors-ligne.test.ts` : code de l’appareil, adresses `/api/sync` et toutes les
migrations (PGlite). Coupure, réponse perdue, deux appareils sur le même stock, arbitrage,
compte désactivé. Restent à faire : le projet Supabase d’essai et les vrais téléphones.

## 3.3 États d'une opération

```
en attente ──► synchronisation ──► synchronisée
    ▲                 │
    └── réseau ───────┤
                      ├──► échec : conflit  (règle métier, code QPxxx)  ─► arbitrage
                      └──► échec : refusée  (droit ou donnée invalide)  ─► arbitrage
```

Le bandeau supérieur affiche en permanence : en ligne ou hors ligne, nombre en
attente, nombre en échec. L'écran `/sync` liste chaque opération avec son motif
et un bouton **Relancer**.

## 3.4 Protocole montant

1. À la validation, l'application écrit **dans une même transaction locale** la
   vente provisoire, la baisse du stock estimé et la ligne `outbox`. Elle génère
   `opId`, `sale_id` et la clé d'idempotence (UUID). La charge contient aussi
   l'heure de vente, l'identifiant du taux affiché et la session de caisse.
2. Dès que possible, elle envoie au plus 200 opérations, dans l'ordre de
   création, à `sync_push(appareil, opérations)`.
3. Le serveur exécute chacune dans sa propre sous-transaction et répond
   `applied`, `conflict`, `rejected` ou `retry`.
4. Un renvoi (réponse perdue) rend le même résultat sans rien rejouer.

Déclencheurs : retour du réseau, ouverture de l'application, minuterie tant que la
file n'est pas vide (délai croissant), bouton manuel. La synchronisation en
arrière-plan du navigateur n'est qu'un bonus : elle n'existe pas partout.

### Un appareil partagé

La file est **par utilisateur** : une opération n'est envoyée qu'avec la session
de la personne qui l'a créée, pour que l'auteur enregistré soit exact. La
déconnexion avertit s'il reste des opérations et ne les efface jamais.

## 3.5 Protocole descendant

`sync_pull(boutique, après_xid, après_seq)` renvoie les lignes changées depuis le
curseur. Le curseur s'appuie sur l'identifiant de transaction du serveur : aucune
horloge de téléphone, et aucun changement sauté quand deux écritures se terminent
dans le désordre. On répète jusqu'à `count = 0`.

Stock affiché sur l'appareil = stock serveur reçu − ventes encore en attente.
L'écran précise « estimé » tant que la file n'est pas vide.

## 3.6 Politique de stock concurrent

Deux appareils hors ligne peuvent vendre le même dernier article. On ne peut pas
l'empêcher ; on le rend visible.

1. **Vente en ligne** : stock insuffisant ⇒ vente refusée.
2. **Vente hors ligne synchronisée** sur un stock devenu insuffisant ⇒ *conflit*.
   Rien n'est écrit au serveur ; la vente reste conservée en entier.
3. Un responsable choisit, avec un commentaire obligatoire :
   - **Accepter** : la marchandise est bien sortie. La vente est enregistrée au
     nom du vendeur d'origine ; stock négatif tracé, à régulariser par inventaire.
   - **Relancer** : après réception de marchandise ou correction.
   - **Abandonner** : la vente n'a pas eu lieu. Si de l'argent a été reçu, il est
     rendu ou saisi en entrée de caisse.

La même procédure traite un prix ou un taux changé entre-temps, un produit
archivé, une date trop ancienne ou une caisse close.

Tant qu'un conflit n'est pas arbitré, la vente **n'apparaît pas** dans les
rapports ni dans la caisse du serveur. La clôture de caisse doit donc le montrer.

## 3.7 Règle de caisse

L'appareil enregistre la session de caisse ouverte dans chaque paiement hors
ligne, et **refuse la clôture** tant que ses propres opérations ne sont pas
synchronisées. Limite connue : la base ne voit pas la file d'un autre appareil ;
un responsable voit la date de dernière synchronisation de chaque appareil, et
une opération arrivée après clôture devient un conflit (`QP003`) que
l'arbitrage rattache à la caisse ouverte.

## 3.8 PWA

Déjà en place : manifeste, logo et page « Pas de connexion »
([7](07-application-installable.md)). Le reste de cette section décrit la
phase 11.

- Coquille de l'application et polices mises en cache à l'installation ; mises à
  jour proposées, jamais imposées au milieu d'une vente.
- Les réponses de l'API ne sont pas mises en cache par le Service Worker : les
  données hors ligne viennent uniquement de Dexie.
- Demande de stockage persistant (`navigator.storage.persist()`), avec
  avertissement s'il est refusé : vider les données du navigateur détruit une file
  non synchronisée. Un export de secours de la file est prévu.
- Évolution du schéma local par versions Dexie ; l'`outbox` n'est jamais purgée
  par une migration.
