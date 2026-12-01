import type { Permission } from '@/lib/permissions';

export type NavGroup = 'Vente' | 'Stock' | 'Tiers et achats' | 'Finances' | 'Administration';

export type Screen = {
  href: string;
  label: string;
  group: NavGroup;
  /** Une seule de ces permissions suffit pour voir le lien. */
  anyOf: readonly Permission[];
  /** Phase du cahier des charges qui construit l'écran. */
  phase: number;
  summary: string;
};

export const NAV_GROUPS: readonly NavGroup[] = [
  'Vente',
  'Stock',
  'Tiers et achats',
  'Finances',
  'Administration',
];

export const SCREENS = [
  { href: '/dashboard', label: 'Tableau de bord', group: 'Vente', anyOf: ['dashboard.view'], phase: 10,
    summary: 'Ventes, encaissements, dépenses, créances, dettes et stocks faibles.' },
  { href: '/pos', label: 'Nouvelle vente', group: 'Vente', anyOf: ['sales.create'], phase: 6,
    summary: 'Recherche ou scan des produits, panier et encaissement en CDF ou USD.' },
  { href: '/sales', label: 'Ventes', group: 'Vente', anyOf: ['sales.view'], phase: 6,
    summary: 'Historique des ventes, règlements, retours et annulations.' },
  { href: '/invoices', label: 'Factures', group: 'Vente', anyOf: ['sales.view'], phase: 7,
    summary: 'Aperçu, impression 58 mm, 80 mm et A4, partage.' },
  { href: '/printer', label: 'Imprimante', group: 'Vente', anyOf: ['sales.create'], phase: 7,
    summary: 'Réglages d’impression de l’appareil et ticket de test.' },
  { href: '/sync', label: 'Synchronisation', group: 'Vente', anyOf: ['sales.create'], phase: 11,
    summary: 'Opérations en attente, échecs et conflits à arbitrer.' },

  { href: '/products', label: 'Produits', group: 'Stock', anyOf: ['products.view'], phase: 4,
    summary: 'Catalogue, unités de vente et prix saisis à la main.' },
  { href: '/categories', label: 'Catégories', group: 'Stock', anyOf: ['products.view'], phase: 4,
    summary: 'Classement des produits.' },
  { href: '/inventory', label: 'Stocks', group: 'Stock', anyOf: ['stock.view'], phase: 5,
    summary: 'Quantités par boutique, seuils et alertes.' },
  { href: '/inventory/movements', label: 'Mouvements', group: 'Stock', anyOf: ['stock.view'], phase: 5,
    summary: 'Journal des entrées, sorties, pertes et corrections.' },
  { href: '/inventory/transfers', label: 'Transferts', group: 'Stock', anyOf: ['stock.transfer'], phase: 5,
    summary: 'Préparation, expédition et réception entre boutiques.' },
  { href: '/inventory/counts', label: 'Inventaires', group: 'Stock', anyOf: ['stock.count'], phase: 5,
    summary: 'Comptage physique et régularisation des écarts.' },

  { href: '/customers', label: 'Clients', group: 'Tiers et achats', anyOf: ['customers.view'], phase: 8,
    summary: 'Coordonnées et historique d’achat.' },
  { href: '/credits', label: 'Crédits clients', group: 'Tiers et achats', anyOf: ['customers.view'], phase: 8,
    summary: 'Créances, échéances et règlements partiels.' },
  { href: '/suppliers', label: 'Fournisseurs', group: 'Tiers et achats', anyOf: ['suppliers.view'], phase: 8,
    summary: 'Coordonnées et dettes.' },
  { href: '/purchases', label: 'Achats', group: 'Tiers et achats', anyOf: ['purchases.view'], phase: 8,
    summary: 'Commandes, réceptions et paiements fournisseurs.' },

  { href: '/cash-register', label: 'Caisse', group: 'Finances', anyOf: ['cash.operate'], phase: 6,
    summary: 'Ouverture, mouvements et clôture, une session par devise.' },
  { href: '/expenses', label: 'Dépenses', group: 'Finances', anyOf: ['expenses.view'], phase: 9,
    summary: 'Dépenses par catégorie, avec justificatif.' },
  { href: '/reports', label: 'Rapports', group: 'Finances', anyOf: ['reports.view'], phase: 10,
    summary: 'Rapports par période et par devise, exports PDF et Excel.' },

  { href: '/branches', label: 'Boutiques', group: 'Administration', anyOf: ['branches.manage'], phase: 3,
    summary: 'Boutiques et agences de l’entreprise.' },
  { href: '/employees', label: 'Employés', group: 'Administration', anyOf: ['members.manage'], phase: 3,
    summary: 'Invitations, rôles et boutiques affectées.' },
  { href: '/settings', label: 'Paramètres', group: 'Administration',
    anyOf: ['settings.manage', 'exchange_rates.manage'], phase: 3,
    summary: 'Entreprise, taux de change, réglages et appareils.' },
] as const satisfies readonly Screen[];

export type ScreenHref = (typeof SCREENS)[number]['href'];

export function findScreen(href: ScreenHref): Screen {
  // Le type garantit que l'adresse existe.
  return SCREENS.find((screen) => screen.href === href) as Screen;
}

export function visibleScreens(granted: ReadonlySet<Permission>): Screen[] {
  return SCREENS.filter((screen) => screen.anyOf.some((permission) => granted.has(permission)));
}

// Raccourcis du bas d'écran sur téléphone, par ordre de priorité.
const MOBILE_PRIORITY: readonly ScreenHref[] = [
  '/pos',
  '/sales',
  '/inventory',
  '/cash-register',
  '/dashboard',
  '/products',
];

/** Au plus quatre raccourcis ; le cinquième bouton, « Plus », donne le reste. */
export function mobileShortcuts(granted: ReadonlySet<Permission>): Screen[] {
  const visible = visibleScreens(granted);
  return MOBILE_PRIORITY.flatMap((href) => visible.filter((s) => s.href === href)).slice(0, 4);
}
