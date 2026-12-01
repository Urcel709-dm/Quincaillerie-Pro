# 7. Application installable, apparence, chargements et PDF

## 7.1 Installer l'application

Le cahier des charges retient une **PWA** : une seule application, installée
depuis le navigateur, avec son logo, sa fenêtre et sa place parmi les autres
applications.

**Dès la première ouverture dans un navigateur, une fenêtre propose
l'installation.** Elle ne bloque pas l'écran. « Plus tard » la cache pour une
journée ; le bouton « Installer l'application » (accueil, menu) la rappelle à
tout moment. Elle disparaît une fois l'application installée ou ouverte comme
application.

| Appareil | Ce que fait la fenêtre |
| --- | --- |
| Android (Chrome, Edge, Samsung Internet), ordinateur (Chrome, Edge) | bouton **Installer** : un toucher ouvre la fenêtre d'installation du navigateur |
| Navigateur intégré à une autre application (Facebook, WhatsApp…) | bouton **Ouvrir dans Chrome** |
| iPhone, iPad | rappel du geste « Partager → Sur l'écran d'accueil » |
| Mac (Safari) | rappel « Fichier → Ajouter au Dock » |
| Firefox | invite à ouvrir l'adresse dans Chrome ou Edge |

### Limites imposées par les navigateurs

- **Un site ne peut pas installer seul.** Le navigateur exige un toucher de
  l'utilisateur, et c'est lui qui affiche la confirmation finale.
- **Chrome attend un premier toucher et environ 30 secondes sur la page** avant
  d'autoriser le bouton (règle documentée sur
  [web.dev](https://web.dev/articles/install-criteria)). La fenêtre s'affiche donc
  tout de suite, indique « Préparation de l'installation… » puis active le bouton.
  Après une minute sans autorisation, elle donne le chemin du menu du navigateur.
- **Apple ne permet aucun bouton d'installation** sur iPhone : le geste manuel est
  obligatoire.
- Il faut que l'application soit **en ligne en HTTPS**.

### Ce que l'on obtient

| Appareil | Résultat |
| --- | --- |
| Android avec services Google | application installée, visible dans la liste des applications |
| Android sans services Google (certains POS) | risque d'obtenir un simple raccourci : à essayer sur le modèle |
| iPhone, iPad | icône sur l'écran d'accueil, ouverture en plein écran |
| Windows, Mac, Linux | application avec sa fenêtre et son icône |

### Ce qui n'est pas fourni

Aucun fichier `.apk`, `.ipa` ou `.exe`, et aucune présence sur les magasins
d'applications.

| Cible | Il faudrait |
| --- | --- |
| APK Android | outils de compilation Android et l'adresse en ligne ; Google Play demande un compte développeur payant |
| App Store (iPhone) | un compte développeur Apple payant, un Mac et la validation d'Apple |
| Installateur Windows ou Mac | une enveloppe (Tauri, Electron) et une signature du programme |

## 7.2 Logo

Un écrou dont la queue forme un « Q ». Le dessin est dans
`scripts/generate-icons.mjs` ; `npm run icons` refait toutes les icônes. Pour un
logo fourni par l'entreprise, remplacer ce dessin puis relancer la commande.

## 7.3 Hors connexion

À ce stade, le service worker (`public/sw.js`) affiche seulement la page « Pas de
connexion ». Il ne met en cache aucune page ni donnée. Vendre hors connexion
reste prévu en phase 11. Après modification de `public/offline.html` ou de son
icône, changer le nom du cache dans `sw.js`.

## 7.4 Mode clair et sombre

Par défaut, l'application suit le réglage de l'appareil. Le bouton à trois
positions (automatique, clair, sombre) permet de choisir ; le choix est gardé sur
l'appareil et appliqué avant le premier affichage.

Les couleurs sombres figurent deux fois dans `globals.css` (réglage de l'appareil
et choix manuel) ; un test vérifie qu'elles restent identiques.

## 7.5 Montrer les chargements

| Situation | Composant |
| --- | --- |
| Changement de page lent | `AppLink` : barre en haut de l'écran |
| Page ou zone en attente | `Loading` |
| Action déclenchée par un bouton | `useAction` + `<Button pending>` |

Toute nouvelle action qui peut prendre du temps utilise `useAction` : le bouton
montre qu'elle est en cours, un second clic est ignoré et l'erreur est affichée
en français.

## 7.6 Documents PDF

Tous les états de sortie s'enregistrent en PDF **depuis l'application, sans
serveur et sans connexion** (bibliothèques jsPDF et jsPDF-AutoTable, chargées au
premier clic). Un second bouton, **Partager**, apparaît sur les appareils qui
savent transmettre un fichier à une autre application (WhatsApp, e-mail…).

| Document | Source des lignes | Format |
| --- | --- | --- |
| Facture | copie figée de la facture | A4 |
| Reçu de caisse | copie figée de la facture | rouleau 58 ou 80 mm |
| Rapports journalier, hebdomadaire, mensuel, annuel | `report_summary` | A4 |
| Produits les plus et les moins vendus | `report_product_sales` | A4 |
| État du stock, produits en stock faible | `branch_products` | A4 |
| Mouvements de stock | `inventory_movements` | A4 paysage |
| Achats, dettes fournisseurs | `purchases`, `v_supplier_debts` | A4, A4 paysage |
| Créances clients | `v_receivables` | A4 paysage |
| Dépenses | `expenses` | A4 |
| Clôture de caisse | `cash_sessions`, `cash_transactions` | A4 |

Règles : en-tête de l'entreprise, période, mention (« exemple », « annulée »,
« réimpression »), numéro de page, date d'édition ; **totaux séparés par devise**,
jamais additionnés ; montants calculés en centimes entiers. Un test fabrique
chaque document avec les lignes réellement renvoyées par la base.

Aujourd'hui, les écrans **Rapports** et **Factures** proposent un exemplaire de
chaque document avec des données fictives. Chaque écran réel (phases 6 à 10)
branchera son bouton sur ses propres données.

L'export Excel prévu au cahier des charges reste à faire (phase 10).
