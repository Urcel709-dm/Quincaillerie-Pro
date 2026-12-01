// Réunit des migrations en un seul fichier à coller dans l'éditeur SQL de Supabase :
// supabase/bundle.sql.
//
//   npm run db:bundle            toutes les migrations : projet VIERGE uniquement
//   npm run db:bundle -- 0010    à partir de la 0010 : projet qui contient déjà les précédentes
//
// Une migration ne se rejoue jamais : les évolutions sont de nouvelles migrations.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const folder = new URL('../supabase/migrations/', import.meta.url);
const all = readdirSync(folder).filter((f) => f.endsWith('.sql')).sort();

const from = process.argv[2];
if (from !== undefined && !/^\d{4}$/.test(from)) {
  console.error('Usage : npm run db:bundle [-- NNNN]   (NNNN : numéro de la première migration, par exemple 0010)');
  process.exit(1);
}
const files = from === undefined ? all : all.filter((f) => f.slice(0, 4) >= from);
if (files.length === 0) {
  console.error(`Aucune migration à partir de ${from}.`);
  process.exit(1);
}

const partial = from !== undefined && files.length < all.length;
const intro = partial
  ? `--  Migrations ${files[0].slice(0, 4)} à ${files.at(-1).slice(0, 4)} seulement : pour un projet qui contient DÉJÀ les précédentes.
--  Vérifiez d'abord son état (supabase/verify.sql), puis lisez le commentaire de chaque migration :
--  certaines contiennent des suppressions (« drop ») qui demandent votre accord.`
  : `--  Toutes les migrations : à coller sur un projet VIERGE.
--  Sur un projet qui contient déjà des tables, utilisez « npm run db:bundle -- NNNN ».`;

const header = `-- =============================================================================
--  QUINCAILLERIE PRO — base de données (${files.length} migration${files.length > 1 ? 's' : ''})
--  Généré par « npm run db:bundle » : ne pas modifier ce fichier à la main.
--
--  À coller dans Supabase → SQL Editor → New query → Run.
${intro}
--  Le script n'est pas rejouable : en cas d'erreur, relevez le message.
-- =============================================================================
`;

const rule = '#'.repeat(77);
const body = files.map((f) => `\n-- ${rule}\n-- ${f}\n-- ${rule}\n\n${readFileSync(new URL(f, folder), 'utf8')}`).join('');

const check = `
-- ${rule}
-- Vérification : doit renvoyer « 0 table(s) sans RLS »
-- ${rule}
select count(*) || ' table(s) sans RLS' as controle
  from pg_tables t join pg_class c on c.relname = t.tablename
 where t.schemaname = 'public' and not c.relrowsecurity;
`;

const content = header + body + check;
writeFileSync(new URL('../supabase/bundle.sql', import.meta.url), content);
console.log(`supabase/bundle.sql : ${files.length} migration(s) (${files.map((f) => f.slice(0, 4)).join(', ')}), ${content.split('\n').length} lignes`);
