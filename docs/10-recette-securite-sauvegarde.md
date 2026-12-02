# 10. Recette, sécurité, sauvegarde et mise en service (phase 12)

Ce document est la liste de contrôle de la phase 12. Ce que le code prouve
(tests automatiques) est séparé de ce que **seule une personne avec un téléphone
et une vraie boutique peut vérifier**.

## 10.1 Déjà vérifié automatiquement (`npm run check`)

- Lint sans avertissement, types stricts, 181 tests unitaires, tests de la base
  (isolation entre entreprises, permissions par appel direct, stock, caisse,
  idempotence, synchronisation), build de production.
- `npm audit --omit=dev` : aucune vulnérabilité connue (2 décembre 2026).
- Aucune clé secrète dans le dépôt ; l'application refuse une clé `service_role` ou
  `sb_secret_…` au démarrage (testé). `.env*`, `.mcp.json` et les sauvegardes sont
  hors de GitHub.
- En-têtes de sécurité sur toutes les pages : politique de contenu (CSP : fichiers du
  site et de Supabase seulement, aucun cadre, aucun objet), `X-Frame-Options: DENY`,
  `nosniff`, HSTS, `Referrer-Policy`, `Permissions-Policy` (caméra, Bluetooth, USB
  réservés au site). Vérifié en local : la page de connexion s'affiche et s'anime sans
  violation de la politique.
- Limite connue : les scripts en ligne de Next.js obligent `script-src 'unsafe-inline'`.
  Un jeton par page (« nonce ») le retirerait ; à étudier si un audit externe l'exige.

## 10.2 Recette sur le vrai site (à faire par vous)

À faire avec un compte propriétaire, un caissier et un vendeur, sur un téléphone
Android et un ordinateur. Cochez, notez la date et l'écart éventuel.

| # | Scénario (cahier des charges §10) | Comment | Attendu |
| --- | --- | --- | --- |
| 1 | Vente comptant | Caisse > produit > espèces | Stock −1 une seule fois ; reçu ; ligne dans Ventes |
| 2 | Vente à crédit | Client + paiement incomplet | Créance visible dans Crédits ; stock −1 |
| 3 | Paiement partiel puis solde | Ventes > détail > règlement | Reste dû diminue ; solde à 0 |
| 4 | Achat réceptionné | Achats > nouveau > réceptionner | Stock +, dette fournisseur ; paiement la solde |
| 5 | Dépense multidevise | Dépenses en CDF puis USD | Deux totaux séparés, jamais additionnés |
| 6 | Transfert de stock | Stocks > transferts | Sortie, transit, réception ; totaux conservés |
| 7 | Hors connexion | Ouvrir la caisse en ligne, couper le réseau (mode avion), vendre | Bandeau « Hors ligne », reçu provisoire `A1-…`, vente en attente |
| 8 | Reconnexion | Rétablir le réseau | La vente part seule, une seule fois ; numéro définitif ; bandeau disparaît |
| 9 | Conflit de stock | Deux appareils vendent le dernier article hors ligne | L'un passe, l'autre en conflit dans Synchronisation ; un responsable arbitre |
| 10 | Impression 58 mm et 80 mm | Imprimante > ticket de test, puis vente réelle | Ticket lisible, accents corrects, coupe |
| 11 | Isolation | Deux entreprises : tenter d'ouvrir l'adresse d'une vente de l'autre | Introuvable |
| 12 | Permissions | Vendeur : ouvrir `/reports`, `/employees` | Redirigé ; aucun chiffre visible |
| 13 | Rapport journalier | Rapports > ventes par jour, comparer à la main | Chiffres identiques (CDF et USD séparés) |
| 14 | Clôture de caisse | Ouvrir, vendre, mouvement, clôturer | Écart expliqué ou nul |
| 15 | Reçu en PDF A4 | Ventes > détail > PDF | Mentions de l'entreprise, numéros, totaux justes |

Tant que ces 15 lignes ne sont pas toutes cochées, ne mettez pas la boutique en
production réelle.

## 10.3 Sécurité : à faire de votre côté

