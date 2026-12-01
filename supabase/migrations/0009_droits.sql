-- =============================================================================
--  QUINCAILLERIE PRO — 0009 Droits d'exécution des fonctions
--
--  PostgreSQL autorise par défaut tout le monde à exécuter une fonction, et
--  Supabase l'accorde aussi à « anon ». On retire tout, puis on n'ouvre que la
--  liste ci-dessous. Toute nouvelle fonction doit y être ajoutée explicitement.
-- =============================================================================

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app    from public, anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- Vues de consultation : security_invoker, donc filtrées par le RLS.
revoke all on public.v_receivables, public.v_supplier_debts, public.v_low_stock, public.v_stock_value
  from anon, authenticated;
grant select on public.v_receivables, public.v_supplier_debts, public.v_low_stock, public.v_stock_value
  to authenticated;

-- Fonctions de lecture utilisées par les politiques RLS.
grant usage on schema app to authenticated;
grant execute on function
  app.member_orgs(),
  app.permitted_orgs(text),
  app.permitted_branches(text),
  app.is_platform_admin(),
  app.active_orgs()
to authenticated;

-- API de l'application.
grant execute on function
  public.create_organization(text, text, text),
  public.invite_member(uuid, text, public.member_role, uuid[]),
  public.accept_invitation(text),
  public.update_member(uuid, public.member_role, public.entity_status, uuid[]),
  public.set_role_permission(uuid, public.member_role, text, boolean),
  public.register_device(uuid, uuid, text, text),
  public.revoke_device(uuid),
  public.create_sale(jsonb),
  public.record_sale_payment(jsonb),
  public.return_sale(jsonb),
  public.open_cash_session(uuid, public.currency_code, numeric, text, uuid),
  public.record_cash_movement(jsonb),
  public.close_cash_session(uuid, numeric, text),
  public.create_purchase(jsonb),
  public.set_purchase_status(uuid, public.purchase_status),
  public.receive_purchase(jsonb),
  public.record_supplier_payment(jsonb),
  public.create_expense(jsonb),
  public.cancel_expense(uuid, text),
  public.adjust_stock(jsonb),
  public.start_stock_count(uuid, text),
  public.record_count_line(uuid, uuid, numeric),
  public.validate_stock_count(uuid),
  public.create_transfer(jsonb),
  public.advance_transfer(uuid, public.transfer_status, jsonb, text),
  public.sync_push(uuid, jsonb),
  public.resolve_sync_operation(uuid, text, text),
  public.sync_pull(uuid, text, bigint, int),
  public.report_summary(uuid, date, date, uuid),
  public.report_product_sales(uuid, date, date, uuid, boolean, int),
  public.platform_overview(),
  public.platform_set_organization_status(uuid, text)
to authenticated;
