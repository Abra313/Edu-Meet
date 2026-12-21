create table if not exists public.parent_student_id_card_views (
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (school_id, student_id, parent_id)
);

alter table public.parent_student_id_card_views enable row level security;
revoke all on public.parent_student_id_card_views from public, anon, authenticated;

create or replace function public.record_parent_student_id_card_view(target_student_admission text)
returns timestamptz
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  parent_profile public.profiles%rowtype;
  student_profile public.profiles%rowtype;
  first_viewed_at timestamptz;
  target_admission text := upper(nullif(btrim(target_student_admission), ''));
begin
  select *
    into parent_profile
  from public.profiles
  where id = auth.uid()
    and role = 'parent';

  if not found then
    raise exception 'Only a parent can record a student ID-card view.'
      using errcode = '42501';
  end if;

  if target_admission is null then
    raise exception 'Choose a linked student before opening the ID card.';
  end if;

  select *
    into student_profile
  from public.profiles
  where school_id = parent_profile.school_id
    and role = 'student'
    and upper(admission_number) = target_admission;

  if not found then
    raise exception 'The requested student was not found.';
  end if;

  if not exists (
    select 1
    from unnest(coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])) linked(admission_number)
    where upper(btrim(linked.admission_number)) = target_admission
  ) and target_admission <> upper(coalesce(parent_profile.linked_student_admission_number, '')) then
    raise exception 'This student is not linked to your parent account.'
      using errcode = '42501';
  end if;

  insert into public.parent_student_id_card_views (school_id, student_id, parent_id)
  values (parent_profile.school_id, student_profile.id, parent_profile.id)
  on conflict (school_id, student_id, parent_id) do nothing;

  select viewed_at
    into first_viewed_at
  from public.parent_student_id_card_views
  where school_id = parent_profile.school_id
    and student_id = student_profile.id
    and parent_id = parent_profile.id;

  return first_viewed_at;
end;
$$;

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
    'studentName', student.name,
    'className', student.class_name,
    'viewedAt', student_views.viewed_at
  ) order by student.name), '[]'::jsonb)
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

revoke all on function public.record_parent_student_id_card_view(text) from public, anon;
revoke all on function public.get_school_student_id_card_view_status() from public, anon;
grant execute on function public.record_parent_student_id_card_view(text) to authenticated;
grant execute on function public.get_school_student_id_card_view_status() to authenticated;

notify pgrst, 'reload schema';
