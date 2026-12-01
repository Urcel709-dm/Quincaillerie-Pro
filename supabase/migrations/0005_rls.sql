-- =============================================================================
--  QUINCAILLERIE PRO — 0005 Row Level Security et droits sur les tables
--
--  Deux barrières indépendantes :
--    1. les droits SQL (GRANT) : ventes, paiements, stock, caisse, achats et
--       dépenses sont en LECTURE SEULE pour l'application ; on n'y écrit que
--       par les fonctions transactionnelles ;
--    2. le RLS : chaque ligne lue ou écrite est filtrée par entreprise,
--       boutique et permission.
-- =============================================================================

-- Supabase accorde par défaut tous les droits à anon et authenticated :
-- on repart de zéro.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
--  Profils, entreprises, membres
-- -----------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, photo_path) on public.profiles to authenticated;
create policy read on public.profiles for select to authenticated
  using (id = auth.uid() or id in (
    select m.user_id from public.organization_members m
     where m.organization_id in (select app.member_orgs())));
create policy self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

grant select on public.platform_admins to authenticated;
create policy self on public.platform_admins for select to authenticated using (user_id = auth.uid());

grant select on public.organizations to authenticated;
grant update (name, legal_name, rccm, national_id, tax_number, address, phone, email,
              logo_path, receipt_footer, timezone, reference_currency)
  on public.organizations to authenticated;
create policy read on public.organizations for select to authenticated
  using (id in (select app.member_orgs()) or (select app.is_platform_admin()));
create policy manage on public.organizations for update to authenticated
  using (id in (select app.permitted_orgs('settings.manage')))
  with check (id in (select app.permitted_orgs('settings.manage')));

grant select on public.subscriptions to authenticated;
create policy read on public.subscriptions for select to authenticated
  using (organization_id in (select app.permitted_orgs('settings.manage')) or (select app.is_platform_admin()));

grant select on public.branches to authenticated;
grant insert (id, organization_id, code, name, address, phone) on public.branches to authenticated;
grant update (name, address, phone, status) on public.branches to authenticated;
create policy read on public.branches for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy create_ on public.branches for insert to authenticated
  with check (organization_id in (select app.permitted_orgs('branches.manage')));
create policy manage on public.branches for update to authenticated
  using (organization_id in (select app.permitted_orgs('branches.manage')))
  with check (organization_id in (select app.permitted_orgs('branches.manage')));

grant select on public.organization_members, public.member_branches, public.role_permissions,
                public.permissions, public.default_role_permissions to authenticated;
create policy read on public.organization_members for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy read on public.member_branches for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy read on public.role_permissions for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy read on public.permissions for select to authenticated using (true);
create policy read on public.default_role_permissions for select to authenticated using (true);

-- Le condensat du jeton d'invitation n'est jamais lisible.
grant select (id, organization_id, email, role, branch_ids, expires_at, accepted_at, revoked_at, created_by, created_at)
  on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;
create policy manage on public.invitations for all to authenticated
  using (organization_id in (select app.permitted_orgs('members.manage')))
  with check (organization_id in (select app.permitted_orgs('members.manage')));

grant select, insert, update on public.app_settings to authenticated;
create policy read on public.app_settings for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy create_ on public.app_settings for insert to authenticated
  with check (organization_id in (select app.permitted_orgs('settings.manage')));
create policy manage on public.app_settings for update to authenticated
  using (organization_id in (select app.permitted_orgs('settings.manage')))
  with check (organization_id in (select app.permitted_orgs('settings.manage')));

