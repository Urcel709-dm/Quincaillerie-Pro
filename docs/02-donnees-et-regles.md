# 2. Modèle de données et règles de gestion

Le schéma exécutable fait foi : [`supabase/migrations`](../supabase/migrations).

## 2.1 Les tables (49)

| Domaine | Tables | Écriture |
| --- | --- | --- |
| Identité | `profiles`, `platform_admins`, `registration_requests` | profil par son titulaire ; demandes par fonctions |
| Entreprise | `organizations`, `branches`, `app_settings`, `subscriptions` | directe, sous permission |
| Accès | `organization_members`, `member_branches`, `permissions`, `default_role_permissions`, `role_permissions`, `invitations` | fonctions |
| Catalogue | `categories`, `products`, `product_units`, `product_costs` | directe, sous permission |
| Historique des prix | `product_price_history` | automatique |
| Stock | `branch_products`, `branch_product_costs`, `inventory_movements`, `stock_counts`, `stock_count_items`, `stock_transfers`, `stock_transfer_items` | fonctions (seuils et prix locaux : directs) |
| Tiers, devises | `customers`, `suppliers`, `exchange_rates` | directe, sous permission |
| Ventes | `sales`, `sale_items`, `sale_item_costs`, `payments`, `sale_returns`, `sale_return_items`, `invoices`, `document_counters` | fonctions |
| Paniers préparés | `sale_drafts` | directe |
| Caisse | `cash_sessions`, `cash_transactions` | fonctions |
| Achats | `purchases`, `purchase_items`, `supplier_payments` | fonctions |
| Dépenses | `expense_categories`, `expenses` | fonctions (catégories : directes) |
| Synchronisation | `device_registrations`, `sync_operations`, `change_log`, `idempotency_keys` | fonctions |
| Audit | `audit_logs` | automatique, ajout seul |

`payments` porte les paiements des ventes ; `sync_operations` porte la file côté
serveur. Les tables ajoutées au périmètre du cahier des charges sont celles qui
séparent les coûts, tracent les retours, les inventaires et les invitations, et
assurent l'idempotence.

## 2.2 Relations principales

```
organizations ─┬─ branches ─┬─ branch_products ──── products ─┬─ product_costs
               │            ├─ inventory_movements            └─ product_units
               │            ├─ sales ─┬─ sale_items ── sale_item_costs
               │            │         ├─ payments ──── cash_sessions ── cash_transactions
               │            │         ├─ sale_returns ── sale_return_items
               │            │         └─ invoices (copie figée)
               │            ├─ purchases ─┬─ purchase_items
               │            │             └─ supplier_payments
               │            ├─ expenses
               │            └─ stock_transfers (source → destination)
               ├─ organization_members ── member_branches
               └─ customers · suppliers · categories · exchange_rates
```

## 2.3 Argent et devises

- Montants en `NUMERIC(18,2)`, coûts unitaires et prix d'achat en `NUMERIC(18,4)`,
  quantités en `NUMERIC(14,3)`. Jamais de flottant.
- Un **taux** = nombre de CDF pour 1 USD. Il est saisi à la main et ne se modifie
  jamais : on en saisit un nouveau.
- Une vente a **une** devise. Chaque paiement garde sa devise, son montant, le
  taux et le montant converti.
- **Monnaie rendue** : écriture distincte, dans la devise réellement rendue. Un
  client peut payer en dollars et recevoir des francs.
- **Écart d'arrondi** : jusqu'à 50 FC ou 0,01 $ (réglable), la vente est soldée
  et l'écart est enregistré dans `rounding_adjustment`.
- Les rapports donnent **une ligne par devise**. Un total consolidé n'est possible
  qu'avec un taux choisi et affiché à l'écran.

## 2.4 Prix

- Les prix sont saisis à la main. Le système ne les modifie jamais.
- Si le produit est tarifé dans une autre devise que la vente, l'écran **propose**
  la conversion au taux du jour ; l'utilisateur valide le montant.
- La base refuse un prix différent du catalogue sans `sales.price_override`.
- Ordre de priorité : unité de vente, puis prix de la boutique, puis prix produit.
- Une ligne vendue conserve nom, référence, unité, quantité, prix, prix catalogue
  et coût du moment.

## 2.5 Stock

- `branch_products.quantity` est un cache ; la vérité est le journal
  `inventory_movements`. Une seule fonction (`app.move_stock`) écrit les deux,
  avec verrou sur la ligne.
- Stock négatif interdit. Dérogation : permission dédiée, mouvement marqué
  `negative_override` et inscrit à l'audit.
- **Inventaire** : on applique l'écart constaté au moment du comptage, donc les
  ventes faites avant la validation restent prises en compte.
- **Transfert** : brouillon → préparé → expédié (source débitée) → reçu
  (destination créditée). Un manque à la réception exige un motif. Entre
  expédition et réception la marchandise est « en route ».

