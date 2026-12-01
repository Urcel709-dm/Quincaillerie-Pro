-- =============================================================================
--  QUINCAILLERIE PRO — 0003 Tiers, devises, caisse, ventes, achats, dépenses
--
--  Règles d'argent (cahier des charges §4) :
--    · tous les montants en NUMERIC, toujours accompagnés de leur devise ;
--    · un taux = nombre de CDF pour 1 USD, saisi à la main, jamais modifié ;
--    · toute conversion conserve le taux, le montant d'origine et le converti ;
--    · une erreur se corrige par contrepassation, jamais par suppression.
-- =============================================================================

create type public.payment_kind  as enum ('payment', 'change', 'refund');
create type public.cash_kind     as enum ('sale_payment', 'change', 'refund', 'expense', 'expense_reversal',
                                          'supplier_payment', 'manual_in', 'manual_out');
create type public.purchase_status as enum ('draft', 'ordered', 'partially_received', 'received', 'cancelled');

create table public.customers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name            text not null check (length(btrim(name)) between 2 and 120),
  phone           text,
  email           text,
  address         text,
  note            text,
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create index on public.customers (organization_id, lower(name));
create index on public.customers (organization_id, phone);

create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name            text not null check (length(btrim(name)) between 2 and 120),
  contact_name    text,
  phone           text,
  email           text,
  address         text,
  note            text,
  archived_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);

create table public.exchange_rates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  cdf_per_usd     numeric(18,6) not null check (cdf_per_usd > 0),
  effective_at    timestamptz not null default now(),
  note            text,
  created_by      uuid not null default auth.uid() references public.profiles(id),
  created_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create index on public.exchange_rates (organization_id, effective_at desc);
create trigger append_only before update or delete on public.exchange_rates for each row execute function app.forbid_change();

create table public.device_registrations (
  id              uuid primary key,                  -- généré par l'appareil
  organization_id uuid not null,
  branch_id       uuid not null,
  user_id         uuid not null references public.profiles(id),
  label           text not null,
  code            text not null,                     -- préfixe des numéros provisoires
  platform        text,
  last_seen_at    timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

-- -----------------------------------------------------------------------------
--  Caisse : une session ouverte par boutique, devise et tiroir
-- -----------------------------------------------------------------------------
create table public.cash_sessions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  currency        public.currency_code not null,
  register_label  text not null default 'Principale',
  status          text not null default 'open' check (status in ('open', 'closed')),
  opening_amount  numeric(18,2) not null check (opening_amount >= 0),
  opened_by       uuid not null references public.profiles(id),
  opened_at       timestamptz not null default now(),
  expected_amount numeric(18,2),
  counted_amount  numeric(18,2),
  difference      numeric(18,2) generated always as (counted_amount - expected_amount) stored,
  difference_note text,
  closed_by       uuid references public.profiles(id),
  closed_at       timestamptz,
  unique (organization_id, id),
  check (status = 'open' or (expected_amount is not null and counted_amount is not null and closed_by is not null)),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create unique index cash_sessions_one_open on public.cash_sessions (branch_id, currency, register_label) where status = 'open';
create index on public.cash_sessions (branch_id, opened_at desc);

create table public.cash_transactions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  session_id      uuid not null,
  kind            public.cash_kind not null,
  amount          numeric(18,2) not null check (amount <> 0),  -- signé : + entrée, − sortie
  currency        public.currency_code not null,
  description     text,
  reference_type  text,
  reference_id    uuid,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, session_id) references public.cash_sessions (organization_id, id)
);
create index on public.cash_transactions (session_id, created_at);
create trigger append_only before update or delete on public.cash_transactions for each row execute function app.forbid_change();

