-- Nom du client saisi à la caisse, facultatif, imprimé sur la facture.
-- Remplace seulement la fonction de vente : aucune table ni donnée n'est modifiée,
-- et les factures déjà faites restent telles quelles.

create or replace function app.create_sale(p_actor uuid, p jsonb, p_resolver uuid default null)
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
    -- Sans fiche client, le nom saisi à la caisse (facultatif) figure sur la facture.
    'customer', coalesce(
                  (select jsonb_build_object('name', c.name, 'phone', c.phone, 'address', c.address)
                     from customers c where c.id = v_customer),
                  case when btrim(coalesce(p->>'customer_name', '')) <> ''
                       then jsonb_build_object('name', left(btrim(p->>'customer_name'), 120)) end),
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