-- -----------------------------------------------------------------------------
--  Référentiels modifiables directement (sous permission)
-- -----------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
      ('categories',         'products.view',  'products.manage'),
      ('products',           'products.view',  'products.manage'),
      ('product_units',      'products.view',  'products.manage'),
      ('customers',          'customers.view', 'customers.manage'),
      ('suppliers',          'suppliers.view', 'suppliers.manage'),
      ('expense_categories', 'expenses.view',  'settings.manage')
    ) as v(tbl, read_perm, write_perm)
  loop
    execute format('grant select, insert on public.%I to authenticated', r.tbl);
    execute format($f$create policy read on public.%I for select to authenticated
      using (organization_id in (select app.permitted_orgs(%L)))$f$, r.tbl, r.read_perm);
    execute format($f$create policy create_ on public.%I for insert to authenticated
      with check (organization_id in (select app.permitted_orgs(%L)))$f$, r.tbl, r.write_perm);
    execute format($f$create policy manage on public.%I for update to authenticated
      using (organization_id in (select app.permitted_orgs(%L)))
      with check (organization_id in (select app.permitted_orgs(%L)))$f$, r.tbl, r.write_perm, r.write_perm);
  end loop;
end $$;

-- Mises à jour colonne par colonne : organization_id est immuable, et rien ne
-- se supprime (archivage par archived_at).
grant update (name, archived_at) on public.categories to authenticated;
grant update (category_id, name, sku, barcode, brand, unit, decimals_allowed, sale_price, sale_currency, photo_path, archived_at)
  on public.products to authenticated;
grant update (label, factor, sale_price, sale_currency, archived_at) on public.product_units to authenticated;
grant update (name, phone, email, address, note, archived_at) on public.customers to authenticated;
grant update (name, contact_name, phone, email, address, note, archived_at) on public.suppliers to authenticated;
grant update (name, archived_at) on public.expense_categories to authenticated;

grant select, insert on public.product_costs to authenticated;
grant update (purchase_price, purchase_currency) on public.product_costs to authenticated;
create policy read on public.product_costs for select to authenticated
  using (organization_id in (select app.permitted_orgs('products.view_cost')));
create policy create_ on public.product_costs for insert to authenticated
  with check (organization_id in (select app.permitted_orgs('products.view_cost'))
          and organization_id in (select app.permitted_orgs('prices.edit')));
create policy manage on public.product_costs for update to authenticated
  using (organization_id in (select app.permitted_orgs('products.view_cost'))
     and organization_id in (select app.permitted_orgs('prices.edit')))
  with check (organization_id in (select app.permitted_orgs('prices.edit')));

grant select on public.branch_products to authenticated;
grant update (min_stock, shelf_location, sale_price, sale_currency) on public.branch_products to authenticated;
create policy read on public.branch_products for select to authenticated
  using (branch_id in (select app.permitted_branches('stock.view')));
create policy manage on public.branch_products for update to authenticated
  using (branch_id in (select app.permitted_branches('products.manage')))
  with check (branch_id in (select app.permitted_branches('products.manage')));

grant select, insert on public.exchange_rates to authenticated;
create policy read on public.exchange_rates for select to authenticated
  using (organization_id in (select app.member_orgs()));
create policy create_ on public.exchange_rates for insert to authenticated
  with check (organization_id in (select app.permitted_orgs('exchange_rates.manage'))
          and created_by = auth.uid());

grant select, delete on public.sale_drafts to authenticated;
grant insert (id, organization_id, branch_id, label, payload) on public.sale_drafts to authenticated;
grant update (label, payload) on public.sale_drafts to authenticated;
create policy own on public.sale_drafts for all to authenticated
  using (branch_id in (select app.permitted_branches('sales.create'))
         and (created_by = auth.uid() or branch_id in (select app.permitted_branches('sales.view_all'))))
  with check (branch_id in (select app.permitted_branches('sales.create'))
         and organization_id in (select app.member_orgs()));

