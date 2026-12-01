# 7. Application installable, apparence et chargements

## 7.1 Ce que « installer » veut dire ici

Le cahier des charges retient une **PWA** : une seule application, installée
depuis le navigateur, avec son logo, sa fenêtre et sa place parmi les autres
applications. La page `/installer` donne la marche à suivre.

| Appareil | Résultat | Condition |
| --- | --- | --- |
| Android avec services Google | application installée, visible dans la liste des applications | Chrome |
| Android sans services Google (certains POS) | risque d'obtenir un simple raccourci | à essayer sur le modèle |
| iPhone, iPad | icône sur l'écran d'accueil, ouverture en plein écran | Safari, geste manuel : Apple n'offre pas de bouton d'installation |
| Windows, Mac, Linux | application avec sa fenêtre et son icône | Chrome ou Edge ; Safari sur Mac : « Ajouter au Dock » |

**Il faut que l'application soit en ligne en HTTPS** pour l'installer sur un
téléphone. En local, seule l'installation sur l'ordinateur de développement
fonctionne.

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
