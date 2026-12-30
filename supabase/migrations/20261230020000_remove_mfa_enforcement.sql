create or replace function public.current_school_id()
returns uuid
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select school_id
  from public.profiles
  where id = auth.uid()
$$;

create or replace function public.current_school_role()
returns text
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select role
  from public.profiles
  where id = auth.uid()
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.platform_admins
    where user_id = auth.uid()
  )
$$;

do $$
declare
  secured_function record;
  function_definition text;
  restored_count integer := 0;
  protected_table record;
  policy_name text := 'Require AAL2 for authenticated access';
begin
  for secured_function in
    select p.oid
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    join pg_language lng on lng.oid = p.prolang
    where ns.nspname = 'public'
      and lng.lanname = 'plpgsql'
      and p.prosecdef
      and position('require_authenticated_aal2()' in lower(p.prosrc)) > 0
  loop
    function_definition := regexp_replace(
      pg_get_functiondef(secured_function.oid),
      E'(?i)\\r?\\n[[:space:]]*PERFORM public\\.require_authenticated_aal2\\(\\);\\r?\\n',
      E'\n'
    );
    if position('require_authenticated_aal2()' in lower(function_definition)) > 0 then
      raise exception 'Could not remove the MFA guard from security-definer function %.',
        secured_function.oid::regprocedure;
    end if;
    execute function_definition;
    restored_count := restored_count + 1;
  end loop;

  if restored_count = 0 then
    raise exception 'No MFA-protected functions were found to restore.';
  end if;

  for protected_table in
    select schemaname, tablename
    from pg_tables
    where schemaname = 'public'
      and rowsecurity
  loop
    execute format('drop policy if exists %I on %I.%I', policy_name, protected_table.schemaname, protected_table.tablename);
  end loop;
end
$$;

drop function public.require_authenticated_aal2();

notify pgrst, 'reload schema';
