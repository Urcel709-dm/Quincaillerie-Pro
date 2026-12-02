# 5. Décisions, tests et phasage

## 5.1 Décisions à confirmer

Les sept premières viennent du cahier des charges (§12). La colonne « retenu »
est la proposition sur laquelle la conception est bâtie.

**Validées le 1er décembre 2026 : les décisions 2, 3, 6, 8 et 11.** Les autres
restent à confirmer.

| # | Sujet | Retenu | Si vous choisissez autrement |
| --- | --- | --- | --- |
| 1 | Modèle commercial | Abonnement SaaS, activé à la main au départ | Table `subscriptions` prête ; facturation automatique à ajouter |
| 2 | Inscription ✅ | **Validation par un administrateur** avant activation : **en place** (migration 0010) | — |
| 3 | Appareils d'impression ✅ | **POS Android** ([4](04-impression.md)) ; ailleurs, impression du système | iPhone prioritaire : imprimante compatible AirPrint ou application native |
| 4 | Modèle du POS | **Marque et modèle à fournir** | Nécessaire pour terminer la phase 7 |
| 5 | Numérotation et mentions fiscales | Par boutique, `CODE-ANNÉE-000001` | Voir « TVA » ci-dessous |
| 6 | Stock hors ligne ✅ | Conflit arbitré par un responsable ([3.6](03-hors-connexion.md)) | « Toujours accepter » : plus simple, stock négatif plus fréquent |
| 7 | Sauvegarde et conservation | Sauvegarde quotidienne, export mensuel hors Supabase, 10 ans d'archivage | Durée légale à confirmer avec un comptable |
| 8 | Coût des ventes ✅ | Coût moyen pondéré par boutique | Dernier prix d'achat, ou premier entré premier sorti |
| 9 | Remise sans responsable | 10 % au maximum | Réglage |
| 10 | Tolérance d'arrondi | 50 FC / 0,01 $ | Réglage |
| 11 | Rôle vendeur ✅ | Prépare, n'encaisse pas | Cocher `payments.record` pour ce rôle |

### TVA : un manque du cahier des charges

Le document ne mentionne **ni TVA ni taxe**, et le schéma n'en contient pas. Si
les quincailleries visées y sont assujetties, ou soumises à une obligation de
facture normalisée, il faut le savoir **avant la phase 4** : cela ajoute des taux
par produit, des montants de taxe sur les ventes et les achats, des mentions sur
la facture, et peut-être un raccordement à un dispositif agréé. À faire confirmer
par un comptable ou l'administration fiscale.

## 5.2 Couverture des critères de réception

| Scénario (§10) | Règles en base | Application |
| --- | :-: | :-: |
| Vente comptant, une seule diminution | testé | à faire |
| Vente à crédit | testé | à faire |
| Paiement partiel | testé | à faire |
| Achat réceptionné | testé | à faire |
| Dépense multidevise | testé | à faire |
| Transfert de stock | testé | à faire |
| Hors connexion : vente conservée, état visible | — | phase 11 |
| Reconnexion sans doublon, conflits signalés | testé | phase 11 |
| Impression 58 / 80 mm | — | phase 7, sur matériel |
| Isolation multi-entreprise | testé | à refaire sur Supabase |
| Permissions par appel direct | testé | à refaire sur Supabase |
| Rapport journalier | testé | à faire |

### Ce que les tests actuels ne prouvent pas

- Ils tournent sur **PGlite**, un PostgreSQL en mémoire (version 19), avec une
  imitation minimale de l'authentification et du stockage Supabase. Les
  migrations doivent encore être exécutées sur un vrai projet Supabase.
- PGlite n'a qu'**une connexion** : les verrous prévus pour deux caisses
  simultanées ne sont pas éprouvés. Un test de concurrence sur un vrai serveur est
  nécessaire en phase 6.
- Aucune mesure de performance sur de gros volumes.

## 5.3 Stratégie de tests

| Niveau | Outil | Portée |
| --- | --- | --- |
| Base | `node --test` + PGlite (existant) | calculs, droits, transactions, synchronisation |
| Concurrence | scripts sur un Supabase de test | ventes et réceptions simultanées |
| Unitaire | Vitest | montants, mise en page ticket, file d'attente |
| Parcours | Playwright | connexion, vente, mode avion, reconnexion |
| Matériel | fiche de recette | appareils Android et imprimantes réels |

## 5.4 Phasage

Chaque phase est revue, testée et validée avant la suivante. Le schéma étant
déjà écrit, les phases 2 à 10 consistent à le **valider module par module**, à
l'ajuster, puis à construire les écrans.

