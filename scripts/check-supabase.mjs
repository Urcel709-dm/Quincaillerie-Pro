// Contrôle le projet Supabase avec la seule clé PUBLIQUE, en lecture seule :
//   npm run check:supabase
// Il ne crée aucun compte, n'écrit rien et ne demande aucun secret.
// Code de sortie : 0 si rien d'anormal, 1 si un point critique est relevé.
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);

/** .env.local, puis les variables du système (Vercel, intégration continue). */
function readEnv() {
  const env = { ...process.env };
  const file = new URL('.env.local', root);
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const at = line.indexOf('=');
      if (line.trim() && !line.startsWith('#') && at > 0) env[line.slice(0, at).trim()] ??= line.slice(at + 1).trim();
    }
  }
  return env;
}

const env = readEnv();
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let critical = 0;
const ok = (text) => console.log(`  ✓ ${text}`);
const warn = (text) => console.log(`  ! ${text}`);
const bad = (text) => { critical += 1; console.log(`  ✗ ${text}`); };

console.log('Variables');
if (!url || !key) {
  bad('NEXT_PUBLIC_SUPABASE_URL ou NEXT_PUBLIC_SUPABASE_ANON_KEY manque (voir .env.example)');
  process.exit(1);
}
let host = '';
try { host = new URL(url).host; } catch { bad('NEXT_PUBLIC_SUPABASE_URL n’est pas une adresse valide'); process.exit(1); }
ok(`projet ${host.replace(/^(.{4}).*(\.supabase\.co)$/, '$1…$2')}`);

const payload = key.split('.')[1];
let role = null;
try { role = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()).role; } catch { /* clé non JWT */ }
if (key.startsWith('sb_secret_') || role === 'service_role') {
  bad('la clé configurée est une clé SECRÈTE : elle ne doit jamais être utilisée ici ni publiée');
  process.exit(1);
}
ok(key.startsWith('sb_publishable_') ? 'clé publique (sb_publishable)' : 'clé publique (anon)');

const headers = { apikey: key };
const call = async (path, init = {}) => {
  try {
    const response = await fetch(url + path, { ...init, headers: { ...headers, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15000) });
    return { status: response.status, json: await response.json().catch(() => null) };
  } catch (error) {
    return { status: 0, error: error.message };
  }
};

console.log('\nAuthentification');
const health = await call('/auth/v1/health');
if (health.status !== 200) {
  bad(`service injoignable (${health.status || health.error})`);
  process.exit(1);
}
ok('service joignable');
const settings = (await call('/auth/v1/settings')).json ?? {};
(settings.disable_signup ? warn : ok)(settings.disable_signup ? 'inscriptions fermées' : 'inscriptions ouvertes (chaque entreprise reste validée à la main)');
warn(settings.mailer_autoconfirm
  ? 'confirmation d’adresse e-mail désactivée : adresses non vérifiées'
  : 'confirmation d’adresse e-mail exigée : l’envoi intégré à Supabase est limité à quelques messages par heure');
if (settings.external?.anonymous_users) warn('connexions anonymes autorisées');
const jwks = (await call('/auth/v1/.well-known/jwks.json')).json?.keys ?? [];
(jwks.length ? ok : warn)(jwks.length ? `clés de signature asymétriques (${jwks.map((k) => k.alg).join(', ')})` : 'pas de clé de signature asymétrique : la session sera vérifiée par le service');

console.log('\nBase de données (ce que voit la clé publique)');
const migrations = readdirSync(new URL('supabase/migrations/', root)).filter((f) => f.endsWith('.sql')).sort();
const objects = new Map(); // nom → migration
for (const file of migrations) {
  const sql = readFileSync(new URL(`supabase/migrations/${file}`, root), 'utf8');
  for (const match of sql.matchAll(/create (?:table|view) public\.(\w+)/g)) objects.set(match[1], file.slice(0, 4));
}
const readable = [];
const present = new Map();
for (const [name, migration] of objects) {
  const result = await call(`/rest/v1/${name}?select=*&limit=1`);
  if (result.status === 404 && /PGRST205/.test(result.json?.code ?? '')) continue; // absente
  present.set(migration, (present.get(migration) ?? 0) + 1);
  if (result.status === 200) readable.push(name);
}
const total = new Map();
for (const migration of objects.values()) total.set(migration, (total.get(migration) ?? 0) + 1);
for (const migration of [...total.keys()].sort()) {
  const found = present.get(migration) ?? 0;
  const line = `tables de la migration ${migration} : ${found}/${total.get(migration)}`;
  (found === total.get(migration) ? ok : found === 0 ? warn : bad)(found === 0 ? `${line} (pas installée)` : line);
}
if (readable.length) bad(`lisibles SANS connexion : ${readable.join(', ')} → vérifier RLS et droits (supabase/verify.sql)`);
else if (present.size) ok('aucune table lisible sans connexion');

console.log(critical ? `\n${critical} point(s) critique(s).` : '\nRien d’anormal.');
console.log('Pour voir le RLS et les droits eux-mêmes, lancer supabase/verify.sql dans l’éditeur SQL.');
process.exit(critical ? 1 : 0);
