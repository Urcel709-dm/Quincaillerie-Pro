-- =============================================================================
--  QUINCAILLERIE PRO — 0004 Journal d'audit, idempotence, synchronisation
-- =============================================================================

-- -----------------------------------------------------------------------------
--  Audit : auteur, date, entité, valeurs avant / après
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid not null,
  branch_id       uuid,
  actor_id        uuid,
  action          text not null,              -- INSERT, UPDATE, DELETE
  entity          text not null,
  entity_id       text,
  before          jsonb,
  after           jsonb,
  created_at      timestamptz not null default now()
);
create index on public.audit_logs (organization_id, created_at desc);
create index on public.audit_logs (entity, entity_id);
create trigger append_only before update or delete on public.audit_logs for each row execute function app.forbid_change();

create function app.audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  -- Une mise à jour qui ne change que l'horodatage ou le stock courant n'est
  -- pas journalisée ici : le stock a déjà son propre journal.
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'quantity') = (v_new - 'updated_at' - 'quantity') then
    return null;
  end if;
  insert into audit_logs (organization_id, branch_id, actor_id, action, entity, entity_id, before, after)
  values (
    coalesce((v_row->>'organization_id')::uuid, (v_row->>'id')::uuid),
    (v_row->>'branch_id')::uuid,
    auth.uid(), tg_op, tg_table_name,
    coalesce(v_row->>'id', v_row->>'product_id', v_row->>'member_id', v_row->>'permission'),
    v_old, v_new);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'organizations','branches','organization_members','member_branches','role_permissions',
    'app_settings','categories','products','product_costs','product_units',
    'customers','suppliers','exchange_rates','cash_sessions','cash_transactions',
    'sales','payments','sale_returns','invoices','purchases','supplier_payments','expenses',
    'stock_transfers','stock_counts','device_registrations']
  loop
    execute format('create trigger audit after insert or update or delete on public.%I
                    for each row execute function app.audit()', t);
  end loop;
end $$;

-- Paramètres d'un produit en boutique (prix local, seuil) : à la modification.
create trigger audit after update on public.branch_products
  for each row execute function app.audit();

-- Mouvements manuels de stock uniquement : les autres sont déjà tracés par
-- leur vente, achat ou transfert.
create trigger audit after insert on public.inventory_movements
  for each row when (new.type in ('initial','entry','exit','adjustment','loss','damaged','count') or new.negative_override)
  execute function app.audit();

-- -----------------------------------------------------------------------------
--  Idempotence : une même clé ne produit qu'un seul effet
-- -----------------------------------------------------------------------------
create table public.idempotency_keys (
  organization_id uuid not null,
  key             text not null check (length(key) between 8 and 120),
  operation       text not null,
  request_hash    text not null,
  result          jsonb,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  primary key (organization_id, key)
);

-- Renvoie le résultat déjà produit, ou NULL si l'opération est à exécuter.
-- L'insertion « on conflict » fait attendre un doublon simultané jusqu'à la
-- fin de la première transaction.
create function app.idem_claim(p_org uuid, p_key text, p_operation text, p_request jsonb, p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v idempotency_keys;
  v_hash text := md5(p_request::text);
begin
  if p_key is null then
    raise exception 'Clé d''idempotence obligatoire.' using errcode = '22023';
  end if;
  insert into idempotency_keys (organization_id, key, operation, request_hash, created_by)
  values (p_org, p_key, p_operation, v_hash, p_actor)
  on conflict do nothing;
  if found then
    return null;
  end if;
  select * into v from idempotency_keys where organization_id = p_org and key = p_key;
  if v.operation <> p_operation or v.request_hash <> v_hash then
    raise exception 'Clé d''idempotence déjà utilisée pour une autre opération.' using errcode = 'QP004';
  end if;
  return v.result || jsonb_build_object('duplicate', true);
end $$;

create function app.idem_store(p_org uuid, p_key text, p_result jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  update idempotency_keys set result = p_result where organization_id = p_org and key = p_key;
  select p_result || jsonb_build_object('duplicate', false);
$$;

-- -----------------------------------------------------------------------------
--  Synchronisation montante : état de chaque opération envoyée par un appareil
-- -----------------------------------------------------------------------------
create table public.sync_operations (
  id              uuid primary key,             -- généré par l'appareil
  organization_id uuid not null,
  branch_id       uuid not null,
  device_id       uuid not null,
  user_id         uuid not null references public.profiles(id),
  type            text not null,
  payload         jsonb not null,
  status          text not null check (status in ('applied', 'conflict', 'rejected', 'discarded')),
  error_code      text,
  error_message   text,
  result          jsonb,
  attempts        int not null default 1,
  received_at     timestamptz not null default now(),
  resolved_by     uuid references public.profiles(id),
  resolved_at     timestamptz,
  resolution_note text,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, device_id) references public.device_registrations (organization_id, id)
);
create index on public.sync_operations (branch_id, status) where status in ('conflict', 'rejected');

-- -----------------------------------------------------------------------------
--  Synchronisation descendante : journal des changements
--
--  Le curseur porte sur l'identifiant de transaction, pas sur une simple
--  séquence : deux transactions simultanées peuvent valider dans le désordre,
--  et un curseur sur la seule séquence sauterait alors des lignes.
-- -----------------------------------------------------------------------------
create table public.change_log (
  seq             bigint generated always as identity primary key,
  xid             xid8 not null default pg_current_xact_id(),
  organization_id uuid not null,
  branch_id       uuid,
  entity          text not null,
  row_id          uuid not null,
  changed_at      timestamptz not null default now()
);
create index on public.change_log (organization_id, xid, seq);

create function app.log_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb := to_jsonb(new);
begin
  insert into change_log (organization_id, branch_id, entity, row_id)
  values ((v->>'organization_id')::uuid,
          case when tg_table_name = 'branch_products' then (v->>'branch_id')::uuid end,
          tg_table_name,
          case when tg_table_name = 'branch_products' then (v->>'product_id')::uuid else (v->>'id')::uuid end);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['categories','products','product_units','branch_products','customers','exchange_rates']
  loop
    execute format('create trigger change_feed after insert or update on public.%I
                    for each row execute function app.log_change()', t);
  end loop;
end $$;
