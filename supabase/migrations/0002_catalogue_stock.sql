-- =============================================================================
--  QUINCAILLERIE PRO — 0002 Catalogue et stocks
--
--  Principe : branch_products.quantity est un cache. La vérité est le journal
--  inventory_movements, en ajout seul. Seule app.move_stock() écrit les deux,
--  dans la même transaction.
--
--  Les prix d'achat et les coûts vivent dans des tables séparées : le RLS est
--  une règle par ligne, c'est la séparation qui empêche un vendeur de lire les
--  coûts, même par appel direct à l'API.
-- =============================================================================

create type public.movement_type as enum (
  'initial', 'entry', 'exit', 'adjustment', 'loss', 'damaged', 'count',
  'sale', 'sale_return', 'purchase_receipt', 'transfer_out', 'transfer_in');

create type public.transfer_status as enum ('draft', 'prepared', 'shipped', 'received', 'cancelled');

create table public.categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name            text not null check (length(btrim(name)) between 1 and 80),
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index on public.categories (organization_id, lower(name)) where archived_at is null;

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  category_id     uuid,
  name            text not null check (length(btrim(name)) between 1 and 160),
  sku             text,
  barcode         text,
  brand           text,
  unit            text not null default 'pièce',        -- unité de stock
  decimals_allowed boolean not null default false,      -- vente au mètre, au kg…
  sale_price      numeric(18,2) check (sale_price >= 0),-- saisi à la main, jamais calculé
  sale_currency   public.currency_code not null default 'CDF',
  photo_path      text,
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.categories (organization_id, id)
);
create unique index on public.products (organization_id, lower(sku))     where sku is not null and archived_at is null;
create unique index on public.products (organization_id, barcode)        where barcode is not null and archived_at is null;
create index on public.products (organization_id, category_id);
create index products_search on public.products using gin (to_tsvector('simple', name || ' ' || coalesce(brand, '') || ' ' || coalesce(sku, '')));

create table public.product_costs (
  product_id        uuid primary key,
  organization_id   uuid not null,
  purchase_price    numeric(18,4) not null check (purchase_price >= 0),
  purchase_currency public.currency_code not null,
  updated_at        timestamptz not null default now(),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);

-- Unités de vente secondaires : « carton de 100 », « rouleau de 50 m »…
create table public.product_units (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  product_id      uuid not null,
  label           text not null,
  factor          numeric(14,3) not null check (factor > 0),   -- en unités de stock
  sale_price      numeric(18,2) check (sale_price >= 0),
  sale_currency   public.currency_code not null,
  archived_at     timestamptz,
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index on public.product_units (product_id);

create table public.product_price_history (
  id              bigint generated always as identity primary key,
  organization_id uuid not null,
  product_id      uuid not null,
  branch_id       uuid,
  kind            text not null check (kind in ('sale', 'purchase')),
  old_price       numeric(18,4),
  old_currency    public.currency_code,
  new_price       numeric(18,4),
  new_currency    public.currency_code,
  changed_by      uuid,
  changed_at      timestamptz not null default now(),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id)
);
create index on public.product_price_history (product_id, changed_at desc);

