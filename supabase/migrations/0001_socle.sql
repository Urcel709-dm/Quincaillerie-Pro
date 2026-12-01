-- =============================================================================
--  QUINCAILLERIE PRO — 0001 Socle multi-entreprises
--  Types, profils, entreprises, boutiques, membres, rôles et permissions.
--
--  Convention : les tables et colonnes sont en anglais (cahier des charges §8),
--  les commentaires et messages en français.
--
--  Le schéma « app » contient les fonctions internes. Il n'est pas exposé par
--  l'API Supabase : seules les fonctions du schéma « public » listées dans
--  0009_droits.sql sont appelables par l'application.
-- =============================================================================

create schema if not exists app;

create type public.currency_code  as enum ('CDF', 'USD');
create type public.member_role    as enum ('owner', 'manager', 'cashier', 'seller');
create type public.entity_status  as enum ('active', 'disabled');
create type public.payment_method as enum ('cash', 'mobile_money', 'bank_card', 'bank_transfer', 'other');

-- -----------------------------------------------------------------------------
--  Déclencheurs génériques
-- -----------------------------------------------------------------------------
create function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Les faits (mouvements, paiements, caisse, audit…) ne se modifient jamais :
-- une erreur se corrige par une écriture inverse.
create function app.forbid_change() returns trigger
language plpgsql as $$
begin
  raise exception 'La table % est en ajout seul : % interdit.', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end $$;

-- -----------------------------------------------------------------------------
--  Profils et administration de la plateforme
-- -----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text,
  photo_path  text,
  status      public.entity_status not null default 'active',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into profiles (id, full_name, phone)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.raw_user_meta_data->>'phone')
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- Super administrateurs : ajoutés uniquement depuis l'éditeur SQL.
create table public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
--  Entreprises et boutiques
-- -----------------------------------------------------------------------------
create table public.organizations (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(btrim(name)) between 2 and 120),
  legal_name         text,
  rccm               text,
  national_id        text,
  tax_number         text,
  address            text,
  phone              text,
  email              text,
  logo_path          text,
  receipt_footer     text,
  timezone           text not null default 'Africa/Kinshasa',
  reference_currency public.currency_code not null default 'CDF',
  status             text not null default 'active' check (status in ('active', 'suspended')),
  created_by         uuid references auth.users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table public.subscriptions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  plan            text not null,
  status          text not null default 'trial' check (status in ('trial', 'active', 'past_due', 'cancelled')),
  starts_on       date not null default current_date,
  ends_on         date,
  created_at      timestamptz not null default now()
);
create index on public.subscriptions (organization_id);

create table public.branches (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  code            text not null check (code ~ '^[A-Z0-9]{2,8}$'),
  name            text not null check (length(btrim(name)) between 2 and 120),
  address         text,
  phone           text,
  status          public.entity_status not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)          -- cible des clés étrangères composées
);

-- -----------------------------------------------------------------------------
--  Membres, affectations, permissions
-- -----------------------------------------------------------------------------
create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  user_id         uuid not null references public.profiles(id),
  role            public.member_role not null,
  status          public.entity_status not null default 'active',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, user_id),
  unique (organization_id, id)
);
create index on public.organization_members (user_id) where status = 'active';

create table public.member_branches (
  organization_id uuid not null,
  member_id       uuid not null,
  branch_id       uuid not null,
  primary key (member_id, branch_id),
  foreign key (organization_id, member_id) references public.organization_members (organization_id, id) on delete cascade,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index on public.member_branches (branch_id);

create table public.permissions (
  code   text primary key,
  module text not null,
  label  text not null
);

create table public.default_role_permissions (
  role       public.member_role not null,
  permission text not null references public.permissions(code),
  primary key (role, permission)
);

-- Copie modifiable par entreprise. Le propriétaire a toujours tous les droits :
-- aucune ligne n'est nécessaire (ni possible) pour lui.
create table public.role_permissions (
  organization_id uuid not null references public.organizations(id),
  role            public.member_role not null check (role <> 'owner'),
  permission      text not null references public.permissions(code),
  primary key (organization_id, role, permission)
);

create table public.invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  email           text not null check (email = lower(btrim(email))),
  role            public.member_role not null,
  branch_ids      uuid[] not null default '{}',
  token_hash      bytea not null unique,
  expires_at      timestamptz not null default now() + interval '7 days',
  accepted_at     timestamptz,
  revoked_at      timestamptz,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now()
);
create index on public.invitations (organization_id);

