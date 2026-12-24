alter table public.school_fee_schedules
  alter column school_id set default public.current_school_id();

drop policy if exists "School admins manage fee schedules"
  on public.school_fee_schedules;
create policy "School admins manage fee schedules"
  on public.school_fee_schedules for all to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'admin'
  )
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'admin'
  );

grant select, insert, update, delete on public.school_fee_schedules to authenticated;

notify pgrst, 'reload schema';
