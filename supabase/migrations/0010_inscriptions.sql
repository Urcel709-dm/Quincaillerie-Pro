-- =============================================================================
--  QUINCAILLERIE PRO — 0010 Inscriptions validées et accès de l'utilisateur
--
--  Décision du 1er décembre 2026 : une nouvelle entreprise est validée par un
--  administrateur de la plateforme avant d'être activée.
--
--    inscription  →  profil « en attente » + demande
--    validation   →  profil actif + entreprise + première boutique + propriétaire
--    refus        →  profil « refusé » + motif
--
--  Un employé invité (invitation en cours pour son adresse) est actif d'emblée :
--  l'invitation et son jeton tiennent lieu de validation.
--
--  ATTENTION — deux changements à valider avant de lancer ce script :
--    · il SUPPRIME la fonction public.create_organization(text, text, text),
--      créée par la migration 0006 : elle ne contient aucune donnée, mais elle
--      permettait à tout compte actif de créer une entreprise sans validation ;
--    · il change le type de profiles.status (enum → texte) : les valeurs
--      existantes sont conservées, aucune ligne n'est supprimée ni modifiée.
--  Il ne supprime aucune table et aucune donnée.
-- =============================================================================

-- -----------------------------------------------------------------------------
--  Statut du profil : en attente, actif, refusé, désactivé
-- -----------------------------------------------------------------------------
alter table public.profiles alter column status drop default;
alter table public.profiles alter column status type text using status::text;
alter table public.profiles add constraint profiles_status_check
  check (status in ('pending', 'active', 'rejected', 'disabled'));
alter table public.profiles alter column status set default 'pending';

create table public.registration_requests (
  user_id         uuid primary key references public.profiles(id) on delete cascade,
  company_name    text not null check (length(btrim(company_name)) between 2 and 120),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at    timestamptz not null default now(),
  reviewed_by     uuid references public.profiles(id),
  reviewed_at     timestamptz,
  review_note     text,
  organization_id uuid references public.organizations(id)
);
create index on public.registration_requests (status, requested_at);

alter table public.registration_requests enable row level security;
grant select on public.registration_requests to authenticated;
create policy read on public.registration_requests for select to authenticated
  using (user_id = auth.uid() or (select app.is_platform_admin()));

-- -----------------------------------------------------------------------------
--  Création d'un profil à chaque nouveau compte
--  Les données saisies à l'inscription ne servent qu'à renseigner la demande :
--  elles n'accordent aucun droit.
-- -----------------------------------------------------------------------------
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email   text := lower(btrim(coalesce(new.email, '')));
  v_company text := nullif(btrim(coalesce(new.raw_user_meta_data->>'company_name', '')), '');
  v_invited boolean;
begin
  v_invited := exists (
    select 1 from invitations i
     where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now());

  insert into profiles (id, full_name, phone, status)
  values (new.id,
          left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120),
          left(nullif(new.raw_user_meta_data->>'phone', ''), 40),
          case when v_invited then 'active' else 'pending' end)
  on conflict (id) do nothing;

  if not v_invited and v_company is not null and length(v_company) >= 2 then
    insert into registration_requests (user_id, company_name)
    values (new.id, left(v_company, 120))
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
--  Création d'une entreprise : réservée à la validation d'une inscription
--  (l'ancienne fonction publique laissait n'importe quel compte actif en créer).
-- -----------------------------------------------------------------------------
drop function public.create_organization(text, text, text);

