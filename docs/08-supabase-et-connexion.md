# 8. Supabase, connexion et inscriptions (phase 2)

## 8.1 Comment une entreprise est créée

```
Inscription ─► compte « en attente » + demande ─► l'administrateur valide ─► compte actif,
(formulaire)                                      (/platform-admin)           entreprise,
                                                                              boutique « PRINC »,
                                                                              propriétaire
                                       └─► ou refuse, avec un motif lu par la personne
```

- Personne ne crée d'entreprise seule : la fonction qui la crée n'est appelable que
  par la validation d'une inscription (testé).
- Un **employé invité** est actif d'emblée, sans demande : l'invitation et son jeton
  à usage unique tiennent lieu de validation.
- En attente ou refusée, une personne ne voit aucune donnée. Elle se connecte pour
  suivre l'état de sa demande (page `/pending`).
- **Pas encore de message automatique** à la validation : la personne doit revenir
  sur la page. L'envoi d'un e-mail viendra avec un service d'envoi dédié (8.5).

## 8.2 Mettre en place le projet Supabase

Le projet est relié à l'application par `.env.local` (jamais envoyé sur GitHub) :

| Variable | Valeur |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | adresse du projet (`https://….supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clé **publique** (`sb_publishable_…`) |
| `NEXT_PUBLIC_SITE_URL` | adresse du site (`http://localhost:3000` en local) |

La clé secrète (`sb_secret_…`, `service_role`) n'a aucune place dans l'application.

### Étape 1 : installer les migrations manquantes

**D'abord, regarder l'état de la base** (lecture seule) :

```
npm run check:supabase
```

puis, dans Supabase (**SQL Editor**), coller le contenu de `supabase/verify.sql`. Ces deux
contrôles disent quelles migrations sont installées, si le RLS est partout activé et si
la clé publique ne lit rien.

**Ensuite, selon le cas :**

| Cas | Commande | Fichier à coller |
| --- | --- | --- |
| Projet **vierge** | `npm run db:bundle` | `supabase/bundle.sql` : les 10 migrations |
| Projet qui contient **déjà** les migrations 0001 à 0009 | `npm run db:bundle -- 0010` | `supabase/bundle.sql` : la 0010 seule |

Dans Supabase : **SQL Editor → New query →** coller **→ Run**. La dernière ligne doit
afficher « 0 table(s) sans RLS ».

- Une migration **ne se rejoue jamais** : sur une base qui la contient déjà, elle s'arrête
  sur « existe déjà ». Toute évolution est une nouvelle migration (`0011_…`).
- La 0010 **supprime une fonction** (`public.create_organization`, sans donnée) et change
  le type d'une colonne ; elle ne supprime aucune table ni aucune ligne. Son en-tête le
  détaille : à valider avant de la lancer.

### Étape 2 : réglages d'authentification

Dans **Authentication** :

| Réglage | Valeur conseillée |
| --- | --- |
| URL Configuration → Site URL | l'adresse du site en ligne (ou `http://localhost:3000` pour essayer) |
| URL Configuration → Redirect URLs | `http://localhost:3000/**` et l'adresse du site en ligne suivie de `/**` |
| Sign In / Providers → Email → Minimum password length | 8 |
| Sign In / Providers → Email → Confirm email | voir 8.5 |

### Étape 3 : le premier administrateur de la plateforme

1. Dans l'application, **Demander une inscription** avec votre adresse.
2. Dans l'éditeur SQL (remplacer l'adresse) :

```sql
insert into public.platform_admins (user_id)
select id from auth.users where email = 'vous@exemple.com';
```

3. Connectez-vous : vous arrivez sur **Administration de la plateforme**, où vos propres
   demandes d'inscription (et celles des autres) attendent. Valider la vôtre crée
   votre entreprise d'essai.

## 8.3 Ce qui est contrôlé, et où

| Contrôle | Où |
| --- | --- |
| Écrans réservés aux personnes connectées | `src/proxy.ts` (jeton vérifié par signature) |
| Entreprise active exigée pour les écrans de gestion | `(shop)/layout.tsx` |
| Menu selon les droits | fonction `my_access` de la base |
| **Toute donnée et toute action** | la base : droits SQL, RLS, fonctions |

Le proxy et le menu ne sont qu'un confort ; supprimer l'un ou l'autre ne donnerait
accès à rien.

## 8.4 Messages et sécurité des formulaires

- Une adresse inconnue et un mauvais mot de passe donnent le même message.
- La demande de nouveau mot de passe répond toujours de la même façon.
- Les adresses de retour (`?next=`) sont limitées à des chemins du site.
- Mot de passe : 8 à 72 octets, avec bouton « afficher ».
- Les formulaires montrent l'attente (bouton bloqué) et les erreurs par champ.

## 8.5 À décider : la confirmation d'adresse e-mail

Le service d'envoi de courriels intégré à Supabase est **très limité** (quelques
messages par heure) et sert à la confirmation d'adresse et au mot de passe oublié.

| Choix | Effet |
| --- | --- |
| Confirmation **activée** (état actuel du projet) | l'adresse est vérifiée ; au-delà de quelques inscriptions par heure, les messages n'arrivent plus |
| Confirmation **désactivée** | aucune limite à l'inscription ; l'adresse n'est pas vérifiée, mais l'administrateur valide chaque entreprise à la main |
| Service d'envoi dédié (Resend, Brevo…) | résout la limite, et permet les messages de validation ; demande un compte et un domaine |

Recommandation : désactiver la confirmation pour la phase de démarrage, puis brancher
un service d'envoi avant l'ouverture au public.

## 8.6 Reste à faire

- Anti-abus à l'inscription (captcha) avant l'ouverture au public.
- Message de validation par e-mail.
- Choix entre plusieurs entreprises (reste de la phase 3).
- Envoi du lien d'invitation par e-mail : le lien se copie ou se partage à la main
  (écran `/employees`, fait en phase 3).
- Test de bout en bout contre le vrai projet, après l'étape 1.
