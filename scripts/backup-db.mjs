// Sauvegarde de la base Supabase avec pg_dump (à lancer par vous, sur votre ordinateur).
//
//   $env:SUPABASE_DB_URL = "postgresql://postgres.xxxx:MOT_DE_PASSE@…pooler.supabase.com:5432/postgres"
//   npm run db:backup
//
// L'adresse de connexion contient le mot de passe de la base : ne la mettez jamais
// dans un fichier du projet, ni dans GitHub, ni dans Vercel. Elle n'est lue que dans
// la session de votre terminal. Le fichier produit contient TOUTES les données de
// vos clients : gardez-le dans un endroit privé (disque chiffré, coffre).
//
// Le script ne modifie jamais la base : pg_dump ne fait que lire.

import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const url = (process.env.SUPABASE_DB_URL ?? '').trim();
if (!url.startsWith('postgres')) {
  console.error('Définissez SUPABASE_DB_URL (adresse de connexion à la base, Supabase > Connect). Voir docs/10-recette-securite-sauvegarde.md.');
  process.exit(1);
}

const version = spawnSync('pg_dump', ['--version'], { encoding: 'utf8' });
if (version.error || version.status !== 0) {
  console.error('pg_dump est introuvable. Installez les outils clients PostgreSQL (même version majeure que Supabase) puis réessayez.');
  process.exit(1);
}

const dir = join(process.cwd(), 'backups');
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const file = join(dir, `quincaillerie-${stamp}.dump`);

// Schémas applicatifs seulement : « auth » (comptes) est inclus car les profils en dépendent ;
// les schémas internes de Supabase sont exclus.
const args = [
  '--format=custom',
  '--no-owner',
  '--no-privileges',
  '--schema=public',
  '--schema=app',
  '--schema=auth',
  `--file=${file}`,
  url,
];
const run = spawnSync('pg_dump', args, { stdio: ['ignore', 'inherit', 'inherit'] });
if (run.status !== 0) {
  console.error('La sauvegarde a échoué (voir le message ci-dessus). Aucun fichier valide n\'a été produit.');
  process.exit(run.status ?? 1);
}
const size = statSync(file).size;
if (size < 10_000) {
  console.error(`Le fichier est anormalement petit (${size} octets) : ne comptez pas dessus.`);
  process.exit(1);
}
console.log(`Sauvegarde écrite : ${file} (${(size / 1024 / 1024).toFixed(1)} Mo). Copiez-la hors de cet ordinateur.`);
