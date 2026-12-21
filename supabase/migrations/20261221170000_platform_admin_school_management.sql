create or replace function public.get_platform_admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  dashboard_data jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view platform data.'
      using errcode = '42501';
  end if;

  with profile_counts as (
    select
      school_id,
      count(*) filter (where role = 'admin')::integer as admin_count,
      count(*) filter (where role = 'teacher')::integer as teacher_count,
      count(*) filter (where role = 'student')::integer as student_count,
      count(*) filter (where role = 'parent')::integer as parent_count
    from public.profiles
    group by school_id
  ),
  school_rows as (
    select
      school.id,
      school.name,
      school.school_code,
      school.status,
      school.created_at,
      coalesce(profile_counts.admin_count, 0) as admin_count,
      coalesce(profile_counts.teacher_count, 0) as teacher_count,
      coalesce(profile_counts.student_count, 0) as student_count,
      coalesce(profile_counts.parent_count, 0) as parent_count
    from public.schools school
    left join profile_counts on profile_counts.school_id = school.id
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'schools', count(*),
      'activeSchools', count(*) filter (where lower(coalesce(status, '')) = 'active'),
      'inactiveSchools', count(*) filter (where lower(coalesce(status, '')) = 'inactive'),
      'staff', coalesce(sum(admin_count + teacher_count), 0),
      'students', coalesce(sum(student_count), 0),
      'parents', coalesce(sum(parent_count), 0)
    ),
    'schools', coalesce(
      jsonb_agg(jsonb_build_object(
        'id', id,
        'name', name,
        'schoolCode', school_code,
        'status', status,
        'createdAt', created_at,
        'adminCount', admin_count,
        'teacherCount', teacher_count,
        'studentCount', student_count,
        'parentCount', parent_count
      ) order by created_at desc),
      '[]'::jsonb
    )
  )
  into dashboard_data
  from school_rows;

  return dashboard_data;
end;
$$;

create or replace function public.delete_inactive_platform_school(target_school_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_status text;
  school_user_ids uuid[];
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can delete schools.'
      using errcode = '42501';
  end if;

  select status
    into target_status
  from public.schools
  where id = target_school_id
  for update;

  if not found then
    raise exception 'This school no longer exists.';
  end if;
  if lower(trim(coalesce(target_status, ''))) <> 'inactive' then
    raise exception 'Only inactive schools can be deleted.';
  end if;

  select coalesce(array_agg(id), array[]::uuid[])
    into school_user_ids
  from public.profiles
  where school_id = target_school_id;

  delete from public.schools where id = target_school_id;
  delete from auth.users where id = any(school_user_ids);
end;
$$;

revoke all on function public.get_platform_admin_dashboard() from public, anon;
revoke all on function public.delete_inactive_platform_school(uuid) from public, anon;
grant execute on function public.get_platform_admin_dashboard() to authenticated;
grant execute on function public.delete_inactive_platform_school(uuid) to authenticated;

notify pgrst, 'reload schema';