create table public.branch_products (
  organization_id uuid not null,
  branch_id       uuid not null,
  product_id      uuid not null,
  quantity        numeric(14,3) not null default 0,
  min_stock       numeric(14,3) not null default 0 check (min_stock >= 0),
  shelf_location  text,
  sale_price      numeric(18,2) check (sale_price >= 0),  -- prix propre à la boutique
  sale_currency   public.currency_code,
  updated_at      timestamptz not null default now(),
  primary key (branch_id, product_id),
  check ((sale_price is null) = (sale_currency is null)),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index on public.branch_products (organization_id, product_id);
create index branch_products_low on public.branch_products (branch_id) where quantity <= min_stock;

-- Coût moyen pondéré par boutique (sert au calcul du coût des ventes).
create table public.branch_product_costs (
  organization_id uuid not null,
  branch_id       uuid not null,
  product_id      uuid not null,
  average_cost    numeric(18,4) not null check (average_cost >= 0),
  currency        public.currency_code not null,
  updated_at      timestamptz not null default now(),
  primary key (branch_id, product_id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);

create table public.inventory_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  product_id      uuid not null,
  type            public.movement_type not null,
  quantity        numeric(14,3) not null check (quantity <> 0),   -- signée
  quantity_after  numeric(14,3) not null,
  reason          text,
  reference_type  text,
  reference_id    uuid,
  negative_override boolean not null default false,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index on public.inventory_movements (branch_id, product_id, created_at desc);
create index on public.inventory_movements (organization_id, created_at desc);
create index on public.inventory_movements (reference_id) where reference_id is not null;

create table public.stock_counts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  status          text not null default 'open' check (status in ('open', 'validated', 'cancelled')),
  note            text,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  validated_by    uuid references public.profiles(id),
  validated_at    timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

create table public.stock_count_items (
  count_id        uuid not null,
  organization_id uuid not null,
  product_id      uuid not null,
  expected_qty    numeric(14,3) not null,   -- stock théorique à l'instant du comptage
  counted_qty     numeric(14,3) not null check (counted_qty >= 0),
  counted_at      timestamptz not null default now(),
  primary key (count_id, product_id),
  foreign key (organization_id, count_id)   references public.stock_counts (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);

create table public.stock_transfers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  from_branch_id  uuid not null,
  to_branch_id    uuid not null,
  status          public.transfer_status not null default 'draft',
  note            text,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  prepared_at     timestamptz,
  shipped_by      uuid references public.profiles(id),
  shipped_at      timestamptz,
  received_by     uuid references public.profiles(id),
  received_at     timestamptz,
  cancelled_at    timestamptz,
  cancel_reason   text,
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  check (from_branch_id <> to_branch_id),
  foreign key (organization_id, from_branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, to_branch_id)   references public.branches (organization_id, id)
);
create index on public.stock_transfers (from_branch_id, status);
create index on public.stock_transfers (to_branch_id, status);

create table public.stock_transfer_items (
  transfer_id     uuid not null,
  organization_id uuid not null,
  product_id      uuid not null,
  quantity        numeric(14,3) not null check (quantity > 0),
  received_qty    numeric(14,3) check (received_qty >= 0 and received_qty <= quantity),
  primary key (transfer_id, product_id),
  foreign key (organization_id, transfer_id) references public.stock_transfers (organization_id, id),
  foreign key (organization_id, product_id)  references public.products (organization_id, id)
);

create trigger touch before update on public.categories      for each row execute function app.touch_updated_at();
create trigger touch before update on public.products        for each row execute function app.touch_updated_at();
create trigger touch before update on public.product_costs   for each row execute function app.touch_updated_at();
create trigger touch before update on public.product_units   for each row execute function app.touch_updated_at();
create trigger touch before update on public.branch_products for each row execute function app.touch_updated_at();
create trigger touch before update on public.stock_transfers for each row execute function app.touch_updated_at();

create trigger append_only before update or delete on public.inventory_movements   for each row execute function app.forbid_change();
create trigger append_only before update or delete on public.product_price_history for each row execute function app.forbid_change();

-- -----------------------------------------------------------------------------
--  Chaque couple (boutique, produit) a sa ligne de stock
-- -----------------------------------------------------------------------------
create function app.init_branch_products() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_table_name = 'products' then
    insert into branch_products (organization_id, branch_id, product_id)
    select new.organization_id, b.id, new.id from branches b
     where b.organization_id = new.organization_id
    on conflict do nothing;
  else
    insert into branch_products (organization_id, branch_id, product_id)
    select new.organization_id, new.id, p.id from products p
     where p.organization_id = new.organization_id
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger init_stock after insert on public.products for each row execute function app.init_branch_products();
create trigger init_stock after insert on public.branches for each row execute function app.init_branch_products();

-- -----------------------------------------------------------------------------
--  Changement de prix : droit « prices.edit » exigé et historique conservé
-- -----------------------------------------------------------------------------
create function app.track_price() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old numeric; v_old_cur currency_code;
  v_new numeric; v_new_cur currency_code;
  v_kind text := 'sale';
  v_row jsonb := to_jsonb(new);
begin
  if tg_table_name = 'product_costs' then
    v_kind := 'purchase';
    v_new := new.purchase_price; v_new_cur := new.purchase_currency;
    if tg_op = 'UPDATE' then v_old := old.purchase_price; v_old_cur := old.purchase_currency; end if;
  else
    v_new := new.sale_price; v_new_cur := new.sale_currency;
    if tg_op = 'UPDATE' then v_old := old.sale_price; v_old_cur := old.sale_currency; end if;
  end if;

  if v_new is not distinct from v_old and (v_new is null or v_new_cur is not distinct from v_old_cur) then
    return new;
  end if;

  -- auth.uid() est nul pour les scripts d'administration (éditeur SQL).
  if auth.uid() is not null then
    perform app.require(auth.uid(), new.organization_id, 'prices.edit',
                        (v_row->>'branch_id')::uuid);
  end if;

  insert into product_price_history
    (organization_id, product_id, branch_id, kind, old_price, old_currency, new_price, new_currency, changed_by)
  values (new.organization_id,
          case when tg_table_name = 'products' then (v_row->>'id')::uuid else (v_row->>'product_id')::uuid end,
          (v_row->>'branch_id')::uuid,
          v_kind, v_old, v_old_cur, v_new, v_new_cur, auth.uid());
  return new;
end $$;

create trigger price_history after insert or update on public.products        for each row execute function app.track_price();
create trigger price_history after insert or update on public.product_costs   for each row execute function app.track_price();
create trigger price_history after update           on public.branch_products for each row execute function app.track_price();

-- -----------------------------------------------------------------------------
--  Point de passage unique de tout mouvement de stock
-- -----------------------------------------------------------------------------
create function app.move_stock(
  p_actor uuid, p_org uuid, p_branch uuid, p_product uuid,
  p_type public.movement_type, p_quantity numeric,
  p_reason text default null, p_ref_type text default null, p_ref_id uuid default null,
  p_allow_negative boolean default false)
returns numeric
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_before numeric;
  v_after  numeric;
  v_name   text;
begin
  if p_quantity = 0 then
    raise exception 'Quantité nulle.' using errcode = '22023';
  end if;

  -- Verrou de ligne : deux ventes simultanées du même article se suivent.
  select quantity into v_before from branch_products
   where branch_id = p_branch and product_id = p_product and organization_id = p_org
     for update;
  if not found then
    raise exception 'Produit introuvable dans cette boutique.' using errcode = 'P0002';
  end if;

  v_after := v_before + p_quantity;
  if v_after < 0 and p_quantity < 0 and not p_allow_negative then
    select name into v_name from products where id = p_product;
    raise exception 'Stock insuffisant pour « % » : disponible %, demandé %.', v_name, v_before, -p_quantity
      using errcode = 'QP001';
  end if;

  update branch_products set quantity = v_after
   where branch_id = p_branch and product_id = p_product;

  insert into inventory_movements
    (organization_id, branch_id, product_id, type, quantity, quantity_after,
     reason, reference_type, reference_id, negative_override, created_by)
  values (p_org, p_branch, p_product, p_type, p_quantity, v_after,
          p_reason, p_ref_type, p_ref_id, v_after < 0 and p_quantity < 0, p_actor);
  return v_after;
end $$;
