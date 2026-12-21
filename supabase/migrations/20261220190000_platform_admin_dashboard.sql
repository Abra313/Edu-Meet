create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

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
  );
$$;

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
      'admins', coalesce(sum(admin_count), 0),
      'teachers', coalesce(sum(teacher_count), 0),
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

revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.get_platform_admin_dashboard() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.get_platform_admin_dashboard() to authenticated;

notify pgrst, 'reload schema';
