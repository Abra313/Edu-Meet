create or replace function public.sync_school_name_to_workspace()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if new.name is not null and btrim(new.name) <> '' then
    update public.school_workspaces
    set data = jsonb_set(
          coalesce(data, '{}'::jsonb),
          '{profile,schoolName}',
          to_jsonb(new.name),
          true
        ),
        updated_at = now()
    where school_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_school_name_to_workspace on public.schools;
create trigger sync_school_name_to_workspace
after update of name on public.schools
for each row
execute function public.sync_school_name_to_workspace();

notify pgrst, 'reload schema';
