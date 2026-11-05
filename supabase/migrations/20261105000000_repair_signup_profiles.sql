create or replace function public.ensure_school_owner_records(
  auth_user_id uuid,
  auth_user_email text,
  auth_user_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_school_id uuid;
  owner_name text;
  school_name text;
  school_slug text;
begin
  owner_name := coalesce(nullif(trim(auth_user_metadata->>'full_name'), ''), 'School owner');
  school_name := coalesce(nullif(trim(auth_user_metadata->>'school_name'), ''), 'Your school');
  school_slug := coalesce(
    nullif(btrim(regexp_replace(lower(school_name), '[^a-z0-9]+', '-', 'g'), '-'), ''),
    'school'
  ) || '-' || left(auth_user_id::text, 8);

  insert into public.schools (name, slug, created_by)
  values (school_name, school_slug, auth_user_id)
  on conflict (created_by) do nothing;

  select id into target_school_id
  from public.schools
  where created_by = auth_user_id;

  if target_school_id is null then
    raise exception 'Could not create or locate the school for account %.', auth_user_id;
  end if;

  insert into public.profiles (id, school_id, role, full_name, first_name, last_name, email)
  values (
    auth_user_id,
    target_school_id,
    'admin',
    owner_name,
    nullif(split_part(owner_name, ' ', 1), ''),
    nullif(regexp_replace(owner_name, '^\S+\s*', ''), ''),
    lower(auth_user_email)
  )
  on conflict (id) do update
  set school_id = excluded.school_id,
      full_name = case
        when coalesce(nullif(btrim(public.profiles.full_name), ''), '') = '' then excluded.full_name
        else public.profiles.full_name
      end,
      email = excluded.email,
      first_name = coalesce(public.profiles.first_name, excluded.first_name),
      last_name = coalesce(public.profiles.last_name, excluded.last_name);

  insert into public.school_memberships (school_id, user_id, role, status)
  values (target_school_id, auth_user_id, 'school_admin', 'active')
  on conflict (school_id, user_id) do nothing;

  insert into public.user_role_assignments (school_id, user_id, role_id)
  select target_school_id, auth_user_id, role.id
  from public.roles role
  where role.slug = 'school_administrator'
  on conflict (school_id, user_id, role_id) do nothing;

  insert into public.school_settings (school_id)
  values (target_school_id)
  on conflict (school_id) do nothing;

  return target_school_id;
end;
$$;

create or replace function public.create_school_for_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if coalesce(new.raw_user_meta_data->>'signup_type', '') <> 'school_owner' then
    return new;
  end if;

  perform public.ensure_school_owner_records(new.id, new.email, new.raw_user_meta_data);
  return new;
end;
$$;

revoke all on function public.ensure_school_owner_records(uuid, text, jsonb) from public, anon, authenticated;

insert into public.schools (name, slug, created_by)
select
  coalesce(nullif(trim(auth_user.raw_user_meta_data->>'school_name'), ''), 'Your school'),
  coalesce(
    nullif(
      btrim(
        regexp_replace(
          lower(coalesce(nullif(trim(auth_user.raw_user_meta_data->>'school_name'), ''), 'Your school')),
          '[^a-z0-9]+',
          '-',
          'g'
        ),
        '-'
      ),
      ''
    ),
    'school'
  ) || '-' || left(auth_user.id::text, 8),
  auth_user.id
from auth.users auth_user
where auth_user.raw_user_meta_data->>'signup_type' = 'school_owner'
on conflict (created_by) do nothing;

do $$
declare
  owner_record record;
begin
  for owner_record in
    select auth_user.id, auth_user.email, auth_user.raw_user_meta_data
    from auth.users auth_user
    where auth_user.raw_user_meta_data->>'signup_type' = 'school_owner'
  loop
    perform public.ensure_school_owner_records(
      owner_record.id,
      owner_record.email,
      owner_record.raw_user_meta_data
    );
  end loop;
end;
$$;
