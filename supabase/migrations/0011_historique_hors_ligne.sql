-- =============================================================================
--  QUINCAILLERIE PRO — 0011 Historique téléchargé sur l'appareil
--
--  AJOUTS SEULEMENT : une table, ses déclencheurs et une fonction de lecture.
--  Aucune table, colonne ou donnée existante n'est modifiée ni supprimée, et la
--  synchronisation du catalogue (sync_pull) reste inchangée.
-- =============================================================================
begin;

-- Journal des changements de l'historique. Séparé de « change_log » pour que les
-- appareils pas encore à jour ne changent pas de comportement.
create table public.history_log (
  seq             bigint generated always as identity primary key,
  xid             xid8 not null default pg_current_xact_id(),
  organization_id uuid not null,
  branch_id       uuid,
  entity          text not null,
  row_id          uuid not null,
  changed_at      timestamptz not null default now()
);
create index on public.history_log (organization_id, xid, seq);

alter table public.history_log enable row level security;
revoke all on public.history_log from anon, authenticated;
grant select on public.history_log to authenticated;
create policy read on public.history_log for select to authenticated
  using (organization_id in (select app.member_orgs())
         and (branch_id is null or branch_id in (select app.permitted_branches('stock.view'))));

-- Arguments : nom de l'élément téléchargé, colonne qui donne son identifiant.
-- Un paiement ou une ligne d'achat signale la vente ou l'achat auquel il appartient.
create function app.log_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb := to_jsonb(new);
begin
  insert into history_log (organization_id, branch_id, entity, row_id)
  values ((v->>'organization_id')::uuid, (v->>'branch_id')::uuid, tg_argv[0], (v->>tg_argv[1])::uuid);
  return null;
end $$;
revoke execute on function app.log_history() from public, anon, authenticated;

create trigger history_feed after insert or update on public.sales
  for each row execute function app.log_history('sales', 'id');
create trigger history_feed after insert on public.payments
  for each row execute function app.log_history('sales', 'sale_id');
create trigger history_feed after insert or update on public.purchases
  for each row execute function app.log_history('purchases', 'id');
create trigger history_feed after insert or update on public.purchase_items
  for each row execute function app.log_history('purchases', 'purchase_id');
create trigger history_feed after insert or update on public.suppliers
  for each row execute function app.log_history('suppliers', 'id');
create trigger history_feed after insert or update on public.expense_categories
  for each row execute function app.log_history('expense_categories', 'id');
create trigger history_feed after insert or update on public.expenses
  for each row execute function app.log_history('expenses', 'id');
create trigger history_feed after insert on public.inventory_movements
  for each row execute function app.log_history('movements', 'id');

-- Les lignes déjà là sont inscrites au journal, pour que les appareils les reçoivent.
insert into public.history_log (organization_id, branch_id, entity, row_id)
select organization_id, null::uuid, 'suppliers', id from public.suppliers
union all select organization_id, null::uuid, 'expense_categories', id from public.expense_categories
union all select organization_id, branch_id, 'sales', id from public.sales
union all select organization_id, branch_id, 'purchases', id from public.purchases
union all select organization_id, branch_id, 'expenses', id from public.expenses
union all select organization_id, branch_id, 'movements', id from public.inventory_movements;

-- Changements depuis le curseur, pour une boutique. « security invoker » : le RLS
-- filtre chaque ligne (un vendeur ne reçoit que ses ventes). Les ventes, achats,
-- dépenses et mouvements sont limités aux « p_days » derniers jours, sauf ce qui
-- reste à payer. Aucun coût d'achat par article n'est envoyé.
create function public.sync_history(p_branch uuid, p_after_xid text default '0', p_after_seq bigint default 0,
                                    p_limit int default 200, p_days int default 90)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_org uuid; v_since timestamptz; v_res jsonb;
begin
  select organization_id into v_org from branches where id = p_branch;
  if v_org is null or p_branch not in (select app.permitted_branches('stock.view')) then
    raise exception 'Accès refusé à cette boutique.' using errcode = '42501';
  end if;
  v_since := now() - make_interval(days => least(greatest(p_days, 1), 365));

  with batch as (
    select h.entity, h.row_id, h.xid, h.seq from history_log h
     where h.organization_id = v_org
       and (h.branch_id is null or h.branch_id = p_branch)
       and (h.xid, h.seq) > (p_after_xid::xid8, p_after_seq)
       and h.xid < pg_snapshot_xmin(pg_current_snapshot())
     order by h.xid, h.seq
     limit least(greatest(p_limit, 1), 500)
  ), last as (
    select xid, seq from batch order by xid desc, seq desc limit 1
  )
  select jsonb_build_object(
    'after_xid', coalesce((select xid::text from last), p_after_xid),
    'after_seq', coalesce((select seq from last), p_after_seq),
    'count', (select count(*) from batch),
    'sales', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.line_no) from sale_items i where i.sale_id = s.id), '[]'),
        'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.paid_at) from payments p where p.sale_id = s.id), '[]')))
        from sales s
        where s.branch_id = p_branch and s.id in (select row_id from batch where entity = 'sales')
          and (s.sold_at >= v_since or s.balance_due > 0)), '[]'),
    'purchases', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object(
        'items', coalesce((select jsonb_agg(to_jsonb(i) - 'unit_cost' - 'line_total') from purchase_items i
                            where i.purchase_id = a.id), '[]')))
        from purchases a
        where a.branch_id = p_branch and a.id in (select row_id from batch where entity = 'purchases')
          and (a.ordered_at >= v_since or a.paid_total < a.total)), '[]'),
    'suppliers', coalesce((select jsonb_agg(to_jsonb(t)) from suppliers t
        where t.id in (select row_id from batch where entity = 'suppliers')), '[]'),
    'expense_categories', coalesce((select jsonb_agg(to_jsonb(t)) from expense_categories t
        where t.id in (select row_id from batch where entity = 'expense_categories')), '[]'),
    'expenses', coalesce((select jsonb_agg(to_jsonb(t)) from expenses t
        where t.branch_id = p_branch and t.id in (select row_id from batch where entity = 'expenses')
          and t.spent_on >= v_since::date), '[]'),
    'movements', coalesce((select jsonb_agg(to_jsonb(t)) from inventory_movements t
        where t.branch_id = p_branch and t.id in (select row_id from batch where entity = 'movements')
          and t.created_at >= v_since), '[]')
  ) into v_res;
  return v_res;
end $$;

revoke execute on function public.sync_history(uuid, text, bigint, int, int) from public, anon, authenticated;
grant execute on function public.sync_history(uuid, text, bigint, int, int) to authenticated;

commit;