| Phase | Travaux | Terminée quand |
| --- | --- | --- |
| 1 | Projet Next.js, conventions, structure, intégration continue | build et tests passent sur GitHub |
| 2 | Projet Supabase, migrations, authentification, profils ([8](08-supabase-et-connexion.md)) | tables installées, tests d'isolation rejoués sur Supabase, premier administrateur connecté |
| 3 | Entreprises, boutiques, membres, permissions | invitation de bout en bout |
| 4 | Produits, catégories, prix, import initial (Excel) *(ajout)* | catalogue réel chargé |
| 5 | Stocks, inventaires, mouvements, transferts | inventaire d'une boutique |
| 6 | Caisse de vente, paiements, ouverture et clôture | une journée de vente simulée, concurrence testée |
| 7 | Factures, PDF, impression thermique | reçus validés sur les imprimantes cibles |
| 8 | Clients, crédits, fournisseurs, achats | cycle achat → réception → paiement |
| 9 | Dépenses, multidevise | clôture CDF et USD sans écart inexpliqué |
| 10 | Rapports, tableau de bord, exports | chiffres rapprochés à la main |
| 11 | PWA, Dexie, synchronisation, conflits | journée en mode avion, deux appareils |
| 12 | Recette complète, sécurité, sauvegarde et restauration, déploiement | critères §10 signés |

Le mode hors connexion est déjà prévu : identifiants générés par l'appareil, clés
d'idempotence, fonctions communes en ligne et hors ligne. Les écrans devront dès
la phase 6 passer par la couche `services`, jamais appeler Supabase directement.

