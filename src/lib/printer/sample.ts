import type { Receipt } from './receipt';

/** Vente fictive, uniquement pour essayer l'imprimante. */
export const SAMPLE_RECEIPT: Receipt = {
  company: { name: 'QUINCAILLERIE EXEMPLE', phone: '+243 000 000 000', footer: 'Merci de votre visite !\nAccents : é è à ç ô ù' },
  branch: { name: 'Boutique Centre', address: 'Av. Exemple 12, Kinshasa' },
  customer: null,
  cashier: 'Essai',
  number: 'TEST-000001',
  sold_at: '2026-12-15T09:30:00+01:00',
  currency: 'CDF',
  cdf_per_usd: 2850,
  lines: [
    { name: 'Ciment 50 kg', unit: 'pièce', quantity: 2, unit_price: 30000, discount: 0, total: 60000 },
    { name: 'Marteau', unit: 'pièce', quantity: 1, unit_price: 12000, discount: 0, total: 12000 },
    { name: 'Câble électrique souple 2,5 mm²', unit: 'm', quantity: 5, unit_price: 2500, discount: 0, total: 12500 },
    { name: 'Clous 70 mm', unit: 'kg', quantity: 1, unit_price: 5000, discount: 0, total: 5000 },
  ],
  payments: [
    { kind: 'payment', method: 'cash', amount: 40, currency: 'USD' },
    { kind: 'change', method: 'cash', amount: 26500, currency: 'CDF' },
  ],
  subtotal: 89500,
  discount: 2000,
  total: 87500,
  paid: 87500,
  balance: 0,
};
