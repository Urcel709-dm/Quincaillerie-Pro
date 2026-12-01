# 4. Impression et documents

**Appareil cible, confirmé le 1er décembre 2026 : un POS Android.** La marque et
le modèle restent à fournir.

> Rien n'a encore été essayé sur un appareil réel. La page **Imprimante**
> (`/printer`) sert à cet essai.

## 4.1 Un seul document, plusieurs sorties

```
invoices.snapshot ──► mise en page (32 ou 48 colonnes) ─┬─► ESC/POS ──► RawBT ──► imprimante du POS
                                                        ├─► texte ────► impression du système
                  └─► modèle A4 (phase 7) ──────────────► PDF ───────► télécharger / partager
```

| Format | Largeur imprimable usuelle | Caractères |
| --- | --- | --- |
| 58 mm | environ 48 mm | 32 |
| 80 mm | environ 72 mm | 48 |
| A4 | PDF | — |

## 4.2 En place

| Élément | Fichier |
| --- | --- |
| Mise en page du reçu depuis la copie figée de la facture | `src/lib/printer/receipt.ts` |
| Commandes ESC/POS ; sans accents, CP858 ou UTF-8 | `src/lib/printer/escpos.ts` |
| Envoi à RawBT | `src/lib/printer/rawbt.ts` |
| Réglages par appareil | `src/lib/printer/profile.ts` |
| Page de réglage, aperçu et ticket de test | `/printer` |

Vérifié par des tests : largeur des lignes, montants jamais tronqués, caractères
de commande retirés des noms, et impression d'une facture réellement produite par
la base. Il reste à brancher l'impression sur les ventes (phase 6) :

```ts
printReceipt(receiptSchema.parse(invoice.snapshot), profile, 'RÉIMPRESSION');
```

## 4.3 Pourquoi une application passerelle

Un site web ne peut généralement pas parler à l'imprimante intégrée d'un POS, ni
à une imprimante en Bluetooth « classique ». L'application Android **RawBT** reçoit
les commandes d'une page web et les transmet à l'imprimante. Le format d'envoi
est repris du connecteur RawBT de la bibliothèque `escpos-php`.

| Voie | Avantage | Limite |
| --- | --- | --- |
| RawBT (retenue par défaut sur Android) | ne dépend pas d'une marque | application à installer ; compatibilité avec le POS à vérifier ; conditions de licence à lire |
| Impression du système | rien à installer si le POS a un service d'impression | boîte de dialogue à valider ; beaucoup de POS n'en ont pas |
| Petite application Android avec le kit du fabricant | impression directe | à développer pour **ce** modèle ; dernier recours |

## 4.4 Essai sur le POS

1. Mettre l'application en ligne (HTTPS) et l'ouvrir dans Chrome sur le POS.
2. Installer RawBT, y choisir l'imprimante, faire son impression d'essai.
3. Dans l'application : **Imprimante** → largeur → **Imprimer un ticket de test**.
4. Vérifier : largeur, accents (changer le réglage si besoin), montants, avance
   du papier.

Prérequis : Chrome 111 ou plus récent (la page Imprimante avertit si le
navigateur est trop ancien). L'application ne reçoit aucune confirmation
d'impression : **Réimprimer** devra rester à portée, et la vente est validée
indépendamment de l'impression.

## 4.5 Contenu du reçu

Entreprise (nom, adresse, téléphone, identifiants légaux) · boutique · numéro, et
numéro provisoire s'il y en a un · date · caissier · client · lignes (désignation,
quantité × prix, remise, total) · total dans la devise de la vente · paiements et
monnaie par devise · taux utilisé · reste à payer · pied de page.

À ajouter en phase 7 : échéance du crédit, mentions fiscales, logo sur le ticket.

## 4.6 A4, partage et exports

- Facture A4 et reçu 58 ou 80 mm en PDF, produits à partir de la copie figée :
  **en place**, avec tous les autres états de sortie ([7.6](07-application-installable.md)).
- Partage par la feuille de partage de l'appareil, sinon téléchargement.
- Excel : phase 10.
