// Historique gardé sur l'appareil (ventes, achats, fournisseurs, dépenses,
// mouvements). Chaque personne a SA copie : le serveur ne lui envoie que ce que
// ses droits permettent, et un collègue sur le même appareil ne la voit pas.
//
// Ce n'est qu'une copie : elle peut être vidée et retéléchargée. La file d'attente
// des ventes, elle, n'est jamais touchée ici.

export const HISTORY_ENTITIES = ['sales', 'purchases', 'suppliers', 'expense_categories', 'expenses', 'movements'] as const;
export type HistoryEntity = (typeof HISTORY_ENTITIES)[number];

export const HISTORY_DAYS = 90;

export type HistoryPage = { after_xid: string; after_seq: number; count: number } & Record<HistoryEntity, Record<string, unknown>[]>;

export type HistoryRow = {
  userId: string;
  entity: HistoryEntity;
  id: string;
  /** Date de l'opération ; nulle pour une fiche (fournisseur, catégorie) à garder toujours. */
  at: number | null;
  /** Reste à payer : à garder même ancienne. */
  open: boolean;
  data: Record<string, unknown>;
};

const DATE_FIELD: Partial<Record<HistoryEntity, string>> = {
  sales: 'sold_at',
  purchases: 'ordered_at',
  expenses: 'spent_on',
  movements: 'created_at',
};

const stillOpen = (entity: HistoryEntity, row: Record<string, unknown>): boolean => {
  if (entity === 'sales') return Number(row.balance_due ?? 0) > 0;
  if (entity === 'purchases') return Number(row.paid_total ?? 0) < Number(row.total ?? 0);
  return false;
};

export function historyRows(page: HistoryPage, userId: string): HistoryRow[] {
  return HISTORY_ENTITIES.flatMap((entity) =>
    (page[entity] ?? []).flatMap((data) => {
      if (typeof data.id !== 'string') return [];
      const field = DATE_FIELD[entity];
      const time = field ? Date.parse(String(data[field])) : Number.NaN;
      return [{ userId, entity, id: data.id, at: Number.isNaN(time) ? null : time, open: stillOpen(entity, data), data }];
    }),
  );
}

/** Une ligne trop ancienne et soldée peut quitter l'appareil. */
export const isExpired = (row: HistoryRow, now: number): boolean =>
  !row.open && row.at !== null && row.at < now - (HISTORY_DAYS + 1) * 24 * 3600 * 1000;