1. **Renouveler la clé secrète** `sb_secret_…` de l'ancien projet, collée en
   conversation : la supprimer ou la régénérer dans Supabase.
2. Supabase > Authentication > URL Configuration : mettre l'adresse du site
   (`https://quincaillerie-pro-uk73.vercel.app`) comme « Site URL » et dans les URL de
   redirection autorisées, **sans** autre adresse.
3. Activer l'authentification à deux facteurs sur les comptes Supabase, Vercel et
   GitHub (la base contient les données de vos clients).
4. Supabase > Authentication : définir une longueur minimale de mot de passe d'au
   moins 8 caractères et activer la protection contre les mots de passe divulgués.
5. Vercel : seules trois variables existent côté application
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`).
6. Limiter les propriétaires : un seul compte propriétaire par entreprise, des
   comptes personnels (jamais de compte partagé : l'auteur d'une vente est enregistré).

## 10.4 Sauvegarde et restauration

La base contient tout : ventes, stocks, caisses, comptes. **Une sauvegarde jamais
restaurée n'est pas une sauvegarde.**

### Ce que fait Supabase
Vérifiez dans Supabase > Database > Backups ce que votre offre garde (le plan gratuit
n'offre pas de sauvegarde quotidienne téléchargeable) et pendant combien de temps. Ne
vous reposez pas là-dessus seul si l'offre est limitée.

### Votre propre copie (recommandé : chaque semaine, et avant tout changement important)
1. Installer les outils clients PostgreSQL (pour `pg_dump`).
2. Supabase > Connect : copier l'adresse de connexion « Session pooler ».
3. Dans PowerShell, sans l'écrire dans un fichier :

```powershell
$env:SUPABASE_DB_URL = "postgresql://postgres.xxxx:MOT_DE_PASSE@…:5432/postgres"
npm run db:backup
```

4. Le fichier `backups/quincaillerie-….dump` contient toutes les données : copiez-le
   sur un disque ou un stockage **privé et chiffré**, jamais sur GitHub (le dossier
   `backups/` est ignoré par git).
5. Les **justificatifs de dépenses** (fichiers du stockage Supabase) ne font pas
   partie du `pg_dump` : à copier séparément (Storage > bucket des justificatifs).

### Tester la restauration (avant le lancement, puis chaque trimestre)
1. Créer un projet Supabase **vide** de test (jamais le projet réel).
2. Installer les migrations (`npm run db:bundle`, puis coller dans l'éditeur SQL), ou
   restaurer directement : `pg_restore --no-owner --dbname "<adresse du projet test>" fichier.dump`.
3. Relier une copie de l'application à ce projet de test et comparer : nombre de
   ventes, stock de 5 produits, solde d'une caisse, un reçu réimprimé.
4. Noter la date, la durée et les écarts ici : *aucune restauration testée à ce jour*.

## 10.5 Mise en service

Avant d'ouvrir à la première vraie boutique :
- Recette 10.2 entièrement cochée, sur le site déployé (pas en local).
- Sécurité 10.3 faite.
- Une sauvegarde faite **et** restaurée sur un projet de test (10.4).
- Taux de change saisi, boutiques et employés créés, stocks de départ comptés
  (Stocks > inventaire) et prix saisis.
- Imprimante testée sur le vrai matériel (largeur 58 ou 80 mm choisie dans Imprimante).
- Téléphones : application installée, caisse hors ligne ouverte une fois en ligne,
  stockage non vidé par le navigateur.
- Une personne désignée pour arbitrer les conflits de synchronisation chaque jour.

## 10.6 Ce qui reste hors de cette version

TVA (écartée au démarrage), export Excel `.xlsx` (écarté le 3 décembre 2026 : le CSV reste), envoi des
invitations par e-mail/WhatsApp, e-mail de validation d'inscription, import des stocks
de départ par fichier, règlement de crédit / dépense / client créés hors ligne
(prévus par le serveur, pas par les écrans), plusieurs boutiques par appareil hors
ligne, jeton (« nonce ») pour la politique de contenu.
