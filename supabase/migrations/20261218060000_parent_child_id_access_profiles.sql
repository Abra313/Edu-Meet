create or replace function public.get_my_demo_access_grants()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  linked_ids uuid[];
  access_grants jsonb;
begin
  select * into requester
  from public.profiles
  where id = auth.uid();

  if not found then
    raise exception 'Only school members can view student access status.';
  end if;

  if requester.role = 'student' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'feature', access.feature,
      'scope_key', access.scope_key,
      'amount', access.amount,
      'currency', access.currency,
      'granted_at', access.granted_at,
      'mode', access.mode
    )), '[]'::jsonb)
    into access_grants
    from public.school_demo_access_grants access
    where access.user_id = requester.id
      and access.school_id = requester.school_id;
  elsif requester.role = 'parent' then
    select array_agg(profile.id)
    into linked_ids
    from public.profiles profile
    where profile.school_id = requester.school_id
      and profile.role = 'student'
      and upper(profile.admission_number) = any(
        select upper(value)
        from unnest(coalesce(requester.linked_student_admission_numbers, array[]::text[])) value
      );

    select coalesce(jsonb_agg(jsonb_build_object(
      'feature', access.feature,
      'scope_key', access.scope_key,
      'amount', access.amount,
      'currency', access.currency,
      'granted_at', access.granted_at,
      'mode', access.mode
    )), '[]'::jsonb)
    into access_grants
    from public.school_demo_access_grants access
    where access.school_id = requester.school_id
      and access.user_id = any(coalesce(linked_ids, array[]::uuid[]));
  else
    return '[]'::jsonb;
  end if;

  return access_grants;
end;
$$;

revoke all on function public.get_my_demo_access_grants() from public, anon;
grant execute on function public.get_my_demo_access_grants() to authenticated;

create or replace function public.demo_unlock_student_access(
  target_feature text,
  target_term text,
  target_session text,
  target_student_admission text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  target_student public.profiles%rowtype;
  workspace_data jsonb;
  configured_price numeric(12, 2);
  configured_currency text;
  access_scope text;
  access_grant public.school_demo_access_grants%rowtype;
begin
  select * into requester
  from public.profiles
  where id = auth.uid();

  if requester.role = 'student' then
    target_student := requester;
  elsif requester.role = 'parent' then
    select * into target_student
    from public.profiles
    where school_id = requester.school_id
      and role = 'student'
      and upper(admission_number) = upper(nullif(btrim(target_student_admission), ''));
    if not found then
      raise exception 'The requested student was not found.';
    end if;
    if not (upper(target_student.admission_number) = any(
      select upper(value)
      from unnest(coalesce(requester.linked_student_admission_numbers, array[]::text[])) value
    )) then
      raise exception 'This student is not linked to your parent account.';
    end if;
  else
    raise exception 'Only students or parents can request student access.';
  end if;

  if target_feature is null or target_feature not in ('id_card', 'results') then
    raise exception 'Choose a supported student access feature.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = requester.school_id;

  if target_feature = 'id_card' then
    configured_price := coalesce(nullif(workspace_data #>> '{profile,idCardPrice}', '')::numeric, 0);
    if requester.role = 'parent' then
      access_scope := 'admission:' || upper(target_student.admission_number);
    else
      access_scope := 'student';
    end if;
  else
    if requester.role <> 'student' then
      raise exception 'Result access unlock is available to students.';
    end if;
    configured_price := coalesce(nullif(workspace_data #>> '{profile,resultAccessPrice}', '')::numeric, 0);
    access_scope := target_session || ':' || target_term;
  end if;

  configured_currency := coalesce(nullif(workspace_data #>> '{profile,currency}', ''), 'NGN');
  if configured_price <= 0 then
    raise exception 'This feature is free; no unlock is needed.';
  end if;

  insert into public.school_demo_access_grants (
    school_id, user_id, feature, scope_key, amount, currency, mode
  )
  values (
    requester.school_id, target_student.id, target_feature, access_scope,
    configured_price, configured_currency, 'demo'
  )
  on conflict (user_id, feature, scope_key) do nothing;

  select * into access_grant
  from public.school_demo_access_grants
  where user_id = target_student.id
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

revoke all on function public.demo_unlock_student_access(text, text, text, text) from public, anon;
grant execute on function public.demo_unlock_student_access(text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
