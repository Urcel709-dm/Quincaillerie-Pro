# 9. Déploiement sur Vercel

## 9.1 Avant de commencer

| À vérifier | Comment |
| --- | --- |
| Le code est sur GitHub et les vérifications passent | onglet *Actions* du dépôt |
| La base est à jour | `npm run check:supabase`, puis `supabase/verify.sql` ([8](08-supabase-et-connexion.md)) |
| Aucun secret dans le code | `.env.local` est ignoré par Git ; la clé secrète n'est utilisée nulle part |

L'application est compatible avec Vercel sans fichier `vercel.json` : Next.js est
détecté automatiquement, la commande de compilation est `npm run build`.

## 9.2 Importer le projet

1. [vercel.com/new](https://vercel.com/new), puis importer **un seul** dépôt :
   `Urcel709/Quincaillerie-Pro`. L'adresse e-mail des commits est celle du compte
   `Urcel709` ; Vercel refuse un auteur qui n'est pas lié au compte GitHub connecté.
2. Framework : *Next.js*. Dossier racine : `./`. Ne rien changer d'autre.
3. **Avant de cliquer sur Deploy**, saisir les variables ci-dessous.

## 9.3 Variables d'environnement

*Project Settings → Environment Variables.* Les valeurs sont celles de `.env.local`.

| Nom | Valeur | Environnements |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | adresse du projet (`https://….supabase.co`) | Production, Preview, Development |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clé **publique** (`sb_publishable_…`) | Production, Preview, Development |
| `NEXT_PUBLIC_SITE_URL` | adresse du site en production (`https://…`) | Production |

- **Aucune autre variable.** Jamais la clé secrète (`sb_secret_…`, `service_role`) : l'application la refuse, et Vercel
  n'en a pas besoin.
- Ces valeurs sont **intégrées à la compilation** : après tout changement, redéployer.
- Si l'adresse du site change (nom de domaine), modifier `NEXT_PUBLIC_SITE_URL` **et** les adresses autorisées de
  Supabase (9.4), puis redéployer.

## 9.4 Réglages à faire dans Supabase

*Authentication → URL Configuration* :

| Réglage | Valeur |
| --- | --- |
| Site URL | l'adresse du site en production |
| Redirect URLs | `https://<site>/**`, `http://localhost:3000/**` et, pour les aperçus, `https://*-<votre-équipe>.vercel.app/**` |

Sans cela, les liens reçus par e-mail (confirmation, mot de passe oublié) renvoient une erreur.

## 9.5 Réglages à faire dans Vercel

| Réglage | Valeur conseillée | Pourquoi |
| --- | --- | --- |
| *Settings → General → Node.js Version* | 24.x (ou 22.x) | `.nvmrc` (26) n'est pas lu par Vercel ; `engines` accepte 22.12 et plus |
| *Settings → Functions → Function Region* | la plus proche de la région du projet Supabase | rapidité des échanges avec la base |
| *Settings → Deployment Protection* | protection des aperçus activée | un aperçu utilise la **même** base que la production |

## 9.6 Après le déploiement

1. Ouvrir `/login` : le formulaire s'affiche sans message « connexion non configurée ».
2. `/manifest.webmanifest` et `/sw.js` répondent ; la fenêtre d'installation apparaît.
3. Demander une inscription, la valider avec le compte administrateur, se connecter.
4. Sur téléphone et sur le POS : installer l'application et imprimer le ticket de test
   ([4](04-impression.md), [7](07-application-installable.md)).

## 9.7 Retour en arrière

*Deployments → ⋯ → Promote to Production* sur la version précédente : immédiat, sans
toucher à la base. Une migration de base de données ne se défait pas ainsi : on écrit
une nouvelle migration corrective.

## 9.8 Reste à décider

- **Un projet Supabase séparé pour les essais.** Aujourd'hui, un aperçu Vercel (une
  branche, une demande de fusion) écrit dans la base de production. Dès qu'il y a de vraies
  données, créer un second projet et le réserver aux environnements *Preview* et *Development*.
- Nom de domaine propre.
- Service d'envoi d'e-mails dédié ([8.5](08-supabase-et-connexion.md)).
