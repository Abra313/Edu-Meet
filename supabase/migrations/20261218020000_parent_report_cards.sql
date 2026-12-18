create or replace function public.parent_can_view_student_result(
  target_school_id uuid,
  target_student_id uuid,
  target_admission_number text,
  target_session text,
  target_term text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  parent_profile public.profiles%rowtype;
  result_price numeric(12, 2);
begin
  select * into parent_profile
  from public.profiles
  where id = auth.uid()
    and school_id = target_school_id
    and role = 'parent';
  if not found then
    return false;
  end if;

  if not exists (
    select 1
    from public.profiles student_profile
    where student_profile.id = target_student_id
      and student_profile.school_id = target_school_id
      and student_profile.role = 'student'
      and upper(student_profile.admission_number) = upper(target_admission_number)
  ) then
    return false;
  end if;

  if not exists (
    select 1
    from unnest(
      coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])
      || case
        when nullif(parent_profile.linked_student_admission_number, '') is null then array[]::text[]
        else array[parent_profile.linked_student_admission_number]
      end
    ) linked(admission_number)
    where upper(linked.admission_number) = upper(target_admission_number)
  ) then
    return false;
  end if;

  select case
    when coalesce(workspace.data #>> '{profile,resultAccessPrice}', '') ~ '^[0-9]+(\.[0-9]{1,2})?$'
      then (workspace.data #>> '{profile,resultAccessPrice}')::numeric
    else 0
  end
  into result_price
  from public.school_workspaces workspace
  where workspace.school_id = target_school_id;

  if coalesce(result_price, 0) <= 0 then
    return true;
  end if;

  return exists (
    select 1
    from public.school_demo_access_grants access_grant
    where access_grant.school_id = target_school_id
      and access_grant.user_id = target_student_id
      and access_grant.feature = 'results'
      and access_grant.scope_key = target_session || ':' || target_term
      and access_grant.mode = 'demo'
  );
end;
$$;

revoke all on function public.parent_can_view_student_result(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.parent_can_view_student_result(uuid, uuid, text, text, text) to authenticated;

drop policy if exists "Parents can view linked published student results" on public.student_results;
create policy "Parents can view linked published student results"
  on public.student_results for select to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'parent'
    and status = 'published'
    and public.parent_can_view_student_result(
      school_id,
      student_id,
      admission_number,
      session,
      term
    )
  );

create or replace function public.get_student_report_class_average(
  target_student_id uuid,
  target_term text,
  target_session text
)
returns numeric
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester_profile public.profiles%rowtype;
  student_profile public.profiles%rowtype;
  target_class_id text;
  configured_price numeric(12, 2);
  average_score numeric;
begin
  select * into requester_profile
  from public.profiles
  where id = auth.uid();
  if not found then
    raise exception 'Your account is not assigned to a school.';
  end if;

  select * into student_profile
  from public.profiles
  where id = target_student_id
    and school_id = requester_profile.school_id
    and role = 'student';
  if not found then
    raise exception 'The selected student is not in your school.';
  end if;

  if requester_profile.role = 'student' then
    if requester_profile.id <> student_profile.id then
      raise exception 'Students can only view their own report summary.';
    end if;
  elsif requester_profile.role = 'parent' then
    if not public.parent_can_view_student_result(
      student_profile.school_id,
      student_profile.id,
      student_profile.admission_number,
      target_session,
      target_term
    ) then
      raise exception 'This student report is not available to your parent account.';
    end if;
  else
    raise exception 'Only a student or linked parent can view a student report summary.';
  end if;

  select result.class_id into target_class_id
  from public.student_results result
  where result.school_id = student_profile.school_id
    and result.student_id = student_profile.id
    and result.term = target_term
    and result.session = target_session
    and result.status = 'published'
  limit 1;
  if target_class_id is null then
    return null;
  end if;

  if requester_profile.role = 'student' then
    select case
      when coalesce(workspace.data #>> '{profile,resultAccessPrice}', '') ~ '^[0-9]+(\.[0-9]{1,2})?$'
        then (workspace.data #>> '{profile,resultAccessPrice}')::numeric
      else 0
    end
    into configured_price
    from public.school_workspaces workspace
    where workspace.school_id = student_profile.school_id;

    if coalesce(configured_price, 0) > 0
      and not public.student_has_demo_access(
        student_profile.school_id,
        student_profile.id,
        'results',
        target_session || ':' || target_term
      ) then
      raise exception 'Unlock access to this term before viewing the class average.';
    end if;
  end if;

  select avg(student_average)
  into average_score
  from (
    select result.student_id,
      avg(
        (result.ca_score + result.exam_score)
        / nullif(result.ca_max + result.exam_max, 0)
      ) * 100 as student_average
    from public.student_results result
    where result.school_id = student_profile.school_id
      and result.class_id = target_class_id
      and result.term = target_term
      and result.session = target_session
      and result.status = 'published'
    group by result.student_id
  ) class_results;

  return average_score;
end;
$$;

revoke all on function public.get_student_report_class_average(uuid, text, text) from public, anon;
grant execute on function public.get_student_report_class_average(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
