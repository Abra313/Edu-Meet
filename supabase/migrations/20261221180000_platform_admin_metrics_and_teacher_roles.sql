alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in (
    'super_admin',
    'admin',
    'school_admin',
    'teacher',
    'class_teacher',
    'subject_teacher',
    'student',
    'parent'
  ));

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
      count(*) filter (where role in ('admin', 'school_admin'))::integer as admin_count,
      count(*) filter (where role in ('teacher', 'class_teacher', 'subject_teacher'))::integer as teacher_count,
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
      school.city,
      school.state,
      school.country,
      school.created_at,
      coalesce(profile_counts.admin_count, 0) as admin_count,
      coalesce(profile_counts.teacher_count, 0) as teacher_count,
      coalesce(profile_counts.student_count, 0) as student_count,
      coalesce(profile_counts.parent_count, 0) as parent_count,
      subscription.status as subscription_status
    from public.schools school
    left join profile_counts on profile_counts.school_id = school.id
    left join lateral (
      select current_subscription.status
      from public.school_subscriptions current_subscription
      where current_subscription.school_id = school.id
      order by current_subscription.updated_at desc, current_subscription.created_at desc
      limit 1
    ) subscription on true
  ),
  growth_rows as (
    select
      month_start,
      (select count(*)::integer
       from public.schools school
       where school.created_at >= month_start
         and school.created_at < month_start + interval '1 month') as schools,
      (select count(*)::integer
       from public.profiles profile
       where profile.created_at >= month_start
         and profile.created_at < month_start + interval '1 month'
         and profile.role in ('teacher', 'class_teacher', 'subject_teacher')) as staff,
      (select count(*)::integer
       from public.profiles profile
       where profile.created_at >= month_start
         and profile.created_at < month_start + interval '1 month'
         and profile.role = 'student') as students,
      (select count(*)::integer
       from public.profiles profile
       where profile.created_at >= month_start
         and profile.created_at < month_start + interval '1 month'
         and profile.role = 'parent') as parents
    from generate_series(
      date_trunc('month', now()) - interval '11 months',
      date_trunc('month', now()),
      interval '1 month'
    ) as months(month_start)
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'schools', count(*),
      'activeSchools', count(*) filter (where lower(coalesce(status, '')) = 'active'),
      'suspendedSchools', count(*) filter (where lower(coalesce(status, '')) = 'suspended'),
      'pendingSchools', count(*) filter (where lower(coalesce(status, '')) in ('pending', 'pending_approval')),
      'staff', coalesce(sum(admin_count + teacher_count), 0),
      'schoolAdmins', coalesce(sum(admin_count), 0),
      'students', coalesce(sum(student_count), 0),
      'parents', coalesce(sum(parent_count), 0),
      'platformUsers', (
        select count(*)::integer
        from (
          select id as user_id from public.profiles
          union
          select user_id from public.platform_admins
        ) platform_users
      ),
      'activeSubscriptions', (
        select count(*)::integer
        from public.school_subscriptions subscription
        where lower(subscription.status) = 'active'
          and (subscription.end_date is null or subscription.end_date >= now())
      ),
      'expiredSubscriptions', (
        select count(*)::integer
        from public.school_subscriptions subscription
        where lower(subscription.status) = 'expired'
           or subscription.end_date < now()
      ),
      'newSchoolsThisMonth', count(*) filter (
        where created_at >= date_trunc('month', now())
          and created_at < date_trunc('month', now()) + interval '1 month'
      )
    ),
    'growth', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'month', to_char(month_start, 'YYYY-MM'),
        'schools', schools,
        'staff', staff,
        'students', students,
        'parents', parents
      ) order by month_start), '[]'::jsonb)
      from growth_rows
    ),
    'schools', coalesce(
      jsonb_agg(jsonb_build_object(
        'id', id,
        'name', name,
        'schoolCode', school_code,
        'status', status,
        'city', city,
        'state', state,
        'country', country,
        'subscriptionStatus', subscription_status,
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

revoke all on function public.get_platform_admin_dashboard() from public, anon;
grant execute on function public.get_platform_admin_dashboard() to authenticated;

notify pgrst, 'reload schema';