**Avancé à la demande, le 1er décembre 2026 :** une partie de la phase 7
(ticket, commandes d'impression, page de test, factures et reçus en PDF), de la
phase 10 (tous les états en PDF ; l'export Excel reste à faire) et de la phase 11
(application installable). Ces phases restent à terminer.

La phase 6 ouvre et clôture la caisse avant la phase 9 : une vente en espèces
exige une session ouverte.

**Phase 3 (2 décembre 2026), construit :** écrans `/branches` (créer, modifier,
fermer une boutique), `/employees` (inviter par lien, annuler une invitation,
changer rôle, accès et boutiques d'un membre), `/invitation/[token]` (accepter
après connexion ou inscription avec la même adresse) et `/settings` (matrice des
droits par rôle, réservée au propriétaire). Les écrans appellent la base par la
couche `services` ; les règles (un propriétaire toujours présent, aucun
changement de son propre accès, un gérant ne gère que caissiers et vendeurs de
ses boutiques) restent dans les fonctions SQL existantes, sans nouvelle migration.

Reste de la phase 3 : choix entre plusieurs entreprises (une personne n'en voit
qu'une, la première), adresse e-mail des membres dans la liste (elle n'est pas
lisible côté application), envoi automatique du lien par e-mail (il est copié ou
partagé à la main), réglages de l'entreprise (nom légal, RCCM, logo) et appareils.

**Phase 4 (2 décembre 2026), construite :** décision de l'utilisateur : **pas de
TVA** pour démarrer (aucun taux ni montant de taxe dans le catalogue). Écrans
`/categories` (créer, renommer, archiver), `/products` (liste avec recherche sur
nom, référence, code-barres et marque, filtre par catégorie, produits archivés,
pages de 40), `/products/new`, `/products/[id]` (fiche, prix de vente, prix
d'achat, unités de vente comme « carton de 100 », archivage et remise en
service) et `/products/import`. Sans nouvelle migration :

- les prix sont saisis à la main, jamais calculés ; modifier un prix exige
  `prices.edit` (la base le refuse sinon et garde l'historique) ;
- le prix d'achat vit dans une table à part, lisible avec `products.view_cost` ;
- rien ne se supprime : un produit ou une catégorie archivé disparaît des listes
  et des ventes, mais garde son historique ;
- l'import lit un **fichier CSV** (modèle téléchargeable, séparateur détecté,
  UTF-8 ou Windows-1252), montre un aperçu et les lignes à corriger avant d'envoyer,
  crée les catégories manquantes, **ajoute seulement** : un produit dont la
  référence ou le code-barres existe déjà est ignoré et compté, aucun n'est modifié.
  Au plus 1 000 lignes par import.

Reste de la phase 4 : lecture directe des fichiers Excel (.xlsx), qui demande
d'ajouter une bibliothèque (en attendant, « Enregistrer sous › CSV » dans Excel) ;
import des quantités en stock, prévu avec la phase 5.

**Phase 5 (2 décembre 2026), construite :** écrans `/inventory` (quantité par
boutique, recherche, filtre par catégorie, « stock bas » ; mouvement de stock,
seuil d'alerte et rayon par produit), `/inventory/movements` (historique
non modifiable, 50 par page), `/inventory/transfers` et `/inventory/transfers/[id]`
(brouillon, préparé, expédié, reçu ou annulé ; quantités reçues et motif si tout
n'est pas arrivé) et `/inventory/counts` avec `/inventory/counts/[id]` (comptage
produit par produit, validation qui enregistre les écarts). Sans nouvelle
migration : tout passe par les fonctions SQL existantes (`adjust_stock`,
`create_transfer`, `advance_transfer`, `start_stock_count`, `record_count_line`,
`validate_stock_count`), qui imposent droits, motifs et refus du stock négatif.

- Types de mouvement proposés à la main : stock de départ, entrée, sortie, perte,
  casse, correction en plus ou en moins. Vente, retour, achat et transferts
  viennent des autres écrans.
- Un stock négatif n'est possible qu'avec le droit `stock.allow_negative`, et la
  trace le signale.
- Une personne ne voit et n'utilise que les boutiques qui lui sont affectées :
  un transfert vers une boutique non affectée se fait donc par le propriétaire.
- Le filtre « stock bas » ignore la recherche et la catégorie.

Reste de la phase 5 : import des quantités de départ depuis un fichier,
annulation d'un inventaire ouvert (la base ne propose pas encore la fonction),
nom de la personne dans l'historique, essai de bout en bout sur le vrai site.

**Phase 6 (2 décembre 2026), construite, en ligne seulement :** écrans `/pos`
(recherche par nom, référence ou code-barres, Entrée ajoute le premier résultat ;
unités de vente ; panier ; remise ; paiements multiples en plusieurs modes et
devises ; monnaie à rendre ; vente à crédit avec client ; paniers mis en attente),
`/sales` et `/sales/[id]` (liste, détail, règlement d'un solde, annulation avec
remboursement), `/cash-register` (ouvrir, entrée ou sortie d'argent, clôturer
avec écart expliqué, dernières clôtures) et, dans `/settings`, la saisie des
**taux de change**. Sans nouvelle migration : tout passe par `create_sale`,
`record_sale_payment`, `return_sale`, `open_cash_session`, `record_cash_movement`,
`close_cash_session`.

- Le **prix n'est jamais calculé par l'application** : le catalogue le propose
  (converti au taux en vigueur si la devise diffère), la personne le voit, et un
  prix différent exige `sales.price_override` ; la base vérifie.
- Le total affiché est recalculé par la base, qui arrondit comme le client (testé).
- Une vente reçoit un identifiant et une clé d'idempotence **à l'ouverture du
  panier** : si la réponse se perd, renvoyer la même vente ne la double pas.
- Un paiement en espèces exige une caisse ouverte **dans la devise encaissée**.
- Un vendeur sans `payments.record` prépare le panier et le met en attente ; le
  caissier le reprend. Un panier repris garde ses prix : à revérifier.
- Pas de numérotation provisoire, ni de retour partiel, ni de création de client :
  ces éléments viennent avec les phases 8 et 11.

Reste de la phase 6 : essai d'une journée complète sur le vrai site, test de
concurrence de deux caisses sur un vrai serveur, retours partiels, remise par
ligne, impression du reçu (phase 7).

### Phase 7 : factures, PDF, impression

- `/invoices` liste les factures de la boutique (lecture de `invoices`, copie figée
  écrite par `create_sale`) ; chaque ligne ouvre la vente.
- Après une vente (`/pos`) et sur `/sales/[id]` : **Imprimer le ticket** (RawBT ou
  impression du système selon le réglage de l'appareil, `/printer`), **PDF A4**
  de la facture et **PDF du ticket** 58/80 mm. Réimpression marquée RÉIMPRESSION,
  facture annulée marquée ANNULÉE.
- La facture est une copie figée : un règlement enregistré après l'émission n'y
  figure pas (le détail de la vente, lui, est à jour).
- La vente est validée sans attendre l'impression ; aucune confirmation de sortie
  du papier n'est possible (RawBT ne la renvoie pas).
- À valider sur le vrai POS Android (marque et modèle encore inconnus) : largeur,
  accents (ASCII / CP858 / UTF-8), coupe du papier.
- Pas encore : échéance de crédit et mentions fiscales sur le ticket, logo.

### Phase 8 : clients, crédits, fournisseurs, achats

Aucune migration : lectures et écritures directes sur `customers` / `suppliers`
(RLS `customers.manage`, `suppliers.manage`), et RPC `create_purchase`,
`set_purchase_status`, `receive_purchase`, `record_supplier_payment`.

- `/customers` (+ `[id]`) : recherche, création, modification, archivage (rien ne se
  supprime), historique des ventes et montants dus par devise.
- `/credits` : ventes à solder, échéances les plus proches d'abord, « En retard »
  si l'échéance est passée (date de Kinshasa). Le règlement se fait sur la vente.
- `/suppliers` (+ `[id]`) : mêmes fonctions, achats du fournisseur et reste dû.
- `/purchases` (+ `new`, `[id]`) : achat en brouillon ou commandé, réception
  (partielle possible : le **stock n'augmente qu'ici** et le coût moyen pondéré
  est mis à jour), règlement total ou partiel (espèces = sortie de la caisse
  ouverte dans la devise payée), annulation tant que rien n'est payé.
- Le prix d'achat se saisit à deux décimales ; le total affiché avant création est
  une estimation, la base recalcule.

Reste : création d'un client depuis la caisse (`/pos`), retour d'achat au
fournisseur, impression d'un bon de commande, rappel automatique des échéances.

### Phase 9 : dépenses

Aucune migration : RPC `create_expense` / `cancel_expense`, catégories en écriture
directe (`settings.manage`), justificatifs dans le dossier privé
`expense-attachments` (migration 0008).

- `/expenses` : dépenses d'une boutique par mois et par catégorie, totaux par
  devise (jamais additionnées), PDF de la période affichée (500 lignes au plus).
- Création : catégorie, libellé, montant, devise, mode, date, justificatif
  facultatif. Une dépense en **espèces sort de la caisse ouverte dans la devise** ;
  sans caisse ouverte la base refuse.
- Annulation avec motif (jamais de suppression) ; la caisse est recréditée.
- Justificatif : image ou PDF, **4 Mo au plus** (limite des fonctions Vercel :
  4,5 Mo par requête). Envoyé sous `<entreprise>/<dépense>.<extension>`, extension
  déduite du type et non du nom ; supprimé si la dépense est refusée ; affiché par
  adresse signée d'une heure.
- Catégories : création, renommage, archivage par qui a `settings.manage`.
- `next.config.ts` : limite des actions serveur portée à 5 Mo (1 Mo par défaut).

Reste : dépenses récurrentes, caméra pour photographier le justificatif sur
mobile (le sélecteur de fichiers du navigateur le propose déjà), budget par
catégorie.

### Phase 10 : tableau de bord et rapports

Aucune migration : fonctions `report_summary` et `report_product_sales`, vues
`v_receivables`, `v_supplier_debts`, `v_low_stock`, `v_stock_value` (toutes sous RLS).
L'application **ne calcule aucun montant** : elle met en forme ce que la base renvoie.

- `/dashboard` : aujourd'hui et ce mois (ventes nettes, encaissé, vendu à crédit,
  dépenses), créances (dont en retard), dettes fournisseurs, produits en stock
  faible et liste à réapprovisionner, valeur du stock au coût moyen (visible
  seulement avec « voir les coûts »). Toutes les boutiques de la personne, francs et
  dollars **toujours séparés**. Sans le droit « rapports », les chiffres de vente
  sont masqués et le reste reste affiché.
- `/reports` : 10 états (ventes par jour/semaine/mois/année, produits les plus et
  les moins vendus, stock, stock faible, mouvements, achats, dettes fournisseurs,
  créances, dépenses), par boutique ou toutes. Même état à l'écran, en **PDF**
  (partage inclus) et en **CSV** (séparateur « ; », marque UTF-8 pour Excel,
  cellules commençant par `=`, `+`, `@` protégées contre l'exécution comme formule).
- Limites : 1 000 lignes par état ; mouvements sans nom d'auteur ; pas d'état
  « clôture de caisse » ici (il vit dans `/cash-register`). Les sommes du tableau
  de bord (créances, dettes) portent sur 2 000 lignes au plus.
- **Excel `.xlsx` : pas encore.** Il demande d'ajouter une bibliothèque ; le CSV
  couvre le besoin en attendant. À décider avec l'utilisateur.

### Phase 11 : hors connexion et synchronisation

Aucune migration : tout repose sur `register_device`, `sync_push`, `sync_pull` et
`resolve_sync_operation` (phase 1). Conception : [03-hors-connexion.md](03-hors-connexion.md).

- **Base locale (Dexie)** : catalogue de la boutique (produits, unités, stocks, clients,
  taux), file d'attente `outbox`, ventes locales (reçu), curseur. Aucun prix d'achat.
  Les lignes et le curseur s'écrivent dans une seule transaction ; la file n'est jamais
  vidée (ni par une mise à jour, ni par une déconnexion). Demande de stockage
  persistant au navigateur.
- **Moteur** (`src/lib/sync`) : fonctions pures testées sans navigateur — lots de
  200 dans l'ordre de création, panne de réseau = rien ne bouge (pas de tentative
  comptée), réponse manquante = reste en attente (jamais « synchronisée » sans preuve),
  conflit/refus = conservé avec son motif, `retry` du serveur ne boucle pas, file
  par utilisateur (jamais envoyée avec la session d'un autre : contrôlé aussi côté serveur).
- **Vente hors ligne** : reçu provisoire (numéro = code de l'appareil + compteur,
  p. ex. `A1-000012`), imprimable comme un reçu normal ; l'identifiant de l'opération
  est celui de la vente, donc l'enregistrer deux fois ne la double pas. Le numéro
  définitif est attribué à l'envoi.
- **Deux chemins** : `/pos` (en ligne) bascule seul sur la copie locale si le réseau
  lâche en plein encaissement ; `/offline-pos` est une page sans donnée serveur,
  gardée par le service worker, qui s'ouvre sans réseau. L'appareil se prépare seul à
  la première ouverture en ligne (enregistrement, profil, catalogue) pour la première
  boutique de la personne ; `/sync` permet de le préparer pour une autre boutique
  (refusé tant que des opérations d'une autre boutique attendent).
- **Stock** affiché = stock reçu − ventes encore à envoyer (annoncé « estimé »).
- **`/sync`** : état de l'appareil, liste des opérations avec motif et **Relancer** ;
  les responsables (`sync.resolve`) arbitrent les conflits côté serveur
  (réessayer, accepter par dérogation, abandonner) avec un commentaire obligatoire.
  Bandeau permanent : hors ligne, en attente, en échec. La déconnexion prévient s'il
  reste des opérations.
- Service worker (`qp-shell-v2`) : fichiers `/_next/static/` en cache d'abord,
  `/offline-pos` réseau d'abord puis copie ; aucune API ni donnée en cache.
- **Limites connues** : seules les ventes (`sale.create`) sont gardées hors ligne par
  l'interface ; règlement de crédit, dépense et client hors ligne sont prévus par le
  serveur mais pas encore par les écrans. Une seule boutique par appareil à la fois.
  La caisse hors ligne ne vérifie pas la session de caisse (le serveur le fera à
  l'envoi). Les PDF chargés à la demande ne s'impriment hors ligne que s'ils ont déjà
  été ouverts en ligne. **Non essayé de bout en bout sur le vrai site** : le comportement
  sans réseau doit être vérifié sur un téléphone (ouvrir la caisse en ligne, couper
  le réseau, vendre, rétablir).

### Phase 12 : recette, sécurité, sauvegarde, mise en service

Détail et listes de contrôle : [10-recette-securite-sauvegarde.md](10-recette-securite-sauvegarde.md).

- Audit : `npm audit` sans vulnérabilité ; aucune clé secrète dans le dépôt ; page de
  connexion vérifiée sous la nouvelle politique de contenu.
- Ajouts : politique de contenu (CSP) dans `next.config.ts`, `npm run db:backup`
  (`pg_dump` en lecture seule, adresse de connexion lue dans le terminal, sauvegardes
  ignorées par git), documentation de recette (15 scénarios), sécurité, restauration.
- **Ce que je ne peux pas faire d'ici** : la recette sur téléphone, l'impression sur le
  matériel, le test de restauration sur un projet vide, le renouvellement de la clé
  secrète collée en conversation, les réglages Supabase (URL, 2FA, mots de passe).
  Ils sont listés avec leurs étapes ; la phase n'est **terminée** que lorsque vous les
  avez cochés.

## 5.5 Sauvegarde et restauration (voir le document 10)

Vérifier ce que l'offre Supabase retenue sauvegarde et combien de temps ; ajouter
un export programmé (`pg_dump`) conservé ailleurs ; **tester une restauration**
sur un projet vide avant le lancement, puis chaque trimestre.

## 5.6 Reste à concevoir ou à compléter

- TVA (voir 5.1, écartée pour le démarrage) ; facturation des abonnements ; assistance de la plateforme.
- Inscription soumise à validation (décision 2).
- Import des stocks de départ (le catalogue s'importe depuis la phase 4).
- Envoi des invitations par e-mail ou WhatsApp.
- Export Excel et PDF des rapports ; comparaison entre boutiques à l'écran.
