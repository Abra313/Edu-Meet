create or replace function public.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select case
    when auth.jwt() ->> 'aal' = 'aal2' then profile.school_id
    else null
  end
  from public.profiles profile
  where profile.id = auth.uid()
$$;

create or replace function public.current_school_role()
returns text
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select case
    when auth.jwt() ->> 'aal' = 'aal2' then profile.role
    else null
  end
  from public.profiles profile
  where profile.id = auth.uid()
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select auth.jwt() ->> 'aal' = 'aal2'
    and exists (
      select 1
      from public.platform_admins
      where user_id = auth.uid()
    )
$$;

create or replace function public.require_authenticated_aal2()
returns void
language plpgsql
stable
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if auth.uid() is not null and auth.jwt() ->> 'aal' is distinct from 'aal2' then
    raise exception 'Authenticator verification is required.'
      using errcode = '42501';
  end if;
end
$$;

revoke all on function public.require_authenticated_aal2() from public, anon, authenticated;

do $$
declare
  secured_function record;
  function_definition text;
  patched_count integer := 0;
begin
  for secured_function in
    select p.oid
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    join pg_language lng on lng.oid = p.prolang
    where ns.nspname = 'public'
      and lng.lanname = 'plpgsql'
      and p.prosecdef
      and position('auth.uid()' in lower(p.prosrc)) > 0
  loop
    function_definition := pg_get_functiondef(secured_function.oid);
    function_definition := regexp_replace(
      function_definition,
      E'(?i)\\r?\\n[[:space:]]*BEGIN\\r?\\n',
      E'\nBEGIN\n  PERFORM public.require_authenticated_aal2();\n'
    );
    if position('perform public.require_authenticated_aal2();' in lower(function_definition)) = 0 then
      raise exception 'Could not add the AAL2 guard to security-definer function %.',
        secured_function.oid::regprocedure;
    end if;
    execute function_definition;
    patched_count := patched_count + 1;
  end loop;

  if patched_count = 0 then
    raise exception 'No authenticated security-definer functions were found to protect.';
  end if;
end
$$;

do $$
declare
  protected_table record;
  policy_name text := 'Require AAL2 for authenticated access';
begin
  for protected_table in
    select schemaname, tablename
    from pg_tables
    where schemaname = 'public'
      and rowsecurity
  loop
    execute format('drop policy if exists %I on %I.%I', policy_name, protected_table.schemaname, protected_table.tablename);
    execute format(
      'create policy %I on %I.%I as restrictive for all to authenticated using ((select auth.jwt() ->> ''aal'') = ''aal2'') with check ((select auth.jwt() ->> ''aal'') = ''aal2'')',
      policy_name,
      protected_table.schemaname,
      protected_table.tablename
    );
  end loop;
end
$$;

notify pgrst, 'reload schema';
