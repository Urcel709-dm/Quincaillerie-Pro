// Message à montrer après un refus de la base. Les messages rédigés par nos
// fonctions SQL sont en français et écrits pour la personne ; ceux de PostgreSQL
// ou de PostgREST (droits, RLS, contraintes) sont techniques et restent cachés.

type DbError = { code?: string; message?: string };

const TECHNICAL = /permission denied|row-level security|violates|duplicate key|syntax|relation|column/i;

export function rpcMessage(error: DbError, fallback: string): string {
  const message = error.message ?? '';
  const written = message.length > 0 && !TECHNICAL.test(message);
  if (error.code === '23505') return 'Cet élément existe déjà.';
  // Codes « QP… » : règles métier de nos fonctions SQL (stock insuffisant, inventaire clos…).
  if (error.code === 'P0002' || error.code?.startsWith('QP') || error.code === '22023') return written ? message : fallback;
  if (error.code === '42501') return written ? message : 'Vous n’avez pas le droit de faire cette action.';
  return fallback;
}