-- -----------------------------------------------------------------------------
--  Opérations : lecture seule (écriture par fonctions uniquement)
-- -----------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
      ('product_price_history', 'organization_id in (select app.permitted_orgs(''products.view_cost''))'),
      ('branch_product_costs',  'branch_id in (select app.permitted_branches(''products.view_cost''))'),
      ('inventory_movements',   'branch_id in (select app.permitted_branches(''stock.view''))'),
      ('stock_counts',          'branch_id in (select app.permitted_branches(''stock.count''))'),
      ('stock_count_items',     'count_id in (select id from public.stock_counts)'),
      ('stock_transfers',       'from_branch_id in (select app.permitted_branches(''stock.view''))
                                 or to_branch_id in (select app.permitted_branches(''stock.view''))'),
      ('stock_transfer_items',  'transfer_id in (select id from public.stock_transfers)'),
      ('sales',                 'branch_id in (select app.permitted_branches(''sales.view_all''))
                                 or (seller_id = auth.uid() and branch_id in (select app.permitted_branches(''sales.view'')))'),
      ('sale_items',            'sale_id in (select id from public.sales)'),
      ('sale_item_costs',       'branch_id in (select app.permitted_branches(''products.view_cost''))'),
      ('payments',              'sale_id in (select id from public.sales)'),
      ('sale_returns',          'sale_id in (select id from public.sales)'),
      ('sale_return_items',     'return_id in (select id from public.sale_returns)'),
      ('invoices',              'sale_id in (select id from public.sales)'),
      ('cash_sessions',         'branch_id in (select app.permitted_branches(''cash.view_all''))
                                 or (branch_id in (select app.permitted_branches(''cash.operate''))
                                     and (status = ''open'' or opened_by = auth.uid() or closed_by = auth.uid()))'),
      ('cash_transactions',     'session_id in (select id from public.cash_sessions)'),
      ('purchases',             'branch_id in (select app.permitted_branches(''purchases.view''))'),
      ('purchase_items',        'branch_id in (select app.permitted_branches(''purchases.view''))'),
      ('supplier_payments',     'branch_id in (select app.permitted_branches(''purchases.view''))'),
      ('expenses',              'branch_id in (select app.permitted_branches(''expenses.view''))'),
      ('device_registrations',  'user_id = auth.uid() or branch_id in (select app.permitted_branches(''settings.manage''))
                                 or branch_id in (select app.permitted_branches(''sync.resolve''))'),
      ('sync_operations',       'user_id = auth.uid() or branch_id in (select app.permitted_branches(''sync.resolve''))'),
      ('audit_logs',            'organization_id in (select app.permitted_orgs(''audit.view''))
                                 and (branch_id is null or branch_id in (select app.permitted_branches(''audit.view'')))
                                 and (entity not in (''product_costs'', ''purchases'', ''supplier_payments'')
                                      or organization_id in (select app.permitted_orgs(''products.view_cost'')))'),
      ('change_log',            'organization_id in (select app.member_orgs())
                                 and (branch_id is null or branch_id in (select app.permitted_branches(''stock.view'')))')
    ) as v(tbl, rule)
  loop
    execute format('grant select on public.%I to authenticated', r.tbl);
    execute format('create policy read on public.%I for select to authenticated using (%s)', r.tbl, r.rule);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
--  Entreprise suspendue : consultation seule, y compris pour les écritures
--  directes. Les politiques « restrictive » s'ajoutent aux précédentes.
-- -----------------------------------------------------------------------------
create function app.active_orgs() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select o.id from organizations o where o.status = 'active' and o.id in (select app.member_orgs())
$$;

do $$
declare t text;
begin
  foreach t in array array['categories','products','product_units','product_costs','branch_products',
    'customers','suppliers','expense_categories','exchange_rates','branches','app_settings',
    'sale_drafts','invitations']
  loop
    execute format('create policy active_insert on public.%I as restrictive for insert to authenticated
      with check (organization_id in (select app.active_orgs()))', t);
    execute format('create policy active_update on public.%I as restrictive for update to authenticated
      using (organization_id in (select app.active_orgs()))', t);
  end loop;
end $$;

create policy active_update on public.organizations as restrictive for update to authenticated
  using (id in (select app.active_orgs()));

-- document_counters et idempotency_keys : aucun droit, aucune politique.
-- Ils ne sont touchés que par les fonctions internes.
