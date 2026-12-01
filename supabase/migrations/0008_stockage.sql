-- =============================================================================
--  QUINCAILLERIE PRO — 0008 Fichiers (Supabase Storage)
--
--  Trois espaces privés. Le premier dossier du chemin est toujours
--  l'identifiant de l'entreprise : <organization_id>/<fichier>.
--  L'application affiche les fichiers par des adresses signées temporaires.
-- =============================================================================

insert into storage.buckets (id, name, public) values
  ('org-logos', 'org-logos', false),
  ('product-images', 'product-images', false),
  ('expense-attachments', 'expense-attachments', false)
on conflict (id) do nothing;

do $$
declare r record;
begin
  for r in select * from (values
      ('org-logos',           null,            'settings.manage'),
      ('product-images',      'products.view', 'products.manage'),
      ('expense-attachments', 'expenses.view', 'expenses.create')
    ) as v(bucket, read_perm, write_perm)
  loop
    execute format($f$
      create policy %I on storage.objects for select to authenticated
      using (bucket_id = %L and (storage.foldername(name))[1] in (
        select o::text from %s o))$f$,
      'qp_read_' || r.bucket, r.bucket,
      case when r.read_perm is null then 'app.member_orgs()'
           else format('app.permitted_orgs(%L)', r.read_perm) end);
    execute format($f$
      create policy %I on storage.objects for insert to authenticated
      with check (bucket_id = %L and (storage.foldername(name))[1] in (
        select o::text from app.permitted_orgs(%L) o))$f$,
      'qp_write_' || r.bucket, r.bucket, r.write_perm);
  end loop;
end $$;
