create or replace function public.teacher_can_manage_student_result(
  target_school_id uuid,
  target_student_id uuid,
  target_class_id text,
  target_subject text
)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.profiles teacher
    join public.profiles student
      on student.id = target_student_id
     and student.school_id = target_school_id
     and student.role = 'student'
    join public.school_workspaces workspace
      on workspace.school_id = target_school_id
    cross join lateral jsonb_array_elements(coalesce(workspace.data->'classes', '[]'::jsonb)) classes(class_data)
    where teacher.id = auth.uid()
      and teacher.school_id = target_school_id
      and teacher.role = 'teacher'
      and teacher.teacher_type = 'class'
      and target_class_id = any(teacher.class_ids)
      and classes.class_data->>'id' = target_class_id
      and lower(public.school_class_label(classes.class_data)) = lower(student.class_name)
  );
$$;

create or replace function public.student_can_view_results(
  target_school_id uuid,
  target_student_id uuid,
  target_term text,
  target_session text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  student_profile public.profiles%rowtype;
  configured_price numeric(12, 2);
begin
  select * into student_profile
  from public.profiles
  where id = auth.uid()
    and school_id = target_school_id
    and role = 'student'
    and id = target_student_id;
  if not found then
    return false;
  end if;

  select case
    when coalesce(workspace.data #>> '{profile,resultAccessPrice}', '') ~ '^[0-9]+(\.[0-9]{1,2})?$'
      then (workspace.data #>> '{profile,resultAccessPrice}')::numeric
    else 0
  end
  into configured_price
  from public.school_workspaces workspace
  where workspace.school_id = target_school_id;

  return coalesce(configured_price, 0) <= 0
    or public.student_has_demo_access(
      target_school_id,
      target_student_id,
      'results',
      target_session || ':' || target_term
    );
end;
$$;

revoke all on function public.student_can_view_results(uuid, uuid, text, text) from public, anon;
grant execute on function public.student_can_view_results(uuid, uuid, text, text) to authenticated;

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
        and public.student_can_view_results(school_id, student_id, term, session)
      )
    )
  );

revoke all on function public.teacher_can_manage_student_result(uuid, uuid, text, text) from public, anon;
grant execute on function public.teacher_can_manage_student_result(uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