-- -----------------------------------------------------------------------------
--  Ventes
-- -----------------------------------------------------------------------------
create table public.sales (
  id                  uuid primary key,              -- généré par l'appareil
  organization_id     uuid not null,
  branch_id           uuid not null,
  number              text not null,                 -- numéro officiel, attribué par le serveur
  provisional_number  text,                          -- imprimé hors connexion
  customer_id         uuid,
  seller_id           uuid not null references public.profiles(id),
  status              text not null default 'completed' check (status in ('completed', 'cancelled')),
  currency            public.currency_code not null,
  exchange_rate_id    uuid,
  subtotal            numeric(18,2) not null default 0 check (subtotal >= 0),
  discount_total      numeric(18,2) not null default 0 check (discount_total >= 0),
  total               numeric(18,2) not null default 0 check (total >= 0),
  paid_total          numeric(18,2) not null default 0,
  returned_total      numeric(18,2) not null default 0 check (returned_total >= 0),
  rounding_adjustment numeric(18,2) not null default 0,
  credit_amount       numeric(18,2) not null default 0 check (credit_amount >= 0),  -- solde à la vente
  balance_due         numeric(18,2) generated always as (total - returned_total - paid_total) stored,
  due_date            date,
  device_id           uuid,
  sold_at             timestamptz not null,
  received_at         timestamptz not null default now(),
  note                text,
  unique (organization_id, id),
  unique (organization_id, number),
  check (total = subtotal - discount_total),
  check (total - returned_total - paid_total >= 0),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, customer_id)      references public.customers (organization_id, id),
  foreign key (organization_id, exchange_rate_id) references public.exchange_rates (organization_id, id),
  foreign key (organization_id, device_id)        references public.device_registrations (organization_id, id)
);
create index on public.sales (branch_id, sold_at desc);
create index on public.sales (organization_id, sold_at desc);
create index on public.sales (customer_id) where customer_id is not null;
create index sales_receivables on public.sales (organization_id, due_date) where total - returned_total - paid_total > 0;

-- Instantané de chaque article : la fiche produit peut changer ensuite.
create table public.sale_items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  sale_id           uuid not null,
  line_no           int  not null,
  product_id        uuid not null,
  product_name      text not null,
  sku               text,
  unit_label        text not null,
  unit_factor       numeric(14,3) not null default 1 check (unit_factor > 0),
  quantity          numeric(14,3) not null check (quantity > 0),
  unit_price        numeric(18,2) not null check (unit_price >= 0),   -- dans la devise de la vente
  catalog_price     numeric(18,2),
  catalog_currency  public.currency_code,
  discount          numeric(18,2) not null default 0 check (discount >= 0),
  line_total        numeric(18,2) not null check (line_total >= 0),
  unique (organization_id, id),
  unique (sale_id, line_no),
  foreign key (organization_id, sale_id)    references public.sales (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create index on public.sale_items (product_id);
create trigger append_only before update or delete on public.sale_items for each row execute function app.forbid_change();

create table public.sale_item_costs (
  sale_item_id            uuid primary key,
  organization_id         uuid not null,
  branch_id               uuid not null,
  unit_cost               numeric(18,4),              -- coût d'une unité de stock
  cost_currency           public.currency_code,
  line_cost_sale_currency numeric(18,2),              -- nul si coût inconnu
  foreign key (organization_id, sale_item_id) references public.sale_items (organization_id, id),
  foreign key (organization_id, branch_id)    references public.branches (organization_id, id)
);
create trigger append_only before update or delete on public.sale_item_costs for each row execute function app.forbid_change();

-- Paniers préparés (un vendeur prépare, le caissier encaisse). Aucun effet
-- sur le stock ni sur la caisse.
create table public.sale_drafts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  label           text,
  payload         jsonb not null,
  created_by      uuid not null default auth.uid() references public.profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create trigger touch before update on public.sale_drafts for each row execute function app.touch_updated_at();

create table public.payments (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null,
  branch_id             uuid not null,
  sale_id               uuid not null,
  kind                  public.payment_kind not null,
  method                public.payment_method not null,
  amount                numeric(18,2) not null check (amount > 0),
  currency              public.currency_code not null,
  exchange_rate_id      uuid,
  cdf_per_usd           numeric(18,6),
  amount_sale_currency  numeric(18,2) not null check (amount_sale_currency >= 0),
  external_reference    text,
  cash_session_id       uuid,
  received_by           uuid not null references public.profiles(id),
  paid_at               timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, sale_id)          references public.sales (organization_id, id),
  foreign key (organization_id, exchange_rate_id) references public.exchange_rates (organization_id, id),
  foreign key (organization_id, cash_session_id)  references public.cash_sessions (organization_id, id)
);
create index on public.payments (sale_id);
create index on public.payments (branch_id, paid_at desc);
create trigger append_only before update or delete on public.payments for each row execute function app.forbid_change();

