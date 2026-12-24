alter table public.profiles
  add column if not exists status varchar(30) not null default 'active';

create table if not exists public.platform_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists platform_audit_logs_created_at_idx
  on public.platform_audit_logs (created_at desc);
alter table public.platform_audit_logs enable row level security;
revoke all on public.platform_audit_logs from public, anon, authenticated;

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;

insert into public.platform_settings (key, value) values
  ('maintenance_mode', '{"enabled":false}'::jsonb),
  ('registration_enabled', '{"enabled":true}'::jsonb),
  ('require_mfa', '{"enabled":false}'::jsonb),
  ('support_message', '{"text":"Edu-Meet support is available."}'::jsonb)
on conflict (key) do nothing;

create or replace function public.log_platform_audit(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  insert into public.platform_audit_logs (actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;
revoke all on function public.log_platform_audit(text, text, text, jsonb) from public, anon;
grant execute on function public.log_platform_audit(text, text, text, jsonb) to authenticated;

create or replace function public.set_platform_school_status(
  target_school_id uuid,
  target_status text,
  reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  normalized_status text;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can change school status.'
      using errcode = '42501';
  end if;
  normalized_status := lower(trim(coalesce(target_status, '')));
  if normalized_status not in ('active', 'pending', 'pending_approval', 'suspended', 'inactive') then
    raise exception 'Invalid school status.';
  end if;
  update public.schools
  set status = normalized_status, updated_at = now()
  where id = target_school_id;
  if not found then
    raise exception 'This school no longer exists.';
  end if;
  perform public.log_platform_audit(
    'school.status_changed',
    'school',
    target_school_id::text,
    jsonb_build_object('status', normalized_status, 'reason', nullif(trim(coalesce(reason, '')), ''))
  );
end;
$$;

create or replace function public.set_platform_admin(target_user_id uuid, should_be_admin boolean)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  remaining_admins integer;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can manage platform administrators.'
      using errcode = '42501';
  end if;
  if should_be_admin then
    if not exists (select 1 from auth.users where id = target_user_id) then
      raise exception 'This account no longer exists.';
    end if;
    insert into public.platform_admins (user_id)
    values (target_user_id)
    on conflict (user_id) do nothing;
  else
    if target_user_id = auth.uid() then
      raise exception 'You cannot remove your own platform administrator access.';
    end if;
    delete from public.platform_admins where user_id = target_user_id;
    select count(*) into remaining_admins from public.platform_admins;
    if remaining_admins = 0 then
      raise exception 'At least one platform administrator must remain.';
    end if;
  end if;
  perform public.log_platform_audit(
    case when should_be_admin then 'platform_admin.granted' else 'platform_admin.revoked' end,
    'user',
    target_user_id::text,
    jsonb_build_object('enabled', should_be_admin)
  );
end;
$$;

create or replace function public.set_platform_user_status(
  target_user_id uuid,
  target_status text,
  reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  normalized_status text;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can manage platform users.'
      using errcode = '42501';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'You cannot suspend your own account.';
  end if;
  normalized_status := lower(trim(coalesce(target_status, '')));
  if normalized_status not in ('active', 'suspended') then
    raise exception 'Invalid user status.';
  end if;

  update public.profiles set status = normalized_status where id = target_user_id;
  update auth.users
  set banned_until = case when normalized_status = 'suspended' then 'infinity'::timestamptz else null end
  where id = target_user_id;
  if not exists (select 1 from auth.users where id = target_user_id) then
    raise exception 'This account no longer exists.';
  end if;
  perform public.log_platform_audit(
    case when normalized_status = 'suspended' then 'user.suspended' else 'user.reactivated' end,
    'user',
    target_user_id::text,
    jsonb_build_object('status', normalized_status, 'reason', nullif(trim(coalesce(reason, '')), ''))
  );
end;
$$;

create or replace function public.list_platform_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view platform users.'
      using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', account.id,
    'email', account.email,
    'name', coalesce(profile.full_name, account.raw_user_meta_data->>'full_name', account.email),
    'role', coalesce(profile.role, 'platform_admin'),
    'status', case
      when account.banned_until is not null and account.banned_until > now() then 'suspended'
      else coalesce(profile.status, 'active')
    end,
    'schoolId', profile.school_id,
    'schoolName', school.name,
    'isPlatformAdmin', platform_admin.user_id is not null,
    'createdAt', account.created_at,
    'lastSignInAt', account.last_sign_in_at
  ) order by account.created_at desc), '[]'::jsonb)
  into result
  from auth.users account
  left join public.profiles profile on profile.id = account.id
  left join public.schools school on school.id = profile.school_id
  left join public.platform_admins platform_admin on platform_admin.user_id = account.id;
  return result;
end;
$$;

create or replace function public.list_platform_audit_logs(limit_count integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view audit logs.'
      using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'createdAt', audit.created_at,
      'action', audit.action,
      'targetType', audit.target_type,
      'targetId', audit.target_id,
      'metadata', audit.metadata,
      'actorName', coalesce(profile.full_name, account.email, 'System'),
      'actorEmail', account.email
    ) order by audit.created_at desc)
    from (
      select *
      from public.platform_audit_logs
      order by created_at desc
      limit greatest(1, least(coalesce(limit_count, 100), 500))
    ) audit
    left join auth.users account on account.id = audit.actor_id
    left join public.profiles profile on profile.id = audit.actor_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_platform_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view platform settings.'
      using errcode = '42501';
  end if;
  return coalesce((select jsonb_object_agg(setting.key, setting.value) from public.platform_settings setting), '{}'::jsonb);
end;
$$;

create or replace function public.update_platform_setting(setting_key text, setting_value jsonb)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can change platform settings.'
      using errcode = '42501';
  end if;
  if setting_key not in ('maintenance_mode', 'registration_enabled', 'require_mfa', 'support_message') then
    raise exception 'Unknown platform setting.';
  end if;
  insert into public.platform_settings (key, value, updated_by, updated_at)
  values (setting_key, coalesce(setting_value, '{}'::jsonb), auth.uid(), now())
  on conflict (key) do update
    set value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform public.log_platform_audit(
    'setting.updated',
    'setting',
    setting_key,
    jsonb_build_object('value', coalesce(setting_value, '{}'::jsonb))
  );
end;
$$;

revoke all on function public.set_platform_school_status(uuid, text, text) from public, anon;
revoke all on function public.set_platform_admin(uuid, boolean) from public, anon;
revoke all on function public.set_platform_user_status(uuid, text, text) from public, anon;
revoke all on function public.list_platform_users() from public, anon;
revoke all on function public.list_platform_audit_logs(integer) from public, anon;
revoke all on function public.get_platform_settings() from public, anon;
revoke all on function public.update_platform_setting(text, jsonb) from public, anon;

grant execute on function public.set_platform_school_status(uuid, text, text) to authenticated;
grant execute on function public.set_platform_admin(uuid, boolean) to authenticated;
grant execute on function public.set_platform_user_status(uuid, text, text) to authenticated;
grant execute on function public.list_platform_users() to authenticated;
grant execute on function public.list_platform_audit_logs(integer) to authenticated;
grant execute on function public.get_platform_settings() to authenticated;
grant execute on function public.update_platform_setting(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