create function app.create_organization(p_user uuid, p_name text, p_branch_name text, p_branch_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_branch uuid;
begin
  if not exists (select 1 from profiles where id = p_user and status = 'active') then
    raise exception 'Compte inactif.' using errcode = '42501';
  end if;
  insert into organizations (name, created_by) values (p_name, p_user) returning id into v_org;
  insert into organization_members (organization_id, user_id, role) values (v_org, p_user, 'owner');
  insert into role_permissions (organization_id, role, permission)
    select v_org, role, permission from default_role_permissions where role <> 'owner';
  insert into branches (organization_id, code, name) values (v_org, upper(p_branch_code), p_branch_name)
    returning id into v_branch;
  insert into expense_categories (organization_id, name)
    select v_org, unnest(array['Loyer', 'Salaires', 'Transport', 'Électricité et eau', 'Taxes', 'Entretien', 'Divers']);
  return jsonb_build_object('organization_id', v_org, 'branch_id', v_branch);
end $$;

-- -----------------------------------------------------------------------------
--  Administration de la plateforme
-- -----------------------------------------------------------------------------
create function public.platform_pending_registrations()
returns table (user_id uuid, full_name text, phone text, email text, company_name text, requested_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Réservé à la plateforme.' using errcode = '42501';
  end if;
  return query
    select r.user_id, p.full_name, p.phone, u.email::text, r.company_name, r.requested_at
      from registration_requests r
      join profiles p on p.id = r.user_id
      join auth.users u on u.id = r.user_id
     where r.status = 'pending'
     order by r.requested_at;
end $$;

create function public.platform_review_registration(p_user uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v registration_requests; v_org jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'Réservé à la plateforme.' using errcode = '42501';
  end if;
  select * into v from registration_requests where user_id = p_user for update;
  if not found or v.status <> 'pending' then
    raise exception 'Demande introuvable ou déjà traitée.' using errcode = 'QP010';
  end if;

  if p_approve then
    update profiles set status = 'active' where id = p_user;
    v_org := app.create_organization(p_user, v.company_name, 'Boutique principale', 'PRINC');
    update registration_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note,
           organization_id = (v_org->>'organization_id')::uuid
     where user_id = p_user;
    return jsonb_build_object('status', 'approved', 'organization_id', v_org->>'organization_id');
  end if;

  -- Le motif est montré à la personne refusée.
  if coalesce(length(btrim(p_note)), 0) < 3 then
    raise exception 'Motif du refus obligatoire.' using errcode = '22023';
  end if;
  update profiles set status = 'rejected' where id = p_user;
  update registration_requests
     set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
   where user_id = p_user;
  return jsonb_build_object('status', 'rejected');
end $$;

-- -----------------------------------------------------------------------------
--  Ce que l'utilisateur connecté a le droit de faire : sert à construire le menu.
--  Le menu n'est qu'un confort : chaque action reste contrôlée par la base.
-- -----------------------------------------------------------------------------
create function public.my_access() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_profile profiles;
begin
  if v_uid is null then return null; end if;
  select * into v_profile from profiles where id = v_uid;
  if not found then return null; end if;

  return jsonb_build_object(
    'user', jsonb_build_object('id', v_uid, 'full_name', v_profile.full_name, 'status', v_profile.status),
    'platform_admin', app.is_platform_admin(),
    'registration', (select jsonb_build_object('status', r.status, 'company_name', r.company_name, 'note', r.review_note)
                       from registration_requests r where r.user_id = v_uid),
    'organizations', case when v_profile.status <> 'active' then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'status', o.status, 'role', m.role,
        'branches', coalesce((
          select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name) order by b.name)
            from branches b
           where b.organization_id = o.id and b.status = 'active'
             and (m.role = 'owner' or exists (
                   select 1 from member_branches mb where mb.member_id = m.id and mb.branch_id = b.id))
        ), '[]'::jsonb),
        'permissions', case when m.role = 'owner'
          then (select jsonb_agg(c.code order by c.code) from permissions c)
          else coalesce((select jsonb_agg(rp.permission order by rp.permission) from role_permissions rp
                          where rp.organization_id = o.id and rp.role = m.role), '[]'::jsonb) end
      ) order by o.name)
        from organization_members m
        join organizations o on o.id = m.organization_id
       where m.user_id = v_uid and m.status = 'active'
    ), '[]'::jsonb) end);
end $$;

grant execute on function
  public.my_access(),
  public.platform_pending_registrations(),
  public.platform_review_registration(uuid, boolean, text)
to authenticated;