-- Retours et annulations : même mécanisme de contrepassation.
create table public.sale_returns (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  sale_id         uuid not null,
  kind            text not null check (kind in ('return', 'cancellation')),
  reason          text not null check (length(btrim(reason)) >= 3),
  currency        public.currency_code not null,
  total           numeric(18,2) not null check (total >= 0),
  refunded        numeric(18,2) not null default 0 check (refunded >= 0),
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, sale_id)   references public.sales (organization_id, id)
);
create index on public.sale_returns (sale_id);
create index on public.sale_returns (branch_id, created_at);

create table public.sale_return_items (
  return_id       uuid not null,
  organization_id uuid not null,
  sale_item_id    uuid not null,
  quantity        numeric(14,3) not null check (quantity > 0),
  amount          numeric(18,2) not null check (amount >= 0),
  restocked       boolean not null default true,
  primary key (return_id, sale_item_id),
  foreign key (organization_id, return_id)    references public.sale_returns (organization_id, id),
  foreign key (organization_id, sale_item_id) references public.sale_items (organization_id, id)
);
create index on public.sale_return_items (sale_item_id);
create trigger append_only before update or delete on public.sale_return_items for each row execute function app.forbid_change();

-- -----------------------------------------------------------------------------
--  Factures : copie historique figée de ce qui a été émis
-- -----------------------------------------------------------------------------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  sale_id         uuid not null unique,
  number          text not null,
  snapshot        jsonb not null,
  status          text not null default 'issued' check (status in ('issued', 'cancelled')),
  issued_at       timestamptz not null default now(),
  cancelled_at    timestamptz,
  unique (organization_id, number),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, sale_id)   references public.sales (organization_id, id)
);
create index on public.invoices (branch_id, issued_at desc);

create function app.protect_invoice() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE'
     or (to_jsonb(new) - 'status' - 'cancelled_at') <> (to_jsonb(old) - 'status' - 'cancelled_at') then
    raise exception 'Une facture émise ne peut pas être modifiée.' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger protect before update or delete on public.invoices for each row execute function app.protect_invoice();

create table public.document_counters (
  organization_id uuid not null,
  branch_id       uuid not null,
  doc_type        text not null,
  year            int  not null,
  last_number     bigint not null,
  primary key (branch_id, doc_type, year),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

-- Numéro unique par boutique : KIN1-2026-000042
create function app.next_number(p_org uuid, p_branch uuid, p_type text, p_at timestamptz)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_year int; v_n bigint; v_code text;
begin
  select extract(year from p_at at time zone o.timezone)::int, b.code
    into v_year, v_code
    from branches b join organizations o on o.id = b.organization_id
   where b.id = p_branch and o.id = p_org;

  insert into document_counters as c (organization_id, branch_id, doc_type, year, last_number)
  values (p_org, p_branch, p_type, v_year, 1)
  on conflict (branch_id, doc_type, year) do update set last_number = c.last_number + 1
  returning last_number into v_n;

  return v_code || '-' || case when p_type = 'invoice' then '' else upper(left(p_type, 2)) || '-' end
         || v_year || '-' || lpad(v_n::text, 6, '0');
end $$;

-- -----------------------------------------------------------------------------
--  Achats fournisseurs
-- -----------------------------------------------------------------------------
create table public.purchases (
  id              uuid primary key,
  organization_id uuid not null,
  branch_id       uuid not null,
  supplier_id     uuid not null,
  number          text not null,
  supplier_reference text,
  status          public.purchase_status not null default 'ordered',
  currency        public.currency_code not null,
  exchange_rate_id uuid,
  total           numeric(18,2) not null default 0 check (total >= 0),
  received_value  numeric(18,2) not null default 0 check (received_value >= 0),
  paid_total      numeric(18,2) not null default 0 check (paid_total >= 0),
  ordered_at      timestamptz not null default now(),
  due_date        date,
  note            text,
  created_by      uuid not null references public.profiles(id),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  check (paid_total <= total),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, supplier_id)      references public.suppliers (organization_id, id),
  foreign key (organization_id, exchange_rate_id) references public.exchange_rates (organization_id, id)
);
create index on public.purchases (branch_id, ordered_at desc);
create index on public.purchases (supplier_id);
create trigger touch before update on public.purchases for each row execute function app.touch_updated_at();