create table public.app_settings (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  branch_id       uuid,
  key             text not null,
  value           jsonb not null,
  updated_at      timestamptz not null default now(),
  unique nulls not distinct (organization_id, branch_id, key),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

create trigger touch before update on public.profiles             for each row execute function app.touch_updated_at();
create trigger touch before update on public.organizations        for each row execute function app.touch_updated_at();
create trigger touch before update on public.branches             for each row execute function app.touch_updated_at();
create trigger touch before update on public.organization_members for each row execute function app.touch_updated_at();
create trigger touch before update on public.app_settings         for each row execute function app.touch_updated_at();

-- -----------------------------------------------------------------------------
--  Catalogue des permissions et valeurs par défaut
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, label) values
  ('dashboard.view',          'pilotage',     'Voir le tableau de bord'),
  ('reports.view',            'pilotage',     'Consulter les rapports'),
  ('reports.export',          'pilotage',     'Exporter les rapports'),
  ('products.view',           'catalogue',    'Consulter les produits'),
  ('products.manage',         'catalogue',    'Créer, modifier, archiver les produits'),
  ('products.view_cost',      'catalogue',    'Voir les prix d''achat et les bénéfices'),
  ('prices.edit',             'catalogue',    'Modifier les prix'),
  ('stock.view',              'stock',        'Consulter le stock'),
  ('stock.adjust',            'stock',        'Entrées, sorties, pertes et ajustements'),
  ('stock.count',             'stock',        'Réaliser les inventaires'),
  ('stock.transfer',          'stock',        'Transférer entre boutiques'),
  ('stock.allow_negative',    'stock',        'Autoriser un stock négatif (dérogation)'),
  ('sales.create',            'ventes',       'Enregistrer des ventes'),
  ('sales.view',              'ventes',       'Voir ses propres ventes'),
  ('sales.view_all',          'ventes',       'Voir toutes les ventes de la boutique'),
  ('sales.discount',          'ventes',       'Accorder une remise plafonnée'),
  ('sales.discount_unlimited','ventes',       'Accorder une remise sans plafond'),
  ('sales.price_override',    'ventes',       'Saisir un prix différent du prix catalogue'),
  ('sales.credit',            'ventes',       'Vendre à crédit'),
  ('sales.cancel',            'ventes',       'Annuler une vente'),
  ('sales.return',            'ventes',       'Enregistrer un retour'),
  ('payments.record',         'ventes',       'Encaisser les paiements'),
  ('customers.view',          'tiers',        'Consulter les clients'),
  ('customers.manage',        'tiers',        'Gérer les clients'),
  ('suppliers.view',          'tiers',        'Consulter les fournisseurs'),
  ('suppliers.manage',        'tiers',        'Gérer les fournisseurs'),
  ('purchases.view',          'achats',       'Consulter les achats'),
  ('purchases.manage',        'achats',       'Créer et modifier les achats'),
  ('purchases.receive',       'achats',       'Réceptionner les marchandises'),
  ('supplier_payments.record','achats',       'Payer les fournisseurs'),
  ('expenses.view',           'finances',     'Consulter les dépenses'),
  ('expenses.create',         'finances',     'Saisir une dépense'),
  ('expenses.cancel',         'finances',     'Annuler une dépense'),
  ('cash.operate',            'finances',     'Ouvrir et clôturer une caisse'),
  ('cash.movements',          'finances',     'Entrées et sorties manuelles de caisse'),
  ('cash.view_all',           'finances',     'Voir toutes les sessions de caisse'),
  ('exchange_rates.manage',   'finances',     'Saisir les taux de change'),
  ('members.manage',          'administration','Gérer les employés'),
  ('branches.manage',         'administration','Gérer les boutiques'),
  ('settings.manage',         'administration','Modifier les paramètres'),
  ('audit.view',              'administration','Consulter le journal d''audit'),
  ('sync.resolve',            'administration','Traiter les conflits de synchronisation');

insert into public.default_role_permissions (role, permission)
select 'manager', code from public.permissions
 where code not in ('branches.manage', 'settings.manage');

insert into public.default_role_permissions (role, permission)
select 'cashier', unnest(array[
  'dashboard.view','products.view','stock.view','sales.create','sales.view','sales.discount',
  'sales.credit','payments.record','customers.view','customers.manage',
  'expenses.view','expenses.create','cash.operate','cash.movements']);

insert into public.default_role_permissions (role, permission)
select 'seller', unnest(array[
  'products.view','stock.view','sales.create','sales.view','customers.view']);

-- -----------------------------------------------------------------------------
--  Fonctions de contrôle d'accès — la base de toutes les règles RLS
--
--  Les politiques les appellent sous la forme « colonne in (select …) » :
--  PostgreSQL évalue alors la liste une seule fois par requête, pas une fois
--  par ligne.
-- -----------------------------------------------------------------------------
create function app.member_orgs() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select m.organization_id
    from organization_members m
    join profiles p on p.id = m.user_id and p.status = 'active'
   where m.user_id = auth.uid() and m.status = 'active'
$$;

create function app.user_can(p_user uuid, p_org uuid, p_perm text, p_branch uuid default null)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
      from organization_members m
      join profiles p on p.id = m.user_id and p.status = 'active'
     where m.user_id = p_user
       and m.organization_id = p_org
       and m.status = 'active'
       and (m.role = 'owner' or (
              exists (select 1 from role_permissions rp
                       where rp.organization_id = m.organization_id
                         and rp.role = m.role and rp.permission = p_perm)
          and (p_branch is null or exists (
                select 1 from member_branches mb
                 where mb.member_id = m.id and mb.branch_id = p_branch))))
       and (p_branch is null or exists (
              select 1 from branches b where b.id = p_branch and b.organization_id = p_org))
  )
$$;

create function app.permitted_orgs(p_perm text) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select o from app.member_orgs() o
   where app.user_can(auth.uid(), o, p_perm)
$$;

create function app.permitted_branches(p_perm text) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select b.id from branches b
   where b.organization_id in (select app.member_orgs())
     and app.user_can(auth.uid(), b.organization_id, p_perm, b.id)
$$;

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;

-- Contrôle utilisé par toutes les fonctions d'écriture.
create function app.require(p_user uuid, p_org uuid, p_perm text, p_branch uuid default null)
returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_user is null or p_org is null or not app.user_can(p_user, p_org, p_perm, p_branch) then
    raise exception 'Action non autorisée (%).', p_perm using errcode = '42501';
  end if;
  if exists (select 1 from organizations where id = p_org and status <> 'active') then
    raise exception 'Entreprise suspendue : consultation seule.' using errcode = '42501';
  end if;
  if p_branch is not null and exists (select 1 from branches where id = p_branch and status <> 'active') then
    raise exception 'Boutique désactivée.' using errcode = '42501';
  end if;
end $$;
