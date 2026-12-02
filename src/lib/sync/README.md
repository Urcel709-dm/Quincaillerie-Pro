# sync

File d'attente, envoi (`sync_push`), réception (`sync_pull`) et états des opérations,
d'après [docs/03-hors-connexion.md](../../../docs/03-hors-connexion.md).

- `model.ts` : types, états, numéro provisoire, délais, stock estimé (fonctions pures).
- `engine.ts` : `pushOutbox` et `pullChanges`, indépendants de Dexie et du réseau.
