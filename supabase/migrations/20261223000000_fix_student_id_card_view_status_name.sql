create or replace function public.get_school_student_id_card_view_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  admin_profile public.profiles%rowtype;
  view_status jsonb;
begin
  select *
    into admin_profile
  from public.profiles
  where id = auth.uid()
    and role in ('admin', 'school_admin');

  if not found then
    raise exception 'Only a school administrator can view student ID-card status.'
      using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'studentId', student.id,
    'studentName', student.full_name,
    'className', student.class_name,
    'viewedAt', student_views.viewed_at
  ) order by student.full_name), '[]'::jsonb)
    into view_status
  from public.profiles student
  left join (
    select school_id, student_id, min(viewed_at) as viewed_at
    from public.parent_student_id_card_views
    where school_id = admin_profile.school_id
    group by school_id, student_id
  ) student_views
    on student_views.school_id = student.school_id
   and student_views.student_id = student.id
  where student.school_id = admin_profile.school_id
    and student.role = 'student';

  return view_status;
end;
$$;

notify pgrst, 'reload schema';
