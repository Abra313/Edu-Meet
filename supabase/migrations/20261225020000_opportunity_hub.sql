create table if not exists public.platform_opportunities (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 150),
  description text not null check (length(trim(description)) between 1 and 5000),
  flyer_path text not null,
  apply_url text not null check (apply_url ~* '^https?://'),
  audience_roles text[] not null check (
    cardinality(audience_roles) > 0
    and audience_roles <@ array['school_admin', 'staff', 'parent', 'student']::text[]
  ),
  published_by uuid not null references auth.users(id),
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists platform_opportunities_published_at_idx
  on public.platform_opportunities (published_at desc);
create index if not exists platform_opportunities_audience_roles_idx
  on public.platform_opportunities using gin (audience_roles);

alter table public.platform_opportunities enable row level security;
revoke all on public.platform_opportunities from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'platform-opportunity-flyers',
  'platform-opportunity-flyers',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_view_platform_opportunity_flyer(target_flyer_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  role_category text;
begin
  if auth.uid() is null then
    return false;
  end if;
  if public.is_platform_admin() then
    return exists (
      select 1
      from public.platform_opportunities opportunity
      where opportunity.flyer_path = target_flyer_path
    );
  end if;

  select case
    when profile.role in ('admin', 'school_admin') then 'school_admin'
    when profile.role in ('teacher', 'class_teacher', 'subject_teacher') then 'staff'
    when profile.role = 'parent' then 'parent'
    when profile.role = 'student' then 'student'
    else null
  end
  into role_category
  from public.profiles profile
  where profile.id = auth.uid();

  return role_category is not null and exists (
    select 1
    from public.platform_opportunities opportunity
    where opportunity.flyer_path = target_flyer_path
      and role_category = any(opportunity.audience_roles)
      and opportunity.published_at <= now()
  );
end;
$$;

drop policy if exists "Eligible users view opportunity flyers" on storage.objects;
create policy "Eligible users view opportunity flyers"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'platform-opportunity-flyers'
    and public.can_view_platform_opportunity_flyer(name)
  );

drop policy if exists "Platform admins upload opportunity flyers" on storage.objects;
create policy "Platform admins upload opportunity flyers"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'platform-opportunity-flyers'
    and public.is_platform_admin()
    and split_part(name, '/', 1) = auth.uid()::text
  );

drop policy if exists "Platform admins delete opportunity flyers" on storage.objects;
create policy "Platform admins delete opportunity flyers"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'platform-opportunity-flyers'
    and public.is_platform_admin()
    and split_part(name, '/', 1) = auth.uid()::text
  );

create or replace function public.list_opportunity_hub_items()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  role_category text;
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in to view opportunities.'
      using errcode = '42501';
  end if;

  if not public.is_platform_admin() then
    select case
      when profile.role in ('admin', 'school_admin') then 'school_admin'
      when profile.role in ('teacher', 'class_teacher', 'subject_teacher') then 'staff'
      when profile.role = 'parent' then 'parent'
      when profile.role = 'student' then 'student'
      else null
    end
    into role_category
    from public.profiles profile
    where profile.id = auth.uid();
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', opportunity.id,
    'title', opportunity.title,
    'description', opportunity.description,
    'flyerPath', opportunity.flyer_path,
    'applyUrl', opportunity.apply_url,
    'audienceRoles', opportunity.audience_roles,
    'publishedAt', opportunity.published_at
  ) order by opportunity.published_at desc), '[]'::jsonb)
  into result
  from public.platform_opportunities opportunity
  where opportunity.published_at <= now()
    and (
      public.is_platform_admin()
      or role_category = any(opportunity.audience_roles)
    );

  return result;
end;
$$;

create or replace function public.publish_platform_opportunity(
  target_title text,
  target_description text,
  target_flyer_path text,
  target_apply_url text,
  target_audience_roles text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage, pg_temp
as $$
declare
  opportunity public.platform_opportunities%rowtype;
  normalized_audiences text[];
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can publish opportunities.'
      using errcode = '42501';
  end if;
  if length(trim(coalesce(target_title, ''))) not between 1 and 150 then
    raise exception 'Enter an opportunity title of 1 to 150 characters.';
  end if;
  if length(trim(coalesce(target_description, ''))) not between 1 and 5000 then
    raise exception 'Enter an opportunity description of 1 to 5000 characters.';
  end if;
  if coalesce(target_apply_url, '') !~* '^https?://' then
    raise exception 'Enter a valid application link beginning with http:// or https://.';
  end if;
  if cardinality(coalesce(target_audience_roles, array[]::text[])) = 0
    or not (coalesce(target_audience_roles, array[]::text[])
      <@ array['school_admin', 'staff', 'parent', 'student']::text[]) then
    raise exception 'Select at least one valid opportunity audience.';
  end if;

  normalized_audiences := array(
    select distinct selected.role
    from unnest(target_audience_roles) as selected(role)
    order by selected.role
  );

  if target_flyer_path is null
    or split_part(target_flyer_path, '/', 1) <> auth.uid()::text
    or not exists (
      select 1
      from storage.objects flyer
      where flyer.bucket_id = 'platform-opportunity-flyers'
        and flyer.name = target_flyer_path
    ) then
    raise exception 'Upload a valid opportunity flyer before publishing.';
  end if;

  insert into public.platform_opportunities (
    title,
    description,
    flyer_path,
    apply_url,
    audience_roles,
    published_by
  )
  values (
    trim(target_title),
    trim(target_description),
    target_flyer_path,
    trim(target_apply_url),
    normalized_audiences,
    auth.uid()
  )
  returning * into opportunity;

  return jsonb_build_object(
    'id', opportunity.id,
    'title', opportunity.title,
    'description', opportunity.description,
    'flyerPath', opportunity.flyer_path,
    'applyUrl', opportunity.apply_url,
    'audienceRoles', opportunity.audience_roles,
    'publishedAt', opportunity.published_at
  );
end;
$$;

revoke all on function public.list_opportunity_hub_items() from public, anon;
revoke all on function public.publish_platform_opportunity(text, text, text, text, text[]) from public, anon;
revoke all on function public.can_view_platform_opportunity_flyer(text) from public, anon;
grant execute on function public.list_opportunity_hub_items() to authenticated;
grant execute on function public.publish_platform_opportunity(text, text, text, text, text[]) to authenticated;
grant execute on function public.can_view_platform_opportunity_flyer(text) to authenticated;

notify pgrst, 'reload schema';
