# services

Un module par domaine (ventes, achats, caisse…). Les écrans ne parlent qu'aux
services : à partir de la phase 11, c'est ici que se décidera « en ligne » ou
« file d'attente locale ». Une règle ESLint interdit d'importer Supabase depuis
`app/` et `components/`.

Premier service attendu : authentification (phase 2).
