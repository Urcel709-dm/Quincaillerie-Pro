-- =============================================================================
--  QUINCAILLERIE PRO — 0006 Fonctions métier transactionnelles
--
--  Chaque fonction publique = une transaction atomique qui
--    1. vérifie la permission du compte connecté ;
--    2. ignore un doublon (clé d'idempotence) ;
--    3. écrit ensemble les ventes, mouvements, paiements et écritures de caisse.
--
--  Codes d'erreur métier (repris par la synchronisation comme « conflits ») :
--    QP001 stock insuffisant        QP006 taux de change manquant
--    QP002 prix différent           QP007 produit indisponible
--    QP003 caisse non ouverte       QP008 client requis pour le crédit
--    QP004 clé d'idempotence        QP009 remboursement / montant incohérent
--    QP005 date hors limites        QP010 état incompatible
-- =============================================================================

-- -----------------------------------------------------------------------------
--  Outils internes
-- -----------------------------------------------------------------------------
create function app.setting_num(p_org uuid, p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select (value #>> '{}')::numeric from app_settings
      where organization_id = p_org and branch_id is null and key = p_key),
    p_default)
$$;

-- Écart d'arrondi accepté lors d'un règlement.
create function app.tolerance(p_org uuid, p_currency public.currency_code) returns numeric
language sql stable security definer set search_path = public, pg_temp as $$
  select app.setting_num(p_org, 'money.tolerance.' || p_currency::text,
                         case p_currency when 'CDF' then 50 else 0.01 end)
$$;

create function app.convert(p_amount numeric, p_from public.currency_code, p_to public.currency_code,
                            p_cdf_per_usd numeric, p_scale int default 2)
returns numeric language plpgsql immutable as $$
begin
  if p_from = p_to then return round(p_amount, p_scale); end if;
  if p_cdf_per_usd is null then
    raise exception 'Aucun taux de change pour convertir % en %.', p_from, p_to using errcode = 'QP006';
  end if;
  if p_from = 'USD' then return round(p_amount * p_cdf_per_usd, p_scale); end if;
  return round(p_amount / p_cdf_per_usd, p_scale);
end $$;

-- Taux désigné, sinon dernier taux validé à la date donnée (peut être vide).
create function app.rate(p_org uuid, p_rate_id uuid, p_at timestamptz default now(),
                         out rate_id uuid, out cdf_per_usd numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_rate_id is not null then
    select r.id, r.cdf_per_usd into rate_id, cdf_per_usd
      from exchange_rates r where r.id = p_rate_id and r.organization_id = p_org;
    if not found then
      raise exception 'Taux de change inconnu.' using errcode = 'QP006';
    end if;
  else
    select r.id, r.cdf_per_usd into rate_id, cdf_per_usd
      from exchange_rates r
     where r.organization_id = p_org and r.effective_at <= p_at
     order by r.effective_at desc, r.created_at desc limit 1;
  end if;
end $$;

create function app.allowed(p_actor uuid, p_resolver uuid, p_org uuid, p_perm text, p_branch uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select app.user_can(p_actor, p_org, p_perm, p_branch)
      or (p_resolver is not null and app.user_can(p_resolver, p_org, p_perm, p_branch))
$$;

-- Taux d'une vente ou d'un règlement : celui en vigueur à ce moment-là. En
-- choisir un autre revient à changer le prix et demande la même dérogation.
create function app.checked_rate(p_actor uuid, p_resolver uuid, p_org uuid, p_branch uuid,
                                 p_rate_id uuid, p_at timestamptz, out rate_id uuid, out cdf_per_usd numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_current uuid;
begin
  select r.rate_id, r.cdf_per_usd into rate_id, cdf_per_usd from app.rate(p_org, null, p_at) r;
  if p_rate_id is null or p_rate_id is not distinct from rate_id then return; end if;
  v_current := rate_id;
  select r.rate_id, r.cdf_per_usd into rate_id, cdf_per_usd from app.rate(p_org, p_rate_id, p_at) r;
  if not app.allowed(p_actor, p_resolver, p_org, 'sales.price_override', p_branch) then
    raise exception 'Le taux de change utilisé n''est pas celui en vigueur.' using errcode = 'QP006';
  end if;
end $$;

create function app.is_owner(p_user uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from organization_members
                  where user_id = p_user and organization_id = p_org and role = 'owner' and status = 'active')
$$;

-- Écriture de caisse dans la session ouverte de la bonne devise.
create function app.cash_entry(
  p_actor uuid, p_org uuid, p_branch uuid, p_session uuid, p_kind public.cash_kind,
  p_amount numeric, p_currency public.currency_code, p_description text,
  p_ref_type text, p_ref_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_session uuid; v_count int;
begin
  if p_session is null then
    select count(*) into v_count from cash_sessions
     where branch_id = p_branch and currency = p_currency and status = 'open';
    if v_count > 1 then
      raise exception 'Plusieurs caisses % ouvertes : précisez laquelle.', p_currency using errcode = 'QP003';
    end if;
  end if;
  -- « for share » : la clôture attend la fin des encaissements en cours.
  select id into v_session from cash_sessions
   where organization_id = p_org and branch_id = p_branch and currency = p_currency
     and status = 'open' and (p_session is null or id = p_session)
     for share;
  if v_session is null then
    raise exception 'Aucune caisse % ouverte dans cette boutique.', p_currency using errcode = 'QP003';
  end if;
  insert into cash_transactions (organization_id, branch_id, session_id, kind, amount, currency,
                                 description, reference_type, reference_id, created_by)
  values (p_org, p_branch, v_session, p_kind, p_amount, p_currency, p_description, p_ref_type, p_ref_id, p_actor);
  return v_session;
end $$;

-- Intègre une entrée de marchandise au coût moyen pondéré.
-- À appeler AVANT le mouvement de stock.
create function app.merge_cost(p_org uuid, p_branch uuid, p_product uuid, p_qty numeric,
                               p_unit_cost numeric, p_currency public.currency_code, p_cdf_per_usd numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_qty numeric; v_avg numeric; v_cur currency_code; v_unit numeric;
begin
  select quantity into v_qty from branch_products
   where branch_id = p_branch and product_id = p_product for update;

  select average_cost, currency into v_avg, v_cur from branch_product_costs
   where branch_id = p_branch and product_id = p_product;
  if v_cur is null then
    select purchase_price, purchase_currency into v_avg, v_cur from product_costs where product_id = p_product;
  end if;
  v_cur := coalesce(v_cur, p_currency);
  v_unit := app.convert(p_unit_cost, p_currency, v_cur, p_cdf_per_usd, 4);

  v_avg := case
    when v_avg is null or v_qty <= 0 then v_unit
    else round((v_qty * v_avg + p_qty * v_unit) / (v_qty + p_qty), 4) end;

  insert into branch_product_costs (organization_id, branch_id, product_id, average_cost, currency)
  values (p_org, p_branch, p_product, v_avg, v_cur)
  on conflict (branch_id, product_id)
  do update set average_cost = excluded.average_cost, currency = excluded.currency, updated_at = now();
end $$;

-- Paiements et monnaie rendue d'une vente. Renvoie le net en devise de vente.
create function app.apply_payments(
  p_actor uuid, p_org uuid, p_branch uuid, p_sale uuid, p_currency public.currency_code,
  p_payments jsonb, p_rate_id uuid, p_cdf_per_usd numeric, p_at timestamptz)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v jsonb; v_kind payment_kind; v_method payment_method; v_cur currency_code;
  v_amount numeric; v_conv numeric; v_session uuid; v_net numeric := 0; v_id uuid;
begin
  for v in select value from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    v_kind   := coalesce(v->>'kind', 'payment');
    v_method := coalesce(v->>'method', 'cash');
    v_cur    := coalesce(v->>'currency', p_currency::text);
    v_amount := round((v->>'amount')::numeric, 2);
    if v_kind not in ('payment', 'change') or v_amount is null or v_amount <= 0 then
      raise exception 'Paiement invalide.' using errcode = '22023';
    end if;
    if v_kind = 'change' and v_method <> 'cash' then
      raise exception 'La monnaie se rend en espèces.' using errcode = '22023';
    end if;
    v_conv := app.convert(v_amount, v_cur, p_currency, p_cdf_per_usd);
    v_id := gen_random_uuid();
    v_session := null;
    if v_method = 'cash' then
      v_session := app.cash_entry(p_actor, p_org, p_branch, (v->>'cash_session_id')::uuid,
        case when v_kind = 'payment' then 'sale_payment' else 'change' end::cash_kind,
        case when v_kind = 'payment' then v_amount else -v_amount end,
        v_cur, null, 'payment', v_id);
    end if;
    insert into payments (id, organization_id, branch_id, sale_id, kind, method, amount, currency,
                          exchange_rate_id, cdf_per_usd, amount_sale_currency, external_reference,
                          cash_session_id, received_by, paid_at)
    values (v_id, p_org, p_branch, p_sale, v_kind, v_method, v_amount, v_cur,
            case when v_cur <> p_currency then p_rate_id end,
            case when v_cur <> p_currency then p_cdf_per_usd end,
            v_conv, v->>'reference', v_session, p_actor, p_at);
    v_net := v_net + case when v_kind = 'payment' then v_conv else -v_conv end;
  end loop;
  return v_net;
end $$;

-- -----------------------------------------------------------------------------
--  Vente
-- -----------------------------------------------------------------------------
create function app.create_sale(p_actor uuid, p jsonb, p_resolver uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_branch   uuid := (p->>'branch_id')::uuid;
  v_org      uuid;
  v_dup      jsonb;
  v_sale     uuid := coalesce((p->>'sale_id')::uuid, gen_random_uuid());
  v_currency currency_code := (p->>'currency')::currency_code;
  v_customer uuid := (p->>'customer_id')::uuid;
  v_sold_at  timestamptz := coalesce((p->>'sold_at')::timestamptz, now());
  v_rate_id  uuid; v_rate numeric;
  v_line     jsonb; v_no int;
  v_prod     products; v_unit product_units; v_bp branch_products;
  v_factor   numeric; v_label text; v_cat numeric; v_cat_cur currency_code; v_expected numeric;
  v_qty      numeric; v_price numeric; v_disc numeric; v_gross_line numeric; v_total_line numeric;
  v_item     uuid; v_cost numeric; v_cost_cur currency_code; v_line_cost numeric;
  v_neg      boolean;
  v_gross    numeric := 0; v_subtotal numeric := 0; v_line_discounts numeric := 0;
  v_discount numeric := round(coalesce((p->>'discount')::numeric, 0), 2);
  v_total    numeric; v_all_discount numeric;
  v_net      numeric; v_paid numeric; v_round numeric := 0; v_tol numeric;
  v_number   text; v_snapshot jsonb; v_result jsonb;
begin
  select organization_id into v_org from branches where id = v_branch;
  perform app.require(p_actor, v_org, 'sales.create', v_branch);

  v_dup := app.idem_claim(v_org, p->>'idempotency_key', 'sale.create', p, p_actor);
  if v_dup is not null then return v_dup; end if;

  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Panier vide.' using errcode = '22023';
  end if;
  if v_sold_at > now() + interval '10 minutes'
     or (p_resolver is null and v_sold_at < now() - make_interval(days => app.setting_num(v_org, 'sync.max_age_days', 30)::int)) then
    raise exception 'Date de vente hors limites (%).', v_sold_at using errcode = 'QP005';
  end if;
  v_neg := coalesce((p->>'allow_negative_stock')::boolean, false);
  if v_neg then perform app.require(p_actor, v_org, 'stock.allow_negative', v_branch); end if;
  if p_resolver is not null and app.user_can(p_resolver, v_org, 'stock.allow_negative', v_branch)
     and coalesce((p->>'_accept_negative')::boolean, false) then
    v_neg := true;
  end if;

  select r.rate_id, r.cdf_per_usd into v_rate_id, v_rate
    from app.checked_rate(p_actor, p_resolver, v_org, v_branch, (p->>'exchange_rate_id')::uuid, v_sold_at) r;

  insert into sales (id, organization_id, branch_id, number, provisional_number, customer_id, seller_id,
                     currency, exchange_rate_id, device_id, sold_at, due_date, note)
  values (v_sale, v_org, v_branch, app.next_number(v_org, v_branch, 'invoice', v_sold_at),
          p->>'provisional_number', v_customer, p_actor, v_currency, v_rate_id,
          (p->>'device_id')::uuid, v_sold_at, (p->>'due_date')::date, p->>'note')
  returning number into v_number;

  -- Ordre constant des produits : évite les interblocages entre deux caisses.
  for v_line, v_no in
    select value, ordinality::int from jsonb_array_elements(p->'items') with ordinality
     order by value->>'product_id', ordinality
  loop
    select * into v_prod from products
     where id = (v_line->>'product_id')::uuid and organization_id = v_org;
    if not found or (v_prod.archived_at is not null and p_resolver is null) then
      raise exception 'Produit indisponible.' using errcode = 'QP007';
    end if;
    select * into v_bp from branch_products where branch_id = v_branch and product_id = v_prod.id;

    if v_line->>'unit_id' is not null then
      select * into v_unit from product_units
       where id = (v_line->>'unit_id')::uuid and product_id = v_prod.id and organization_id = v_org;
      if not found then raise exception 'Unité de vente inconnue.' using errcode = 'QP007'; end if;
      v_factor := v_unit.factor; v_label := v_unit.label;
      v_cat := v_unit.sale_price; v_cat_cur := v_unit.sale_currency;
    else
      v_factor := 1; v_label := v_prod.unit;
      v_cat := coalesce(v_bp.sale_price, v_prod.sale_price);
      v_cat_cur := coalesce(v_bp.sale_currency, v_prod.sale_currency);
    end if;

    v_qty   := (v_line->>'quantity')::numeric;
    v_price := round((v_line->>'unit_price')::numeric, 2);
    v_disc  := round(coalesce((v_line->>'discount')::numeric, 0), 2);
    if v_qty is null or v_qty <= 0 or v_price is null or v_price < 0 then
      raise exception 'Quantité ou prix invalide pour « % ».', v_prod.name using errcode = '22023';
    end if;
    if not v_prod.decimals_allowed and v_qty <> trunc(v_qty) then
      raise exception '« % » se vend en quantités entières.', v_prod.name using errcode = '22023';
    end if;

    -- Le prix est saisi par l'utilisateur. Le serveur vérifie seulement qu'un
    -- écart avec le catalogue est autorisé : il ne le « corrige » jamais.
    v_expected := case when v_cat is not null then app.convert(v_cat, v_cat_cur, v_currency, v_rate) end;
    v_tol := 0;
    if v_cat_cur is distinct from v_currency then v_tol := app.tolerance(v_org, v_currency); end if;
    if v_expected is null or abs(v_price - v_expected) > v_tol then
      if not app.allowed(p_actor, p_resolver, v_org, 'sales.price_override', v_branch) then
        raise exception 'Prix différent du catalogue pour « % » : % au lieu de %.',
          v_prod.name, v_price, coalesce(v_expected::text, 'aucun prix') using errcode = 'QP002';
      end if;
    end if;

    v_gross_line := round(v_qty * v_price, 2);
    if v_disc < 0 or v_disc > v_gross_line then
      raise exception 'Remise de ligne invalide.' using errcode = '22023';
    end if;
    v_total_line := v_gross_line - v_disc;
    v_gross := v_gross + v_gross_line;
    v_subtotal := v_subtotal + v_total_line;
    v_line_discounts := v_line_discounts + v_disc;
    v_item := gen_random_uuid();

    insert into sale_items (id, organization_id, sale_id, line_no, product_id, product_name, sku, unit_label,
                            unit_factor, quantity, unit_price, catalog_price, catalog_currency, discount, line_total)
    values (v_item, v_org, v_sale, v_no, v_prod.id, v_prod.name, v_prod.sku, v_label,
            v_factor, v_qty, v_price, v_cat, case when v_cat is not null then v_cat_cur end, v_disc, v_total_line);

    v_cost := null; v_cost_cur := null; v_line_cost := null;
    select average_cost, currency into v_cost, v_cost_cur from branch_product_costs
     where branch_id = v_branch and product_id = v_prod.id;
    if v_cost is null then
      select purchase_price, purchase_currency into v_cost, v_cost_cur from product_costs where product_id = v_prod.id;
    end if;
    if v_cost is not null and (v_cost_cur = v_currency or v_rate is not null) then
      v_line_cost := app.convert(v_cost * v_factor * v_qty, v_cost_cur, v_currency, v_rate);
    end if;
    insert into sale_item_costs (sale_item_id, organization_id, branch_id, unit_cost, cost_currency, line_cost_sale_currency)
    values (v_item, v_org, v_branch, v_cost, v_cost_cur, v_line_cost);

    perform app.move_stock(p_actor, v_org, v_branch, v_prod.id, 'sale', -(v_qty * v_factor),
                           null, 'sale', v_sale, v_neg);
  end loop;

  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'Remise invalide.' using errcode = '22023';
  end if;
  v_total := v_subtotal - v_discount;
  v_all_discount := v_discount + v_line_discounts;
  if v_all_discount > 0 then
    perform app.require(p_actor, v_org, 'sales.discount', v_branch);
    if v_all_discount * 100 > v_gross * app.setting_num(v_org, 'sales.max_discount_percent', 10) then
      perform app.require(p_actor, v_org, 'sales.discount_unlimited', v_branch);
    end if;
  end if;

  if coalesce(jsonb_array_length(p->'payments'), 0) > 0 then
    perform app.require(p_actor, v_org, 'payments.record', v_branch);
  end if;
  -- Après arbitrage, la caisse d'origine peut être close : l'argent est alors
  -- rattaché à la caisse ouverte.
  v_net := app.apply_payments(p_actor, v_org, v_branch, v_sale, v_currency,
    case when p_resolver is null then p->'payments'
         else (select jsonb_agg(e - 'cash_session_id') from jsonb_array_elements(p->'payments') e) end,
    v_rate_id, v_rate, v_sold_at);
  v_tol := app.tolerance(v_org, v_currency);
  if v_net < 0 or v_net - v_total > v_tol then
    raise exception 'Montant encaissé (%) incohérent avec le total (%) : vérifiez la monnaie rendue.', v_net, v_total
      using errcode = 'QP009';
  end if;
  if v_net > 0 and abs(v_total - v_net) <= v_tol then
    v_round := v_total - v_net; v_paid := v_total;
  else
    v_paid := v_net;
  end if;
  if v_paid < v_total then
    if v_customer is null then
      raise exception 'Un client est obligatoire pour vendre à crédit.' using errcode = 'QP008';
    end if;
    perform app.require(p_actor, v_org, 'sales.credit', v_branch);
  end if;

  update sales set subtotal = v_subtotal, discount_total = v_discount, total = v_total,
                   paid_total = v_paid, rounding_adjustment = v_round, credit_amount = v_total - v_paid
   where id = v_sale;

  -- Copie figée de la facture : réimprimer reproduit exactement l'original.
  select jsonb_build_object(
    'company', (select jsonb_build_object('name', o.name, 'legal_name', o.legal_name, 'rccm', o.rccm,
                  'national_id', o.national_id, 'tax_number', o.tax_number, 'phone', o.phone,
                  'address', o.address, 'logo_path', o.logo_path, 'footer', o.receipt_footer)
                  from organizations o where o.id = v_org),
    'branch',  (select jsonb_build_object('code', b.code, 'name', b.name, 'address', b.address, 'phone', b.phone)
                  from branches b where b.id = v_branch),
    'customer', (select jsonb_build_object('name', c.name, 'phone', c.phone, 'address', c.address)
                  from customers c where c.id = v_customer),
    'cashier', (select full_name from profiles where id = p_actor),
    'number', v_number, 'provisional_number', p->>'provisional_number',
    'sold_at', v_sold_at, 'currency', v_currency, 'cdf_per_usd', v_rate,
    'lines', (select jsonb_agg(jsonb_build_object('name', i.product_name, 'unit', i.unit_label,
                'quantity', i.quantity, 'unit_price', i.unit_price, 'discount', i.discount, 'total', i.line_total)
                order by i.line_no) from sale_items i where i.sale_id = v_sale),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('kind', pm.kind, 'method', pm.method,
                'amount', pm.amount, 'currency', pm.currency) order by pm.created_at)
                from payments pm where pm.sale_id = v_sale), '[]'::jsonb),
    'subtotal', v_subtotal, 'discount', v_discount, 'total', v_total,
    'paid', v_paid, 'balance', v_total - v_paid)
  into v_snapshot;

  insert into invoices (organization_id, branch_id, sale_id, number, snapshot)
  values (v_org, v_branch, v_sale, v_number, v_snapshot);

  v_result := jsonb_build_object('sale_id', v_sale, 'number', v_number, 'total', v_total,
                                 'paid', v_paid, 'balance', v_total - v_paid, 'currency', v_currency);
  return app.idem_store(v_org, p->>'idempotency_key', v_result);
end $$;

-- Règlement d'une vente à crédit (total ou partiel).
create function app.record_sale_payment(p_actor uuid, p jsonb, p_resolver uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sale sales; v_dup jsonb; v_rate_id uuid; v_rate numeric;
  v_at timestamptz := coalesce((p->>'paid_at')::timestamptz, now());
  v_net numeric; v_tol numeric; v_new numeric;
begin
  select * into v_sale from sales where id = (p->>'sale_id')::uuid for update;
  if not found then raise exception 'Vente introuvable.' using errcode = 'P0002'; end if;
  perform app.require(p_actor, v_sale.organization_id, 'payments.record', v_sale.branch_id);
  v_dup := app.idem_claim(v_sale.organization_id, p->>'idempotency_key', 'sale.payment', p, p_actor);
  if v_dup is not null then return v_dup; end if;
  if v_sale.status <> 'completed' then raise exception 'Vente annulée.' using errcode = 'QP010'; end if;

  if v_at > now() + interval '10 minutes' or (p_resolver is null and v_at < now()
       - make_interval(days => app.setting_num(v_sale.organization_id, 'sync.max_age_days', 30)::int)) then
    raise exception 'Date de règlement hors limites (%).', v_at using errcode = 'QP005';
  end if;

  select r.rate_id, r.cdf_per_usd into v_rate_id, v_rate
    from app.checked_rate(p_actor, p_resolver, v_sale.organization_id, v_sale.branch_id,
                          (p->>'exchange_rate_id')::uuid, v_at) r;
  v_net := app.apply_payments(p_actor, v_sale.organization_id, v_sale.branch_id, v_sale.id, v_sale.currency,
    case when p_resolver is null then p->'payments'
         else (select jsonb_agg(e - 'cash_session_id') from jsonb_array_elements(p->'payments') e) end,
    v_rate_id, v_rate, v_at);
  v_tol := app.tolerance(v_sale.organization_id, v_sale.currency);
  if v_net <= 0 or v_net - v_sale.balance_due > v_tol then
    raise exception 'Le règlement (%) dépasse le solde dû (%).', v_net, v_sale.balance_due using errcode = 'QP009';
  end if;
  v_new := case when abs(v_sale.balance_due - v_net) <= v_tol then v_sale.balance_due else v_net end;

  update sales set paid_total = paid_total + v_new,
                   rounding_adjustment = rounding_adjustment + (v_new - v_net)
   where id = v_sale.id;

  return app.idem_store(v_sale.organization_id, p->>'idempotency_key',
    jsonb_build_object('sale_id', v_sale.id, 'received', v_new, 'balance', v_sale.balance_due - v_new));
end $$;

-- Retour partiel ou annulation complète : contrepassation, jamais suppression.
create function app.return_sale(p_actor uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sale sales; v_dup jsonb; v_kind text := coalesce(p->>'kind', 'return');
  v_return uuid := gen_random_uuid();
  v_req jsonb; v_row record; v_lines jsonb := '[]'; v_value numeric := 0; v_amount numeric;
  v_qty numeric; v_full boolean; v_excess numeric; v_tol numeric; v_refunded numeric := 0;
  v jsonb; v_cur currency_code; v_amt numeric; v_method payment_method; v_pid uuid; v_session uuid;
  v_rate_id uuid; v_rate numeric;
begin
  select * into v_sale from sales where id = (p->>'sale_id')::uuid for update;
  if not found then raise exception 'Vente introuvable.' using errcode = 'P0002'; end if;
  if v_kind not in ('return', 'cancellation') then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform app.require(p_actor, v_sale.organization_id,
    case v_kind when 'return' then 'sales.return' else 'sales.cancel' end, v_sale.branch_id);
  v_dup := app.idem_claim(v_sale.organization_id, p->>'idempotency_key', 'sale.return', p, p_actor);
  if v_dup is not null then return v_dup; end if;
  if v_sale.status <> 'completed' then raise exception 'Vente déjà annulée.' using errcode = 'QP010'; end if;

  if v_kind = 'cancellation' then
    select jsonb_agg(jsonb_build_object('sale_item_id', i.id, 'quantity',
             i.quantity - coalesce((select sum(r.quantity) from sale_return_items r where r.sale_item_id = i.id), 0)))
      into v_req
      from sale_items i
     where i.sale_id = v_sale.id
       and i.quantity > coalesce((select sum(r.quantity) from sale_return_items r where r.sale_item_id = i.id), 0);
  else
    v_req := p->'items';
  end if;
  if coalesce(jsonb_array_length(v_req), 0) = 0 then
    raise exception 'Aucun article à retourner.' using errcode = '22023';
  end if;

  for v in select value from jsonb_array_elements(v_req) loop
    select i.*, coalesce((select sum(r.quantity) from sale_return_items r where r.sale_item_id = i.id), 0) as already
      into v_row from sale_items i
     where i.id = (v->>'sale_item_id')::uuid and i.sale_id = v_sale.id;
    v_qty := (v->>'quantity')::numeric;
    if v_row.id is null or v_qty is null or v_qty <= 0 or v_qty > v_row.quantity - v_row.already
       or v_lines @> jsonb_build_array(jsonb_build_object('id', v_row.id)) then
      raise exception 'Quantité retournée invalide.' using errcode = 'QP009';
    end if;
    v_amount := case when v_sale.subtotal = 0 then 0
      else round(v_row.line_total * (v_sale.total / v_sale.subtotal) * v_qty / v_row.quantity, 2) end;
    v_value := v_value + v_amount;
    v_lines := v_lines || jsonb_build_object('id', v_row.id, 'product', v_row.product_id, 'qty', v_qty,
      'base', v_qty * v_row.unit_factor, 'amount', v_amount,
      'restock', coalesce((v->>'restock')::boolean, true));
  end loop;

  -- Dernier retour : on solde exactement, sans résidu d'arrondi.
  select not exists (
    select 1 from sale_items i
     where i.sale_id = v_sale.id
       and i.quantity > coalesce((select sum(r.quantity) from sale_return_items r where r.sale_item_id = i.id), 0)
                      + coalesce((select sum((l->>'qty')::numeric) from jsonb_array_elements(v_lines) l
                                   where (l->>'id')::uuid = i.id), 0))
    into v_full;
  if v_full then
    v_amount := v_sale.total - v_sale.returned_total - v_value;   -- écart d'arrondi
    v_value := v_sale.total - v_sale.returned_total;
    v_lines := jsonb_set(v_lines, array[(jsonb_array_length(v_lines) - 1)::text, 'amount'],
      to_jsonb(greatest(0, (v_lines->-1->>'amount')::numeric + v_amount)));
  end if;
  v_value := least(v_value, v_sale.total - v_sale.returned_total);

  v_excess := v_sale.paid_total - (v_sale.total - v_sale.returned_total - v_value);
  v_tol := app.tolerance(v_sale.organization_id, v_sale.currency);
  if v_sale.exchange_rate_id is not null
     and coalesce((p->>'exchange_rate_id')::uuid, v_sale.exchange_rate_id) = v_sale.exchange_rate_id then
    select r.rate_id, r.cdf_per_usd into v_rate_id, v_rate
      from app.rate(v_sale.organization_id, v_sale.exchange_rate_id) r;
  else
    select r.rate_id, r.cdf_per_usd into v_rate_id, v_rate
      from app.checked_rate(p_actor, null, v_sale.organization_id, v_sale.branch_id,
                            (p->>'exchange_rate_id')::uuid, now()) r;
  end if;

  insert into sale_returns (id, organization_id, branch_id, sale_id, kind, reason, currency, total, refunded, created_by)
  values (v_return, v_sale.organization_id, v_sale.branch_id, v_sale.id, v_kind, p->>'reason',
          v_sale.currency, v_value, greatest(v_excess, 0), p_actor);

  for v in select value from jsonb_array_elements(v_lines) order by value->>'product' loop
    insert into sale_return_items (return_id, organization_id, sale_item_id, quantity, amount, restocked)
    values (v_return, v_sale.organization_id, (v->>'id')::uuid, (v->>'qty')::numeric,
            (v->>'amount')::numeric, (v->>'restock')::boolean);
    perform app.move_stock(p_actor, v_sale.organization_id, v_sale.branch_id, (v->>'product')::uuid,
      'sale_return', (v->>'base')::numeric, p->>'reason', 'sale_return', v_return);
    if not (v->>'restock')::boolean then
      perform app.move_stock(p_actor, v_sale.organization_id, v_sale.branch_id, (v->>'product')::uuid,
        'damaged', -(v->>'base')::numeric, 'Retour non remis en rayon', 'sale_return', v_return, true);
    end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p->'refunds', '[]'::jsonb)) loop
    v_cur := coalesce(v->>'currency', v_sale.currency::text);
    v_amt := round((v->>'amount')::numeric, 2);
    v_method := coalesce(v->>'method', 'cash');
    if v_amt is null or v_amt <= 0 then raise exception 'Remboursement invalide.' using errcode = '22023'; end if;
    v_pid := gen_random_uuid(); v_session := null;
    if v_method = 'cash' then
      v_session := app.cash_entry(p_actor, v_sale.organization_id, v_sale.branch_id,
        (v->>'cash_session_id')::uuid, 'refund', -v_amt, v_cur, p->>'reason', 'payment', v_pid);
    end if;
    insert into payments (id, organization_id, branch_id, sale_id, kind, method, amount, currency,
                          exchange_rate_id, cdf_per_usd, amount_sale_currency, cash_session_id, received_by)
    values (v_pid, v_sale.organization_id, v_sale.branch_id, v_sale.id, 'refund', v_method, v_amt, v_cur,
            case when v_cur <> v_sale.currency then v_rate_id end,
            case when v_cur <> v_sale.currency then v_rate end,
            app.convert(v_amt, v_cur, v_sale.currency, v_rate), v_session, p_actor);
    v_refunded := v_refunded + app.convert(v_amt, v_cur, v_sale.currency, v_rate);
  end loop;

  if abs(v_refunded - greatest(v_excess, 0)) > v_tol then
    raise exception 'Montant à rembourser : % % (saisi : %).', greatest(v_excess, 0), v_sale.currency, v_refunded
      using errcode = 'QP009';
  end if;

  update sales set returned_total = returned_total + v_value,
                   paid_total = paid_total - greatest(v_excess, 0),
                   status = case when v_kind = 'cancellation' then 'cancelled' else status end
   where id = v_sale.id;
  if v_kind = 'cancellation' then
    update invoices set status = 'cancelled', cancelled_at = now() where sale_id = v_sale.id;
  end if;

  return app.idem_store(v_sale.organization_id, p->>'idempotency_key',
    jsonb_build_object('return_id', v_return, 'sale_id', v_sale.id, 'value', v_value,
                       'refunded', greatest(v_excess, 0)));
end $$;

create function public.create_sale(p jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select app.create_sale(auth.uid(), p - '_accept_negative' - 'sold_at')
$$;
create function public.record_sale_payment(p jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select app.record_sale_payment(auth.uid(), p - 'paid_at')
$$;
create function public.return_sale(p jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select app.return_sale(auth.uid(), p)
$$;

-- -----------------------------------------------------------------------------
--  Caisse
-- -----------------------------------------------------------------------------
create function public.open_cash_session(p_branch uuid, p_currency public.currency_code,
  p_opening numeric, p_label text default 'Principale', p_id uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  select organization_id into v_org from branches where id = p_branch;
  perform app.require(auth.uid(), v_org, 'cash.operate', p_branch);
  if exists (select 1 from cash_sessions where id = v_id and branch_id = p_branch) then return v_id; end if;
  if exists (select 1 from cash_sessions where branch_id = p_branch and currency = p_currency
              and register_label = p_label and status = 'open') then
    raise exception 'La caisse « % » en % est déjà ouverte.', p_label, p_currency using errcode = 'QP010';
  end if;
  insert into cash_sessions (id, organization_id, branch_id, currency, register_label, opening_amount, opened_by)
  values (v_id, v_org, p_branch, p_currency, p_label, p_opening, auth.uid());
  return v_id;
end $$;

create function public.record_cash_movement(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_s cash_sessions; v_dup jsonb; v_amt numeric := round((p->>'amount')::numeric, 2); v_dir text := p->>'direction';
begin
  select * into v_s from cash_sessions where id = (p->>'session_id')::uuid;
  perform app.require(auth.uid(), v_s.organization_id, 'cash.movements', v_s.branch_id);
  v_dup := app.idem_claim(v_s.organization_id, p->>'idempotency_key', 'cash.movement', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if v_dir not in ('in', 'out') or v_amt is null or v_amt <= 0 or coalesce(length(btrim(p->>'description')), 0) < 3 then
    raise exception 'Sens, montant positif et motif obligatoires.' using errcode = '22023';
  end if;
  perform app.cash_entry(auth.uid(), v_s.organization_id, v_s.branch_id, v_s.id,
    case v_dir when 'in' then 'manual_in' else 'manual_out' end::cash_kind,
    case v_dir when 'in' then v_amt else -v_amt end, v_s.currency, p->>'description', null, null);
  return app.idem_store(v_s.organization_id, p->>'idempotency_key', jsonb_build_object('session_id', v_s.id));
end $$;

create function public.close_cash_session(p_session uuid, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_s cash_sessions; v_expected numeric;
begin
  select * into v_s from cash_sessions where id = p_session for update;
  perform app.require(auth.uid(), v_s.organization_id, 'cash.operate', v_s.branch_id);
  if v_s.opened_by <> auth.uid() then
    perform app.require(auth.uid(), v_s.organization_id, 'cash.view_all', v_s.branch_id);
  end if;
  if v_s.status <> 'open' then raise exception 'Caisse déjà clôturée.' using errcode = 'QP010'; end if;
  select v_s.opening_amount + coalesce(sum(amount), 0) into v_expected
    from cash_transactions where session_id = p_session;
  if p_counted is null or p_counted < 0 then raise exception 'Montant compté invalide.' using errcode = '22023'; end if;
  if p_counted <> v_expected and coalesce(length(btrim(p_note)), 0) < 3 then
    raise exception 'Écart de % % : un commentaire est obligatoire.', p_counted - v_expected, v_s.currency
      using errcode = 'QP009';
  end if;
  update cash_sessions set status = 'closed', expected_amount = v_expected, counted_amount = p_counted,
    difference_note = p_note, closed_by = auth.uid(), closed_at = now()
   where id = p_session;
  return jsonb_build_object('expected', v_expected, 'counted', p_counted, 'difference', p_counted - v_expected);
end $$;

-- -----------------------------------------------------------------------------
--  Achats
-- -----------------------------------------------------------------------------
create function public.create_purchase(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_branch uuid := (p->>'branch_id')::uuid; v_org uuid; v_dup jsonb;
  v_id uuid := coalesce((p->>'purchase_id')::uuid, gen_random_uuid());
  v_cur currency_code := (p->>'currency')::currency_code;
  v_status purchase_status := coalesce(p->>'status', 'ordered');
  v_rate_id uuid; v_line jsonb; v_prod products; v_total numeric := 0; v_lt numeric; v_number text;
begin
  select organization_id into v_org from branches where id = v_branch;
  perform app.require(auth.uid(), v_org, 'purchases.manage', v_branch);
  v_dup := app.idem_claim(v_org, p->>'idempotency_key', 'purchase.create', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if v_status not in ('draft', 'ordered') or coalesce(jsonb_array_length(p->'items'), 0) = 0 then
    raise exception 'Achat vide ou statut invalide.' using errcode = '22023';
  end if;
  select r.rate_id into v_rate_id from app.rate(v_org, (p->>'exchange_rate_id')::uuid) r;

  insert into purchases (id, organization_id, branch_id, supplier_id, number, supplier_reference, status,
                         currency, exchange_rate_id, due_date, note, created_by)
  values (v_id, v_org, v_branch, (p->>'supplier_id')::uuid,
          app.next_number(v_org, v_branch, 'purchase', now()), p->>'supplier_reference', v_status,
          v_cur, v_rate_id, (p->>'due_date')::date, p->>'note', auth.uid())
  returning number into v_number;

  for v_line in select value from jsonb_array_elements(p->'items') loop
    select * into v_prod from products where id = (v_line->>'product_id')::uuid and organization_id = v_org;
    if not found then raise exception 'Produit inconnu.' using errcode = 'QP007'; end if;
    v_lt := round((v_line->>'quantity')::numeric * (v_line->>'unit_cost')::numeric, 2);
    insert into purchase_items (organization_id, branch_id, purchase_id, product_id, product_name,
                                quantity, unit_cost, line_total)
    values (v_org, v_branch, v_id, v_prod.id, v_prod.name,
            (v_line->>'quantity')::numeric, (v_line->>'unit_cost')::numeric, v_lt);
    v_total := v_total + v_lt;
  end loop;
  update purchases set total = v_total where id = v_id;
  return app.idem_store(v_org, p->>'idempotency_key',
    jsonb_build_object('purchase_id', v_id, 'number', v_number, 'total', v_total));
end $$;

create function public.set_purchase_status(p_purchase uuid, p_status public.purchase_status)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v purchases;
begin
  select * into v from purchases where id = p_purchase for update;
  perform app.require(auth.uid(), v.organization_id, 'purchases.manage', v.branch_id);
  if not ((v.status = 'draft' and p_status = 'ordered')
       or (v.status in ('draft', 'ordered') and p_status = 'cancelled' and v.paid_total = 0)) then
    raise exception 'Passage de « % » à « % » impossible.', v.status, p_status using errcode = 'QP010';
  end if;
  update purchases set status = p_status where id = p_purchase;
end $$;

-- Le stock n'augmente qu'ici, à la réception confirmée.
create function public.receive_purchase(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v purchases; v_dup jsonb; v_rate numeric; v_line record; v_status purchase_status; v_value numeric := 0;
begin
  select * into v from purchases where id = (p->>'purchase_id')::uuid for update;
  perform app.require(auth.uid(), v.organization_id, 'purchases.receive', v.branch_id);
  v_dup := app.idem_claim(v.organization_id, p->>'idempotency_key', 'purchase.receive', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if v.status not in ('ordered', 'partially_received') then
    raise exception 'Cet achat ne peut pas être réceptionné.' using errcode = 'QP010';
  end if;
  if coalesce(jsonb_array_length(p->'items'), 0) = 0 then
    raise exception 'Aucune quantité reçue.' using errcode = '22023';
  end if;
  select cdf_per_usd into v_rate from exchange_rates where id = v.exchange_rate_id;

  for v_line in
    select i.id, i.product_id, i.unit_cost, i.quantity, i.received_qty, x.qty
      from (select (e->>'item_id')::uuid as item_id, (e->>'quantity')::numeric as qty
              from jsonb_array_elements(p->'items') e) x
      left join purchase_items i on i.id = x.item_id and i.purchase_id = v.id
     order by i.product_id
  loop
    if v_line.id is null or v_line.qty is null or v_line.qty <= 0 then
      raise exception 'Ligne de réception invalide.' using errcode = '22023';
    end if;
    update purchase_items set received_qty = received_qty + v_line.qty
     where id = v_line.id and received_qty + v_line.qty <= quantity;
    if not found then raise exception 'Quantité reçue supérieure à la commande.' using errcode = 'QP009'; end if;

    perform app.merge_cost(v.organization_id, v.branch_id, v_line.product_id, v_line.qty,
                           v_line.unit_cost, v.currency, v_rate);
    perform app.move_stock(auth.uid(), v.organization_id, v.branch_id, v_line.product_id,
                           'purchase_receipt', v_line.qty, null, 'purchase', v.id);
    v_value := v_value + round(v_line.qty * v_line.unit_cost, 2);
  end loop;

  select case when bool_and(received_qty = quantity) then 'received' else 'partially_received' end::purchase_status
    into v_status from purchase_items where purchase_id = v.id;
  update purchases set status = v_status,
    received_value = case when v_status = 'received' then total else least(total, received_value + v_value) end
   where id = v.id;

  return app.idem_store(v.organization_id, p->>'idempotency_key',
    jsonb_build_object('purchase_id', v.id, 'status', v_status));
end $$;

create function public.record_supplier_payment(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v purchases; v_dup jsonb; v_cur currency_code; v_amt numeric := round((p->>'amount')::numeric, 2);
  v_method payment_method := coalesce(p->>'method', 'cash'); v_rate_id uuid; v_rate numeric;
  v_conv numeric; v_rest numeric; v_tol numeric; v_session uuid; v_pid uuid := gen_random_uuid(); v_applied numeric;
begin
  select * into v from purchases where id = (p->>'purchase_id')::uuid for update;
  perform app.require(auth.uid(), v.organization_id, 'supplier_payments.record', v.branch_id);
  v_dup := app.idem_claim(v.organization_id, p->>'idempotency_key', 'supplier.payment', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if v.status in ('draft', 'cancelled') then raise exception 'Achat non payable.' using errcode = 'QP010'; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Montant invalide.' using errcode = '22023'; end if;
  v_cur := coalesce(p->>'currency', v.currency::text);
  select r.rate_id, r.cdf_per_usd into v_rate_id, v_rate
    from app.rate(v.organization_id, (p->>'exchange_rate_id')::uuid) r;
  v_conv := app.convert(v_amt, v_cur, v.currency, v_rate);
  v_rest := v.total - v.paid_total; v_tol := app.tolerance(v.organization_id, v.currency);
  if v_conv <= 0 or v_conv - v_rest > v_tol then
    raise exception 'Le paiement (%) dépasse le reste dû (%).', v_conv, v_rest using errcode = 'QP009';
  end if;
  v_applied := case when abs(v_rest - v_conv) <= v_tol then v_rest else v_conv end;
  if v_method = 'cash' then
    v_session := app.cash_entry(auth.uid(), v.organization_id, v.branch_id, (p->>'cash_session_id')::uuid,
      'supplier_payment', -v_amt, v_cur, v.number, 'supplier_payment', v_pid);
  end if;
  insert into supplier_payments (id, organization_id, branch_id, purchase_id, method, amount, currency,
    exchange_rate_id, cdf_per_usd, amount_purchase_currency, external_reference, cash_session_id, paid_by)
  values (v_pid, v.organization_id, v.branch_id, v.id, v_method, v_amt, v_cur,
    case when v_cur <> v.currency then v_rate_id end, case when v_cur <> v.currency then v_rate end,
    v_conv, p->>'reference', v_session, auth.uid());
  update purchases set paid_total = paid_total + v_applied where id = v.id;
  return app.idem_store(v.organization_id, p->>'idempotency_key',
    jsonb_build_object('purchase_id', v.id, 'paid', v_applied, 'remaining', v_rest - v_applied));
end $$;

-- -----------------------------------------------------------------------------
--  Dépenses
-- -----------------------------------------------------------------------------
create function app.create_expense(p_actor uuid, p jsonb, p_resolver uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_branch uuid := (p->>'branch_id')::uuid; v_org uuid; v_dup jsonb;
  v_id uuid := coalesce((p->>'expense_id')::uuid, gen_random_uuid());
  v_amt numeric := round((p->>'amount')::numeric, 2); v_cur currency_code := (p->>'currency')::currency_code;
  v_method payment_method := coalesce(p->>'method', 'cash'); v_session uuid;
begin
  select organization_id into v_org from branches where id = v_branch;
  perform app.require(p_actor, v_org, 'expenses.create', v_branch);
  v_dup := app.idem_claim(v_org, p->>'idempotency_key', 'expense.create', p, p_actor);
  if v_dup is not null then return v_dup; end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Montant invalide.' using errcode = '22023'; end if;
  if v_method = 'cash' then
    v_session := app.cash_entry(p_actor, v_org, v_branch,
      case when p_resolver is null then (p->>'cash_session_id')::uuid end,
      'expense', -v_amt, v_cur, p->>'description', 'expense', v_id);
  end if;
  insert into expenses (id, organization_id, branch_id, category_id, description, amount, currency, method,
                        spent_on, attachment_path, cash_session_id, created_by)
  values (v_id, v_org, v_branch, (p->>'category_id')::uuid, p->>'description', v_amt, v_cur, v_method,
          coalesce((p->>'spent_on')::date, current_date), p->>'attachment_path', v_session, p_actor);
  return app.idem_store(v_org, p->>'idempotency_key', jsonb_build_object('expense_id', v_id));
end $$;

create function public.create_expense(p jsonb) returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select app.create_expense(auth.uid(), p)
$$;

create function public.cancel_expense(p_expense uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v expenses;
begin
  select * into v from expenses where id = p_expense for update;
  perform app.require(auth.uid(), v.organization_id, 'expenses.cancel', v.branch_id);
  if v.cancelled_at is not null then return; end if;
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Motif obligatoire.' using errcode = '22023'; end if;
  if v.method = 'cash' then
    perform app.cash_entry(auth.uid(), v.organization_id, v.branch_id, null,
      'expense_reversal', v.amount, v.currency, p_reason, 'expense', v.id);
  end if;
  update expenses set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = p_reason where id = v.id;
end $$;

-- -----------------------------------------------------------------------------
--  Stock : ajustements et inventaires
-- -----------------------------------------------------------------------------
create function public.adjust_stock(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_branch uuid := (p->>'branch_id')::uuid; v_org uuid; v_dup jsonb;
  v_type movement_type := (p->>'type')::movement_type;
  v_qty numeric := (p->>'quantity')::numeric; v_neg boolean := coalesce((p->>'allow_negative')::boolean, false);
  v_after numeric;
begin
  select organization_id into v_org from branches where id = v_branch;
  perform app.require(auth.uid(), v_org, 'stock.adjust', v_branch);
  if v_neg then perform app.require(auth.uid(), v_org, 'stock.allow_negative', v_branch); end if;
  v_dup := app.idem_claim(v_org, p->>'idempotency_key', 'stock.adjust', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if v_type not in ('initial', 'entry', 'exit', 'adjustment', 'loss', 'damaged') or v_qty is null then
    raise exception 'Mouvement invalide.' using errcode = '22023';
  end if;
  if v_type in ('exit', 'adjustment', 'loss', 'damaged') and coalesce(length(btrim(p->>'reason')), 0) < 3 then
    raise exception 'Motif obligatoire.' using errcode = '22023';
  end if;
  v_qty := case when v_type in ('exit', 'loss', 'damaged') then -abs(v_qty)
                when v_type in ('initial', 'entry') then abs(v_qty)
                else v_qty end;
  v_after := app.move_stock(auth.uid(), v_org, v_branch, (p->>'product_id')::uuid, v_type, v_qty,
                            p->>'reason', 'adjustment', null, v_neg);
  return app.idem_store(v_org, p->>'idempotency_key', jsonb_build_object('quantity', v_after));
end $$;

create function public.start_stock_count(p_branch uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_id uuid;
begin
  select organization_id into v_org from branches where id = p_branch;
  perform app.require(auth.uid(), v_org, 'stock.count', p_branch);
  insert into stock_counts (organization_id, branch_id, note, created_by)
  values (v_org, p_branch, p_note, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.record_count_line(p_count uuid, p_product uuid, p_counted numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v stock_counts; v_expected numeric;
begin
  select * into v from stock_counts where id = p_count for share;
  perform app.require(auth.uid(), v.organization_id, 'stock.count', v.branch_id);
  if v.status <> 'open' then raise exception 'Inventaire clos.' using errcode = 'QP010'; end if;
  select quantity into v_expected from branch_products where branch_id = v.branch_id and product_id = p_product;
  if not found then raise exception 'Produit inconnu.' using errcode = 'QP007'; end if;
  insert into stock_count_items (count_id, organization_id, product_id, expected_qty, counted_qty)
  values (p_count, v.organization_id, p_product, v_expected, p_counted)
  on conflict (count_id, product_id)
  do update set expected_qty = excluded.expected_qty, counted_qty = excluded.counted_qty, counted_at = now();
end $$;

-- On applique l'écart constaté au moment du comptage : les ventes faites entre
-- le comptage et la validation sont préservées.
create function public.validate_stock_count(p_count uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v stock_counts; r record; n int := 0;
begin
  select * into v from stock_counts where id = p_count for update;
  perform app.require(auth.uid(), v.organization_id, 'stock.count', v.branch_id);
  perform app.require(auth.uid(), v.organization_id, 'stock.adjust', v.branch_id);
  if v.status <> 'open' then raise exception 'Inventaire déjà clos.' using errcode = 'QP010'; end if;
  for r in select * from stock_count_items where count_id = p_count and counted_qty <> expected_qty order by product_id loop
    perform app.move_stock(auth.uid(), v.organization_id, v.branch_id, r.product_id, 'count',
      r.counted_qty - r.expected_qty, 'Inventaire physique', 'stock_count', p_count);
    n := n + 1;
  end loop;
  update stock_counts set status = 'validated', validated_by = auth.uid(), validated_at = now() where id = p_count;
  return n;
end $$;

-- -----------------------------------------------------------------------------
--  Transferts : brouillon → préparé → expédié → reçu
-- -----------------------------------------------------------------------------
create function public.create_transfer(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_from uuid := (p->>'from_branch_id')::uuid; v_org uuid; v_dup jsonb;
  v_id uuid := coalesce((p->>'transfer_id')::uuid, gen_random_uuid()); v jsonb;
begin
  select organization_id into v_org from branches where id = v_from;
  perform app.require(auth.uid(), v_org, 'stock.transfer', v_from);
  v_dup := app.idem_claim(v_org, p->>'idempotency_key', 'transfer.create', p, auth.uid());
  if v_dup is not null then return v_dup; end if;
  if coalesce(jsonb_array_length(p->'items'), 0) = 0 then raise exception 'Transfert vide.' using errcode = '22023'; end if;
  insert into stock_transfers (id, organization_id, from_branch_id, to_branch_id, note, created_by)
  values (v_id, v_org, v_from, (p->>'to_branch_id')::uuid, p->>'note', auth.uid());
  for v in select value from jsonb_array_elements(p->'items') loop
    insert into stock_transfer_items (transfer_id, organization_id, product_id, quantity)
    values (v_id, v_org, (v->>'product_id')::uuid, (v->>'quantity')::numeric);
  end loop;
  return app.idem_store(v_org, p->>'idempotency_key', jsonb_build_object('transfer_id', v_id));
end $$;

-- p_received : [{"product_id": …, "quantity": …}] — absent = tout reçu.
create function public.advance_transfer(p_transfer uuid, p_to public.transfer_status,
  p_received jsonb default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v stock_transfers; r record; v_qty numeric; v_cost numeric; v_cur currency_code; v_rate numeric;
begin
  select * into v from stock_transfers where id = p_transfer for update;
  if not found then raise exception 'Transfert introuvable.' using errcode = 'P0002'; end if;
  perform app.require(auth.uid(), v.organization_id, 'stock.transfer',
    case when p_to = 'received' then v.to_branch_id else v.from_branch_id end);
  if v.status = p_to then return jsonb_build_object('status', v.status, 'duplicate', true); end if;

  if v.status = 'draft' and p_to = 'prepared' then
    update stock_transfers set status = p_to, prepared_at = now() where id = v.id;

  elsif v.status = 'prepared' and p_to = 'shipped' then
    for r in select * from stock_transfer_items where transfer_id = v.id order by product_id loop
      perform app.move_stock(auth.uid(), v.organization_id, v.from_branch_id, r.product_id,
        'transfer_out', -r.quantity, null, 'transfer', v.id);
    end loop;
    update stock_transfers set status = p_to, shipped_by = auth.uid(), shipped_at = now() where id = v.id;

  elsif v.status = 'shipped' and p_to = 'received' then
    select x.cdf_per_usd into v_rate from app.rate(v.organization_id, null) x;
    for r in select * from stock_transfer_items where transfer_id = v.id order by product_id loop
      v_qty := r.quantity;
      if p_received is not null then
        select coalesce((select (e->>'quantity')::numeric from jsonb_array_elements(p_received) e
                          where (e->>'product_id')::uuid = r.product_id), r.quantity) into v_qty;
      end if;
      if v_qty < 0 or v_qty > r.quantity then
        raise exception 'Quantité reçue invalide.' using errcode = 'QP009';
      end if;
      if v_qty < r.quantity and coalesce(length(btrim(p_reason)), 0) < 3 then
        raise exception 'Réception incomplète : motif obligatoire.' using errcode = '22023';
      end if;
      update stock_transfer_items set received_qty = v_qty where transfer_id = v.id and product_id = r.product_id;
      if v_qty > 0 then
        v_cost := null;
        select average_cost, currency into v_cost, v_cur from branch_product_costs
         where branch_id = v.from_branch_id and product_id = r.product_id;
        if v_cost is not null then
          perform app.merge_cost(v.organization_id, v.to_branch_id, r.product_id, v_qty, v_cost, v_cur, v_rate);
        end if;
        perform app.move_stock(auth.uid(), v.organization_id, v.to_branch_id, r.product_id,
          'transfer_in', v_qty, p_reason, 'transfer', v.id);
      end if;
    end loop;
    update stock_transfers set status = p_to, received_by = auth.uid(), received_at = now(),
      note = coalesce(p_reason, note) where id = v.id;

  elsif v.status in ('draft', 'prepared', 'shipped') and p_to = 'cancelled' then
    if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Motif obligatoire.' using errcode = '22023'; end if;
    if v.status = 'shipped' then   -- la marchandise revient à la boutique source
      for r in select * from stock_transfer_items where transfer_id = v.id order by product_id loop
        perform app.move_stock(auth.uid(), v.organization_id, v.from_branch_id, r.product_id,
          'transfer_in', r.quantity, p_reason, 'transfer', v.id);
      end loop;
    end if;
    update stock_transfers set status = p_to, cancelled_at = now(), cancel_reason = p_reason where id = v.id;
  else
    raise exception 'Passage de « % » à « % » impossible.', v.status, p_to using errcode = 'QP010';
  end if;
  return jsonb_build_object('status', p_to, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
--  Entreprises, membres, appareils
-- -----------------------------------------------------------------------------
create function public.create_organization(p_name text, p_branch_name text, p_branch_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_branch uuid;
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid() and status = 'active') then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  insert into organizations (name, created_by) values (p_name, auth.uid()) returning id into v_org;
  insert into organization_members (organization_id, user_id, role) values (v_org, auth.uid(), 'owner');
  insert into role_permissions (organization_id, role, permission)
    select v_org, role, permission from default_role_permissions where role <> 'owner';
  insert into branches (organization_id, code, name) values (v_org, upper(p_branch_code), p_branch_name)
    returning id into v_branch;
  insert into expense_categories (organization_id, name)
    select v_org, unnest(array['Loyer', 'Salaires', 'Transport', 'Électricité et eau', 'Taxes', 'Entretien', 'Divers']);
  return jsonb_build_object('organization_id', v_org, 'branch_id', v_branch);
end $$;

-- Un non-propriétaire ne gère que des caissiers et vendeurs de ses boutiques :
-- personne ne peut s'attribuer ou attribuer plus de droits que les siens.
create function app.check_member_scope(p_org uuid, p_roles public.member_role[], p_branches uuid[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.require(auth.uid(), p_org, 'members.manage');
  if app.is_owner(auth.uid(), p_org) then return; end if;
  if p_roles && array['owner', 'manager']::member_role[]
     or exists (select 1 from unnest(p_branches) b
                 where not app.user_can(auth.uid(), p_org, 'members.manage', b)) then
    raise exception 'Seul le propriétaire peut gérer ce rôle ou cette boutique.' using errcode = '42501';
  end if;
end $$;

create function public.invite_member(p_org uuid, p_email text, p_role public.member_role, p_branches uuid[])
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_token text; v_id uuid;
begin
  perform app.check_member_scope(p_org, array[p_role], coalesce(p_branches, '{}'));
  if p_role <> 'owner' and coalesce(cardinality(p_branches), 0) = 0 then
    raise exception 'Choisissez au moins une boutique.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_branches) b
              where not exists (select 1 from branches x where x.id = b and x.organization_id = p_org)) then
    raise exception 'Boutique inconnue.' using errcode = '42501';
  end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into invitations (organization_id, email, role, branch_ids, token_hash, created_by)
  values (p_org, lower(btrim(p_email)), p_role, coalesce(p_branches, '{}'),
          sha256(convert_to(v_token, 'UTF8')), auth.uid())
  returning id into v_id;
  return jsonb_build_object('invitation_id', v_id, 'token', v_token);
end $$;

create function public.accept_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v invitations; v_member uuid;
begin
  select * into v from invitations
   where token_hash = sha256(convert_to(p_token, 'UTF8'))
     and accepted_at is null and revoked_at is null and expires_at > now() for update;
  if not found or not exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = v.email) then
    raise exception 'Invitation invalide, expirée ou destinée à une autre adresse.' using errcode = '42501';
  end if;
  if exists (select 1 from organization_members
              where organization_id = v.organization_id and user_id = auth.uid() and status = 'active') then
    raise exception 'Vous êtes déjà membre de cette entreprise.' using errcode = 'QP010';
  end if;
  insert into organization_members (organization_id, user_id, role)
  values (v.organization_id, auth.uid(), v.role)
  on conflict (organization_id, user_id) do update set role = excluded.role, status = 'active'
  returning id into v_member;
  delete from member_branches where member_id = v_member;
  insert into member_branches (organization_id, member_id, branch_id)
    select v.organization_id, v_member, unnest(v.branch_ids);
  update invitations set accepted_at = now() where id = v.id;
  return jsonb_build_object('organization_id', v.organization_id);
end $$;

create function public.update_member(p_member uuid, p_role public.member_role,
  p_status public.entity_status, p_branches uuid[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v organization_members; v_old uuid[];
begin
  select * into v from organization_members where id = p_member for update;
  if not found then raise exception 'Membre introuvable.' using errcode = '42501'; end if;
  select coalesce(array_agg(branch_id), '{}') into v_old from member_branches where member_id = p_member;
  perform app.check_member_scope(v.organization_id, array[v.role, p_role], v_old || coalesce(p_branches, '{}'));
  if v.user_id = auth.uid() then
    raise exception 'Vous ne pouvez pas modifier votre propre accès.' using errcode = '42501';
  end if;
  -- Sérialise les changements de propriétaires : il en reste toujours un.
  perform 1 from organizations where id = v.organization_id for update;
  if v.role = 'owner' and (p_role <> 'owner' or p_status <> 'active') and not exists (
       select 1 from organization_members where organization_id = v.organization_id
          and role = 'owner' and status = 'active' and id <> p_member) then
    raise exception 'L''entreprise doit garder un propriétaire.' using errcode = 'QP010';
  end if;
  update organization_members set role = p_role, status = p_status where id = p_member;
  if p_status = 'disabled' then
    update invitations set revoked_at = now()
     where organization_id = v.organization_id and accepted_at is null and revoked_at is null
       and email = (select lower(u.email) from auth.users u where u.id = v.user_id);
  end if;
  delete from member_branches where member_id = p_member;
  insert into member_branches (organization_id, member_id, branch_id)
    select v.organization_id, p_member, unnest(coalesce(p_branches, '{}'));
end $$;

create function public.set_role_permission(p_org uuid, p_role public.member_role, p_permission text, p_allowed boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.is_owner(auth.uid(), p_org) or p_role = 'owner' then
    raise exception 'Réservé au propriétaire.' using errcode = '42501';
  end if;
  if p_allowed then
    insert into role_permissions values (p_org, p_role, p_permission) on conflict do nothing;
  else
    delete from role_permissions where organization_id = p_org and role = p_role and permission = p_permission;
  end if;
end $$;

create function public.register_device(p_id uuid, p_branch uuid, p_label text, p_platform text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_code text; v device_registrations;
begin
  select organization_id into v_org from branches where id = p_branch;
  perform app.require(auth.uid(), v_org, 'sales.create', p_branch);
  select * into v from device_registrations where id = p_id;
  if found then
    if v.organization_id <> v_org or v.revoked_at is not null then
      raise exception 'Appareil non autorisé.' using errcode = '42501';
    end if;
    update device_registrations set last_seen_at = now() where id = p_id;
    return v.code;
  end if;
  perform pg_advisory_xact_lock(hashtext(v_org::text));
  select 'A' || (count(*) + 1) into v_code from device_registrations where organization_id = v_org;
  insert into device_registrations (id, organization_id, branch_id, user_id, label, code, platform, last_seen_at)
  values (p_id, v_org, p_branch, auth.uid(), p_label, v_code, p_platform, now());
  return v_code;
end $$;

create function public.revoke_device(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v device_registrations;
begin
  select * into v from device_registrations where id = p_id;
  perform app.require(auth.uid(), v.organization_id, 'settings.manage', v.branch_id);
  update device_registrations set revoked_at = now() where id = p_id;
end $$;