create table public.purchase_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  branch_id       uuid not null,
  purchase_id     uuid not null,
  product_id      uuid not null,
  product_name    text not null,
  quantity        numeric(14,3) not null check (quantity > 0),
  received_qty    numeric(14,3) not null default 0 check (received_qty >= 0),
  unit_cost       numeric(18,4) not null check (unit_cost >= 0),   -- prix d'achat historique
  line_total      numeric(18,2) not null check (line_total >= 0),
  unique (organization_id, id),
  check (received_qty <= quantity),
  foreign key (organization_id, branch_id)   references public.branches (organization_id, id),
  foreign key (organization_id, purchase_id) references public.purchases (organization_id, id),
  foreign key (organization_id, product_id)  references public.products (organization_id, id)
);
create index on public.purchase_items (purchase_id);
create index on public.purchase_items (product_id);

create table public.supplier_payments (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid not null,
  branch_id                uuid not null,
  purchase_id              uuid not null,
  method                   public.payment_method not null,
  amount                   numeric(18,2) not null check (amount > 0),
  currency                 public.currency_code not null,
  exchange_rate_id         uuid,
  cdf_per_usd              numeric(18,6),
  amount_purchase_currency numeric(18,2) not null check (amount_purchase_currency > 0),
  external_reference       text,
  cash_session_id          uuid,
  paid_by                  uuid not null references public.profiles(id),
  paid_at                  timestamptz not null default now(),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, purchase_id)      references public.purchases (organization_id, id),
  foreign key (organization_id, exchange_rate_id) references public.exchange_rates (organization_id, id),
  foreign key (organization_id, cash_session_id)  references public.cash_sessions (organization_id, id)
);
create index on public.supplier_payments (purchase_id);
create trigger append_only before update or delete on public.supplier_payments for each row execute function app.forbid_change();

-- -----------------------------------------------------------------------------
--  Dépenses (séparées des achats de marchandises)
-- -----------------------------------------------------------------------------
create table public.expense_categories (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  name            text not null,
  archived_at     timestamptz,
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.expenses (
  id              uuid primary key,
  organization_id uuid not null,
  branch_id       uuid not null,
  category_id     uuid not null,
  description     text not null check (length(btrim(description)) >= 2),
  amount          numeric(18,2) not null check (amount > 0),
  currency        public.currency_code not null,
  method          public.payment_method not null default 'cash',
  spent_on        date not null default current_date,
  attachment_path text,
  cash_session_id uuid,
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  cancelled_at    timestamptz,
  cancelled_by    uuid references public.profiles(id),
  cancel_reason   text,
  unique (organization_id, id),
  foreign key (organization_id, branch_id)       references public.branches (organization_id, id),
  foreign key (organization_id, category_id)     references public.expense_categories (organization_id, id),
  foreign key (organization_id, cash_session_id) references public.cash_sessions (organization_id, id)
);
create index on public.expenses (branch_id, spent_on desc);

create trigger touch before update on public.customers for each row execute function app.touch_updated_at();
create trigger touch before update on public.suppliers for each row execute function app.touch_updated_at();
