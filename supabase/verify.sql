-- =============================================================================
--  QUINCAILLERIE PRO — diagnostic en LECTURE SEULE
--  Ne modifie, ne crée et ne supprime rien. À coller dans Supabase → SQL Editor.
--
--  Attendu : aucune table sans RLS, aucune table lisible par « anon », aucune
--  fonction exécutable par « anon ». Seules document_counters et
--  idempotency_keys n'ont aucune politique : c'est voulu, personne n'y accède
--  directement.
-- =============================================================================
with
tables as (
  select c.relname as name, c.relrowsecurity as rls,
         (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
         has_table_privilege('anon', c.oid, 'select') as anon_lit
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
),
fonctions as (
  select p.proname as name,
         pg_get_function_identity_arguments(p.oid) as args,
         has_function_privilege('anon', p.oid, 'execute') as anon_execute
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
)
select '1 tables du schéma public' as section, count(*)::text as nom,
       'dont sans RLS : ' || (count(*) filter (where not rls))::text as detail
  from tables
union all select '1 SANS RLS', name, '' from tables where not rls
union all select '2 lisibles par la clé publique (anon)', name, 'RLS ' || rls::text from tables where anon_lit
union all select '3 tables sans aucune politique', name, '' from tables where policies = 0
union all select '4 fonctions publiques', count(*)::text, '' from fonctions
union all select '4 fonctions exécutables par anon', name || '(' || args || ')', '' from fonctions where anon_execute
union all select '5 migration 0010', 'fonction my_access',
       case when exists (select 1 from fonctions where name = 'my_access') then 'installée' else 'absente' end
union all select '5 migration 0010', 'table registration_requests',
       case when exists (select 1 from tables where name = 'registration_requests') then 'installée' else 'absente' end
union all select '5 migration 0010', 'ancienne fonction create_organization',
       case when exists (select 1 from fonctions where name = 'create_organization') then 'encore présente' else 'absente' end
union all select '6 migration 0006', 'fonction create_sale',
       case when exists (select 1 from fonctions where name = 'create_sale') then 'installée' else 'absente' end
union all select '6 migration 0007', 'fonction sync_push',
       case when exists (select 1 from fonctions where name = 'sync_push') then 'installée' else 'absente' end
union all select '7 comptes (auth.users)', 'nombre', (select count(*)::text from auth.users)
union all select '7 profils', 'nombre', (select count(*)::text from public.profiles)
union all select '7 entreprises', 'nombre', (select count(*)::text from public.organizations)
union all select '7 administrateurs de la plateforme', 'nombre', (select count(*)::text from public.platform_admins)
union all select '8 espaces de fichiers', b.id, case when b.public then 'PUBLIC' else 'privé' end from storage.buckets b
order by 1, 2;
