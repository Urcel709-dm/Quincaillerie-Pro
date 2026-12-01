# 4. Impression et documents

> Les capacités des navigateurs ci-dessous sont des hypothèses de conception à
> **vérifier sur les appareils et imprimantes retenus** avant la phase 7.

## 4.1 Un seul document, plusieurs sorties

```
invoices.snapshot ──► modèle de ticket (largeur en caractères) ─┬─► ESC/POS ──► transport
                                                                ├─► HTML ─────► impression système
                  └─► modèle A4 ───────────────────────────────────► PDF ──────► télécharger / partager
```

| Format | Largeur imprimable usuelle | Caractères (police A) |
| --- | --- | --- |
| 58 mm | environ 48 mm, 384 points | 32 |
| 80 mm | environ 72 mm, 576 points | 48 |
| A4 | PDF | — |

## 4.2 Transports, par ordre de mise en œuvre

| Transport | Android | Windows / macOS | iPhone | Remarque |
| --- | --- | --- | --- | --- |
| Impression système (secours universel) | oui | oui | oui | Passe par la boîte d'impression ; exige un pilote ou un service d'impression |
| Application passerelle (type RawBT) | oui | — | — | Piste la plus probable pour les petites imprimantes Bluetooth « classique » |
| Web Bluetooth | Chrome | Chrome / Edge | non | Seulement les imprimantes **Bluetooth Low Energy** |
| Web Serial | à vérifier | Chrome / Edge | non | USB-série ou port Bluetooth jumelé |
| WebUSB | Chrome | selon le pilote | non | Sous Windows, le pilote installé peut bloquer l'accès |

Point d'attention majeur : beaucoup d'imprimantes thermiques bon marché
n'utilisent que le Bluetooth classique, qu'un site web ne peut généralement pas
atteindre directement. **Choisir les modèles avant de développer.**

## 4.3 Interface du module

```ts
interface ReceiptPrinter {
  id: 'system' | 'rawbt' | 'bluetooth' | 'serial' | 'usb';
  isAvailable(): Promise<boolean>;
  print(doc: ReceiptDocument, options: PrinterProfile): Promise<void>;
}

type PrinterProfile = {
  width: 58 | 80;
  columns: number;          // 32 / 48, ajustable
  codePage: number | null;  // null : texte sans accents
  cut: boolean;             // coupe si l'imprimante la gère
  feedLines: number;
};
```

Le profil est réglé **par appareil**, avec un bouton « Imprimer une page de test »
qui montre accents, largeur, marges et coupe.

- Accents : table de caractères Western Europe (type CP858) quand l'imprimante la
  propose ; sinon translittération (« é » → « e ») pour rester lisible.
- Une imprimante ne confirme pas toujours le succès : l'écran garde **Réimprimer**
  à portée, et la vente est validée indépendamment de l'impression.

## 4.4 Contenu du reçu

En-tête entreprise (nom, adresse, téléphone, identifiants légaux) · boutique ·
numéro (ou provisoire, avec la mention « en attente de synchronisation ») · date
· caissier · client · lignes (désignation, quantité × prix, total) · remise ·
total dans la devise de vente · paiements et monnaie par devise · taux utilisé ·
solde dû et échéance · pied de page configurable.

## 4.5 A4, partage et exports

- Facture A4 en PDF, produite à partir de la copie figée.
- Partage par la feuille de partage du téléphone (WhatsApp, e-mail…) lorsque le
  navigateur le permet, sinon téléchargement.
- Rapports : PDF, Excel (`.xlsx`) et impression, avec une colonne ou une section
  par devise.
