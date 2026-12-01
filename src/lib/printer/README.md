# printer

Voir [docs/04-impression.md](../../../docs/04-impression.md).

| Fichier | Rôle |
| --- | --- |
| `receipt.ts` | mise en page d'un reçu depuis la copie figée de la facture |
| `escpos.ts` | commandes pour imprimante à tickets |
| `rawbt.ts` | envoi à l'application RawBT (POS Android) |
| `profile.ts` | réglages propres à l'appareil |
| `print.ts` | point d'entrée : `printReceipt(facture, réglages, mention)` |

Phase 6 : passer `receiptSchema.parse(invoice.snapshot)` à `printReceipt`.
