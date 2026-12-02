# offline

Base locale Dexie (IndexedDB), lignes du catalogue et vente gardée sur l'appareil,
d'après [docs/03-hors-connexion.md](../../../docs/03-hors-connexion.md).

- `db.ts` : schéma, file d'attente, curseur, recherche locale (navigateur seulement).
- `rows.ts` : lignes de `sync_pull` → lignes locales (pur).
- `local-sale.ts` : charge `sale.create` et reçu provisoire (pur).
- `sync-client.ts` : colle entre la base locale, le moteur et `src/services/sync.ts`.