## 2.6 Coût et bénéfice

```
Bénéfice brut      = ventes nettes − coût des marchandises vendues
Bénéfice net estimé = bénéfice brut − dépenses
```

Méthode retenue : *coût moyen pondéré par boutique*, recalculé à
chaque réception et à chaque arrivée de transfert, à partir des prix d'achat
saisis. À défaut de réception, le prix d'achat de la fiche est utilisé. Une ligne
sans coût connu est comptée dans `lines_without_cost` : le bénéfice affiché est
alors signalé comme incomplet.

## 2.7 Ventes, crédits, retours

```
solde dû = total − retours − net payé          (jamais négatif)
```

- Vente à crédit : client obligatoire. La créance n'est pas un encaissement.
- Chaque règlement est une ligne de `payments`.
- **Retour et annulation** : même mécanisme (`sale_returns`). Le stock revient,
  le trop-payé est remboursé, la facture est marquée annulée mais conservée. Un
  article abîmé rentre puis sort en « endommagé ».
- Les rapports comptent une contrepassation **à sa date**, sans réécrire le passé.

## 2.8 Factures

Numéro unique par boutique : `CODE-ANNÉE-000001`. La facture stocke une copie
complète (entreprise, boutique, client, caissier, lignes, paiements) ; réimprimer
reproduit l'original même si les fiches ont changé. L'impression d'un doublon
porte la mention « Réimpression ».

Hors connexion, le reçu porte un numéro provisoire `A1-0001` (code de
l'appareil) ; le numéro officiel est attribué à la synchronisation et les deux
restent liés.

La numérotation verrouille le compteur de la boutique pendant la vente : les
validations d'une même boutique se suivent. C'est le prix d'une suite sans trou,
sans effet perceptible à l'échelle d'un comptoir.

## 2.9 Interface de programmation

Appel : `supabase.rpc('nom', …)`. Les fonctions `p jsonb` reçoivent un objet.

| Fonction | Objet principal | Idempotence |
| --- | --- | --- |
| `platform_pending_registrations`, `platform_review_registration` | validation d'une inscription : crée l'entreprise | état |
| `my_access` | profil, droits et boutiques de la personne connectée | lecture |
| `invite_member`, `accept_invitation`, `update_member`, `set_role_permission` | accès | jeton à usage unique |
| `register_device`, `revoke_device` | appareils | par identifiant |
| `create_sale` | `branch_id, sale_id, currency, items[], payments[], discount, customer_id, due_date` | clé |
| `record_sale_payment` | `sale_id, payments[]` | clé |
| `return_sale` | `sale_id, kind, reason, items[], refunds[]` | clé |
| `open_cash_session`, `record_cash_movement`, `close_cash_session` | caisse | identifiant, clé, état |
| `create_purchase`, `set_purchase_status`, `receive_purchase`, `record_supplier_payment` | achats | clé, état |
| `create_expense`, `cancel_expense` | dépenses | clé, état |
| `adjust_stock` | mouvement manuel | clé |
| `start_stock_count`, `record_count_line`, `validate_stock_count` | inventaire | état |
| `create_transfer`, `advance_transfer` | transferts | clé, état |
| `sync_push`, `sync_pull`, `resolve_sync_operation` | hors connexion | `op_id`, curseur |
| `report_summary`, `report_product_sales` | rapports | lecture |
| `platform_overview`, `platform_set_organization_status` | plateforme | lecture, état |

Une clé d'idempotence renvoyée à l'identique rend le premier résultat avec
`duplicate: true`. Réutilisée avec un contenu différent, elle est refusée.

### Codes d'erreur

| Code | Sens | À l'écran |
| --- | --- | --- |
| `42501` | Action non autorisée | « Vous n'avez pas ce droit » |
| `QP001` | Stock insuffisant | quantité disponible, dérogation si permise |
| `QP002` | Prix différent du catalogue | demander un responsable |
| `QP003` | Caisse non ouverte ou ambiguë | ouvrir ou choisir la caisse |
| `QP004` | Clé d'idempotence réutilisée | erreur technique, à journaliser |
| `QP005` | Date hors limites | conflit à arbitrer |
| `QP006` | Taux absent ou périmé | saisir le taux |
| `QP007` | Produit indisponible | retirer l'article |
| `QP008` | Client requis pour le crédit | choisir un client |
| `QP009` | Montant ou quantité incohérent | corriger la saisie |
| `QP010` | État incompatible | rafraîchir l'écran |

## 2.10 Réglages (`app_settings`)

| Clé | Défaut |
| --- | --- |
| `sales.max_discount_percent` | 10 |
| `money.tolerance.CDF` | 50 |
| `money.tolerance.USD` | 0.01 |
| `sync.max_age_days` | 30 |
