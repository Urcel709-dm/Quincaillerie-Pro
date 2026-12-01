// La facture produite par la base doit pouvoir être imprimée telle quelle.
import { describe, expect, it } from 'vitest';
import { layoutReceipt, receiptSchema, toPlainText } from '@/lib/printer/receipt';
import { cashSale, createDatabase, seedShop } from '../db/harness.mjs';

describe('contrat facture ↔ impression', () => {
  it('imprime la copie figée d’une vraie vente à crédit partiel', async () => {
    const h = await createDatabase();
    const shop = await seedShop(h, 'p');
    await h.rpc(shop.cashier, 'open_cash_session', shop.B, 'CDF', 0);
    const sale = cashSale(shop, 2, { customer_id: shop.customer, payments: [{ amount: 20000, currency: 'CDF' }] });
    await h.rpc(shop.cashier, 'create_sale', sale);
    const [row] = await h.admin<{ snapshot: unknown }>('select snapshot from invoices where sale_id = $1', [sale.sale_id]);

    const receipt = receiptSchema.parse(row?.snapshot);
    const out = toPlainText(layoutReceipt(receipt, { columns: 32 }), 32);
    for (const piece of ['Ciment 50 kg', '2 x 30 000', 'TOTAL FC', '60 000', 'Espèces FC', '20 000',
      'RESTE À PAYER FC', '40 000', 'Client : Chantier Kasa']) {
      expect(out).toContain(piece);
    }
  });
});
