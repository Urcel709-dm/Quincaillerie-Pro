-- =============================================================================
--  QUINCAILLERIE PRO — 0007 Synchronisation hors connexion et rapports
-- =============================================================================

-- -----------------------------------------------------------------------------
--  Exécution d'une opération reçue d'un appareil
-- -----------------------------------------------------------------------------
create function app.run_operation(p_actor uuid, p_type text, p_payload jsonb, p_resolver uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid;
begin
  if p_type = 'sale.create' then
    return app.create_sale(p_actor, p_payload, p_resolver);
  elsif p_type = 'sale.payment' then
    return app.record_sale_payment(p_actor, p_payload, p_resolver);
  elsif p_type = 'expense.create' then
    return app.create_expense(p_actor, p_payload, p_resolver);
  elsif p_type = 'customer.create' then
    select organization_id into v_org from branches where id = (p_payload->>'branch_id')::uuid;
    perform app.require(p_actor, v_org, 'customers.manage');
    insert into customers (id, organization_id, name, phone, address)
    values ((p_payload->>'customer_id')::uuid, v_org, p_payload->>'name', p_payload->>'phone', p_payload->>'address')
    on conflict (id) do nothing;
    return jsonb_build_object('customer_id', p_payload->>'customer_id');
  end if;
  raise exception 'Opération inconnue : %.', p_type using errcode = '22023';
end $$;

-- p_ops : [{ "op_id": uuid, "type": "sale.create", "payload": {…} }]
-- Les opérations sont traitées dans l'ordre ; l'échec de l'une n'annule pas les
-- autres, et rien n'est écrasé ni perdu silencieusement.
create function public.sync_push(p_device uuid, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_dev device_registrations; v_op jsonb; v_id uuid; v_prev sync_operations; v_payload jsonb;
  v_result jsonb; v_status text; v_code text; v_msg text; v_out jsonb := '[]';
begin
  select * into v_dev from device_registrations where id = p_device;
  if not found or v_dev.revoked_at is not null
     or v_dev.organization_id not in (select app.member_orgs()) then
    raise exception 'Appareil non autorisé.' using errcode = '42501';
  end if;
  if coalesce(jsonb_array_length(p_ops), 0) > 200 then
    raise exception 'Lot trop volumineux (200 opérations maximum).' using errcode = '22023';
  end if;
  perform app.require(auth.uid(), v_dev.organization_id, 'sales.create', v_dev.branch_id);

  for v_op in select value from jsonb_array_elements(p_ops) loop
    v_id := (v_op->>'op_id')::uuid;
    select * into v_prev from sync_operations where id = v_id;
    if found then
      if v_prev.organization_id <> v_dev.organization_id then
        raise exception 'Identifiant d''opération invalide.' using errcode = '42501';
      end if;
      v_out := v_out || jsonb_build_object('op_id', v_id,
        'status', v_prev.status, 'error_code', v_prev.error_code,
        'message', v_prev.error_message, 'result', v_prev.result);
      continue;
    end if;

    -- La boutique et l'appareil sont imposés par le serveur.
    v_payload := ((v_op->'payload') - '_accept_negative')
                 || jsonb_build_object('branch_id', v_dev.branch_id, 'device_id', v_dev.id);
    v_result := null; v_code := null; v_msg := null;
    begin
      if v_op->>'type' = 'sale.payment' and not exists (
           select 1 from sales where id = (v_payload->>'sale_id')::uuid and branch_id = v_dev.branch_id) then
        raise exception 'La vente à régler n''est pas encore synchronisée.' using errcode = 'QP010';
      end if;
      v_result := app.run_operation(auth.uid(), v_op->>'type', v_payload);
      v_status := 'applied';
    exception
      when serialization_failure or deadlock_detected or lock_not_available then
        -- Incident passager : rien n'est enregistré, l'appareil réessaiera.
        v_out := v_out || jsonb_build_object('op_id', v_id, 'status', 'retry');
        continue;
      when others then
        get stacked diagnostics v_msg = message_text;
        v_code := sqlstate;
        v_status := case when v_code like 'QP%' then 'conflict' else 'rejected' end;
    end;

    insert into sync_operations (id, organization_id, branch_id, device_id, user_id, type, payload,
                                 status, error_code, error_message, result)
    values (v_id, v_dev.organization_id, v_dev.branch_id, v_dev.id, auth.uid(), v_op->>'type', v_payload,
            v_status, v_code, v_msg, v_result)
    on conflict (id) do nothing;   -- deux envois simultanés du même lot
    v_out := v_out || jsonb_build_object('op_id', v_id, 'status', v_status,
      'error_code', v_code, 'message', v_msg, 'result', v_result);
  end loop;

  update device_registrations set last_seen_at = now() where id = p_device;
  return v_out;
end $$;

-- p_action : 'retry' (réessayer tel quel), 'accept' (dérogation du responsable :
-- stock négatif, prix ou date), 'discard' (abandon motivé).
create function public.resolve_sync_operation(p_op uuid, p_action text, p_note text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v sync_operations; v_result jsonb; v_code text; v_msg text;
begin
  select * into v from sync_operations where id = p_op for update;
  if not found then raise exception 'Opération introuvable.' using errcode = '42501'; end if;
  perform app.require(auth.uid(), v.organization_id, 'sync.resolve', v.branch_id);
  if v.status not in ('conflict', 'rejected') then
    raise exception 'Opération déjà traitée.' using errcode = 'QP010';
  end if;
  if p_action not in ('retry', 'accept', 'discard') or coalesce(length(btrim(p_note)), 0) < 3 then
    raise exception 'Action et commentaire obligatoires.' using errcode = '22023';
  end if;

  if p_action = 'discard' then
    update sync_operations set status = 'discarded', resolved_by = auth.uid(), resolved_at = now(),
      resolution_note = p_note where id = p_op;
    return jsonb_build_object('status', 'discarded');
  end if;

  begin
    v_result := app.run_operation(v.user_id, v.type,
      case when p_action = 'accept' then v.payload || '{"_accept_negative": true}' else v.payload end,
      case when p_action = 'accept' then auth.uid() end);
    update sync_operations set status = 'applied', result = v_result, error_code = null, error_message = null,
      attempts = attempts + 1, resolved_by = auth.uid(), resolved_at = now(), resolution_note = p_note
     where id = p_op;
    return jsonb_build_object('status', 'applied', 'result', v_result);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    v_code := sqlstate;
  end;
  update sync_operations set attempts = attempts + 1, error_code = v_code, error_message = v_msg,
    status = case when v_code like 'QP%' then 'conflict' else 'rejected' end
   where id = p_op;
  return jsonb_build_object('status', 'conflict', 'error_code', v_code, 'message', v_msg);
end $$;

-- Changements depuis le curseur. « security invoker » : le RLS filtre les
-- lignes ; un appareil ne reçoit que ce que son utilisateur a le droit de voir.
create function public.sync_pull(p_branch uuid, p_after_xid text default '0', p_after_seq bigint default 0,
                                 p_limit int default 500)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_org uuid; v_res jsonb;
begin
  select organization_id into v_org from branches where id = p_branch;
  if v_org is null or p_branch not in (select app.permitted_branches('stock.view')) then
    raise exception 'Accès refusé à cette boutique.' using errcode = '42501';
  end if;

  with batch as (
    select c.entity, c.row_id, c.xid, c.seq from change_log c
     where c.organization_id = v_org
       and (c.branch_id is null or c.branch_id = p_branch)
       and (c.xid, c.seq) > (p_after_xid::xid8, p_after_seq)
       -- uniquement les transactions terminées : aucun trou possible
       and c.xid < pg_snapshot_xmin(pg_current_snapshot())
     order by c.xid, c.seq
     limit least(greatest(p_limit, 1), 2000)
  ), last as (
    select xid, seq from batch order by xid desc, seq desc limit 1
  )
  select jsonb_build_object(
    'after_xid', coalesce((select xid::text from last), p_after_xid),
    'after_seq', coalesce((select seq from last), p_after_seq),
    'count', (select count(*) from batch),
    'categories', coalesce((select jsonb_agg(to_jsonb(t)) from categories t
        where t.id in (select row_id from batch where entity = 'categories')), '[]'),
    'products', coalesce((select jsonb_agg(to_jsonb(t)) from products t
        where t.id in (select row_id from batch where entity = 'products')), '[]'),
    'product_units', coalesce((select jsonb_agg(to_jsonb(t)) from product_units t
        where t.id in (select row_id from batch where entity = 'product_units')), '[]'),
    'branch_products', coalesce((select jsonb_agg(to_jsonb(t)) from branch_products t
        where t.branch_id = p_branch
          and t.product_id in (select row_id from batch where entity = 'branch_products')), '[]'),
    'customers', coalesce((select jsonb_agg(to_jsonb(t)) from customers t
        where t.id in (select row_id from batch where entity = 'customers')), '[]'),
    'exchange_rates', coalesce((select jsonb_agg(to_jsonb(t)) from exchange_rates t
        where t.id in (select row_id from batch where entity = 'exchange_rates')), '[]')
  ) into v_res;
  return v_res;
end $$;

-- -----------------------------------------------------------------------------
--  Rapports : une ligne PAR DEVISE. Aucune addition CDF + USD.
--
--  Les retours et annulations comptent à leur propre date (contrepassation) :
--  le rapport d'un jour passé ne change pas après coup.
-- -----------------------------------------------------------------------------
create function public.report_summary(p_org uuid, p_from date, p_to date, p_branch uuid default null)
returns table (
  currency public.currency_code,
  sales_count bigint,
  sales_total numeric,          -- ventes émises
  returns_total numeric,        -- retours et annulations
  net_sales numeric,
  collected numeric,            -- argent réellement reçu, moins monnaie et remboursements
  credit_granted numeric,       -- part non encaissée au moment de la vente
  receivables numeric,          -- créances en cours (à ce jour)
  expenses numeric,
  cost_of_sales numeric,        -- nul sans la permission « voir les coûts »
  gross_profit numeric,
  net_profit numeric,
  lines_without_cost bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_branches uuid[]; v_costs boolean; v_tz text; v_start timestamptz; v_end timestamptz;
begin
  select array_agg(b.id) into v_branches from branches b
   where b.organization_id = p_org and (p_branch is null or b.id = p_branch)
     and app.user_can(auth.uid(), p_org, 'reports.view', b.id);
  if v_branches is null then
    raise exception 'Accès refusé aux rapports.' using errcode = '42501';
  end if;
  select bool_and(app.user_can(auth.uid(), p_org, 'products.view_cost', b)) into v_costs from unnest(v_branches) b;
  select timezone into v_tz from organizations where id = p_org;
  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;

  return query
  with
  s as (
    select s.currency as cur, count(*) as n, sum(s.total) as total, sum(s.credit_amount) as credit
      from sales s where s.branch_id = any(v_branches) and s.sold_at >= v_start and s.sold_at < v_end
     group by 1),
  r as (
    select r.currency as cur, sum(r.total) as total
      from sale_returns r where r.branch_id = any(v_branches) and r.created_at >= v_start and r.created_at < v_end
     group by 1),
  pay as (
    select p.currency as cur, sum(case when p.kind = 'payment' then p.amount else -p.amount end) as total
      from payments p where p.branch_id = any(v_branches) and p.paid_at >= v_start and p.paid_at < v_end
     group by 1),
  due as (
    select s.currency as cur, sum(s.balance_due) as total
      from sales s where s.branch_id = any(v_branches) and s.balance_due > 0 group by 1),
  exp as (
    select x.cur, sum(x.amount) as total from (
      select e.currency as cur, e.amount from expenses e
       where e.branch_id = any(v_branches) and e.spent_on between p_from and p_to
      union all
      select e.currency, -e.amount from expenses e
       where e.branch_id = any(v_branches) and e.cancelled_at >= v_start and e.cancelled_at < v_end
    ) x group by 1),
  cost as (
    select x.cur, sum(x.cost) as total, count(*) filter (where x.cost is null) as missing from (
      select s.currency as cur, c.line_cost_sale_currency as cost
        from sales s join sale_items i on i.sale_id = s.id join sale_item_costs c on c.sale_item_id = i.id
       where s.branch_id = any(v_branches) and s.sold_at >= v_start and s.sold_at < v_end
      union all
      -- coût réintégré seulement pour la marchandise remise en stock
      select sr.currency, -round(c.line_cost_sale_currency * ri.quantity / i.quantity, 2)
        from sale_returns sr
        join sale_return_items ri on ri.return_id = sr.id
        join sale_items i on i.id = ri.sale_item_id
        join sale_item_costs c on c.sale_item_id = i.id
       where sr.branch_id = any(v_branches) and sr.created_at >= v_start and sr.created_at < v_end
         and ri.restocked
    ) x group by 1),
  d as (select unnest(enum_range(null::currency_code)) as cur)
  select d.cur,
    coalesce(s.n, 0),
    coalesce(s.total, 0),
    coalesce(r.total, 0),
    coalesce(s.total, 0) - coalesce(r.total, 0),
    coalesce(pay.total, 0),
    coalesce(s.credit, 0),
    coalesce(due.total, 0),
    coalesce(exp.total, 0),
    case when v_costs then coalesce(cost.total, 0) end,
    case when v_costs then coalesce(s.total, 0) - coalesce(r.total, 0) - coalesce(cost.total, 0) end,
    case when v_costs then coalesce(s.total, 0) - coalesce(r.total, 0) - coalesce(cost.total, 0) - coalesce(exp.total, 0) end,
    case when v_costs then coalesce(cost.missing, 0) end
  from d
  left join s    on s.cur = d.cur
  left join r    on r.cur = d.cur
  left join pay  on pay.cur = d.cur
  left join due  on due.cur = d.cur
  left join exp  on exp.cur = d.cur
  left join cost on cost.cur = d.cur
  order by d.cur;
end $$;

create function public.report_product_sales(p_org uuid, p_from date, p_to date, p_branch uuid default null,
                                            p_least boolean default false, p_limit int default 20)
returns table (product_id uuid, product_name text, quantity numeric, amount_cdf numeric, amount_usd numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_branches uuid[]; v_tz text;
begin
  select array_agg(b.id) into v_branches from branches b
   where b.organization_id = p_org and (p_branch is null or b.id = p_branch)
     and app.user_can(auth.uid(), p_org, 'reports.view', b.id);
  if v_branches is null then raise exception 'Accès refusé aux rapports.' using errcode = '42501'; end if;
  select timezone into v_tz from organizations where id = p_org;

  return query
  with sold as (
    select i.product_id as pid, s.currency as cur,
           (i.quantity - coalesce((select sum(ri.quantity) from sale_return_items ri where ri.sale_item_id = i.id), 0))
             as qty, i.quantity as q0, i.unit_factor as f, i.line_total as total
      from sales s join sale_items i on i.sale_id = s.id
     where s.branch_id = any(v_branches)
       and s.sold_at >= p_from::timestamp at time zone v_tz
       and s.sold_at <  (p_to + 1)::timestamp at time zone v_tz)
  select pr.id, pr.name,
         coalesce(sum(x.qty * x.f), 0) as quantity,
         coalesce(sum(round(x.total * x.qty / x.q0, 2)) filter (where x.cur = 'CDF'), 0),
         coalesce(sum(round(x.total * x.qty / x.q0, 2)) filter (where x.cur = 'USD'), 0)
    from products pr left join sold x on x.pid = pr.id
   where pr.organization_id = p_org and pr.archived_at is null
   group by pr.id, pr.name
   order by case when p_least then coalesce(sum(x.qty * x.f), 0) end asc,
            case when not p_least then coalesce(sum(x.qty * x.f), 0) end desc,
            pr.name
   limit least(greatest(p_limit, 1), 500);
end $$;

-- Statistiques globales : aucun accès aux données commerciales détaillées.
create function public.platform_overview()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not app.is_platform_admin() then raise exception 'Réservé à la plateforme.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'organizations', (select count(*) from organizations),
    'suspended', (select count(*) from organizations where status = 'suspended'),
    'branches', (select count(*) from branches),
    'users', (select count(*) from profiles),
    'sales_last_30_days', (select count(*) from sales where sold_at > now() - interval '30 days'));
end $$;

create function public.platform_set_organization_status(p_org uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.is_platform_admin() then raise exception 'Réservé à la plateforme.' using errcode = '42501'; end if;
  update organizations set status = p_status where id = p_org;
end $$;

-- -----------------------------------------------------------------------------
--  Vues (security_invoker : le RLS de l'appelant s'applique)
-- -----------------------------------------------------------------------------
create view public.v_receivables with (security_invoker = on) as
select s.organization_id, s.branch_id, s.id as sale_id, s.number, s.customer_id, c.name as customer_name,
       c.phone, s.currency, s.total as initial_amount, s.paid_total, s.returned_total, s.balance_due,
       s.sold_at, s.due_date, (s.due_date < current_date) as overdue
  from public.sales s join public.customers c on c.id = s.customer_id
 where s.balance_due > 0;

create view public.v_supplier_debts with (security_invoker = on) as
select p.organization_id, p.branch_id, p.id as purchase_id, p.number, p.supplier_id, s.name as supplier_name,
       p.currency, p.total, p.received_value, p.paid_total,
       greatest(p.received_value - p.paid_total, 0) as debt,
       greatest(p.paid_total - p.received_value, 0) as advance, p.due_date
  from public.purchases p join public.suppliers s on s.id = p.supplier_id
 where p.status <> 'cancelled' and p.received_value <> p.paid_total;

create view public.v_low_stock with (security_invoker = on) as
select bp.organization_id, bp.branch_id, bp.product_id, p.name, p.unit, bp.quantity, bp.min_stock
  from public.branch_products bp join public.products p on p.id = bp.product_id
 where p.archived_at is null and bp.quantity <= bp.min_stock;

create view public.v_stock_value with (security_invoker = on) as
select bp.organization_id, bp.branch_id, c.currency,
       sum(round(greatest(bp.quantity, 0) * c.average_cost, 2)) as value,
       count(*) as products
  from public.branch_products bp
  join public.branch_product_costs c on c.branch_id = bp.branch_id and c.product_id = bp.product_id
 group by bp.organization_id, bp.branch_id, c.currency;
