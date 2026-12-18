create table if not exists public.school_demo_access_grants (
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('id_card', 'results')),
  scope_key text not null,
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null default 'NGN',
  mode text not null default 'demo' check (mode = 'demo'),
  granted_at timestamptz not null default now(),
  primary key (user_id, feature, scope_key)
);

alter table public.school_demo_access_grants enable row level security;
revoke all on public.school_demo_access_grants from public, anon, authenticated;
grant select on public.school_demo_access_grants to authenticated;

drop policy if exists "Students can view their demo access grants" on public.school_demo_access_grants;
create policy "Students can view their demo access grants"
  on public.school_demo_access_grants for select to authenticated
  using (
    user_id = auth.uid()
    and school_id = public.current_school_id()
    and public.current_school_role() = 'student'
  );

create or replace function public.student_has_demo_access(
  target_school_id uuid,
  target_student_id uuid,
  target_feature text,
  target_scope_key text
)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.school_demo_access_grants grant_row
    where target_school_id = public.current_school_id()
      and target_student_id = auth.uid()
      and public.current_school_role() = 'student'
      and grant_row.school_id = target_school_id
      and grant_row.user_id = target_student_id
      and grant_row.feature = target_feature
      and grant_row.scope_key = target_scope_key
      and grant_row.mode = 'demo'
  );
$$;

revoke all on function public.student_has_demo_access(uuid, uuid, text, text) from public, anon;
grant execute on function public.student_has_demo_access(uuid, uuid, text, text) to authenticated;

create or replace function public.get_my_demo_access_grants()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  student_profile public.profiles%rowtype;
  access_grants jsonb;
begin
  select * into student_profile
  from public.profiles
  where id = auth.uid() and role = 'student';
  if not found then
    raise exception 'Only students can view their student access status.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'feature', feature,
    'scope_key', scope_key,
    'amount', amount,
    'currency', currency,
    'granted_at', granted_at,
    'mode', mode
  )), '[]'::jsonb)
  into access_grants
  from public.school_demo_access_grants
  where user_id = student_profile.id
    and school_id = student_profile.school_id;

  return access_grants;
end;
$$;

revoke all on function public.get_my_demo_access_grants() from public, anon;
grant execute on function public.get_my_demo_access_grants() to authenticated;

create or replace function public.demo_unlock_student_access(
  target_feature text,
  target_term text,
  target_session text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  student_profile public.profiles%rowtype;
  workspace_data jsonb;
  configured_price numeric(12, 2);
  configured_currency text;
  access_scope text;
  access_grant public.school_demo_access_grants%rowtype;
begin
  select * into student_profile
  from public.profiles
  where id = auth.uid() and role = 'student';
  if not found then
    raise exception 'Only students can request demo access.';
  end if;

  if target_feature is null or target_feature not in ('id_card', 'results') then
    raise exception 'Choose a supported student access feature.';
  end if;
  if target_feature = 'results' and (
    nullif(btrim(target_term), '') is null
    or nullif(btrim(target_session), '') is null
  ) then
    raise exception 'Choose a term and session for result access.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = student_profile.school_id;

  if target_feature = 'id_card' then
    configured_price := coalesce(nullif(workspace_data #>> '{profile,idCardPrice}', '')::numeric, 0);
    access_scope := 'student';
  else
    configured_price := coalesce(nullif(workspace_data #>> '{profile,resultAccessPrice}', '')::numeric, 0);
    access_scope := target_session || ':' || target_term;
  end if;
  configured_currency := coalesce(nullif(workspace_data #>> '{profile,currency}', ''), 'NGN');

  if configured_price <= 0 then
    raise exception 'This student feature is free; no demo unlock is needed.';
  end if;

  insert into public.school_demo_access_grants (
    school_id, user_id, feature, scope_key, amount, currency, mode
  )
  values (
    student_profile.school_id, student_profile.id, target_feature, access_scope,
    configured_price, configured_currency, 'demo'
  )
  on conflict (user_id, feature, scope_key) do nothing;

  select * into access_grant
  from public.school_demo_access_grants
  where user_id = student_profile.id
    and feature = target_feature
    and scope_key = access_scope;

  return jsonb_build_object(
    'feature', access_grant.feature,
    'scope_key', access_grant.scope_key,
    'amount', access_grant.amount,
    'currency', access_grant.currency,
    'granted_at', access_grant.granted_at,
    'mode', access_grant.mode
  );
end;
$$;

revoke all on function public.demo_unlock_student_access(text, text, text) from public, anon;
grant execute on function public.demo_unlock_student_access(text, text, text) to authenticated;

drop policy if exists "Members can read authorized student results" on public.student_results;
create policy "Members can read authorized student results"
  on public.student_results for select to authenticated
  using (
    school_id = public.current_school_id()
    and (
      public.current_school_role() = 'admin'
      or (
        public.current_school_role() = 'teacher'
        and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
      )
      or (
        public.current_school_role() = 'student'
        and student_id = auth.uid()
        and status = 'published'
        and (
          coalesce((
            select case
              when workspace.data #>> '{profile,resultAccessPrice}' ~ '^[0-9]+(\.[0-9]{1,2})?$'
                then (workspace.data #>> '{profile,resultAccessPrice}')::numeric
              else 0
            end
            from public.school_workspaces workspace
            where workspace.school_id = student_results.school_id
          ), 0) <= 0
          or public.student_has_demo_access(
            school_id,
            student_id,
            'results',
            session || ':' || term
          )
        )
      )
    )
  );

notify pgrst, 'reload schema';
