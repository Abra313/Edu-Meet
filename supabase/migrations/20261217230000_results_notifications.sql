create table if not exists public.student_results (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  student_name text not null,
  admission_number text not null,
  class_id text not null,
  class_name text not null,
  subject text not null,
  term text not null,
  session text not null,
  ca_score numeric(7, 2) not null check (ca_score >= 0),
  ca_max numeric(7, 2) not null check (ca_max > 0 and ca_score <= ca_max),
  exam_score numeric(7, 2) not null check (exam_score >= 0),
  exam_max numeric(7, 2) not null check (exam_max > 0 and exam_score <= exam_max),
  teacher_remark text not null default '',
  principal_remark text not null default '',
  behavior_rating smallint not null check (behavior_rating between 1 and 5),
  conduct_rating smallint not null check (conduct_rating between 1 and 5),
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'published')),
  created_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  class_position integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  unique (school_id, student_id, subject, term, session)
);

create index if not exists student_results_school_class_term_idx
  on public.student_results (school_id, class_id, session, term, status);
create index if not exists student_results_student_term_idx
  on public.student_results (student_id, session, term, status);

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
      and target_class_id = any(teacher.class_ids)
      and (coalesce(teacher.teacher_type, 'class') <> 'subject'
        or target_subject = any(teacher.teacher_subjects))
      and classes.class_data->>'id' = target_class_id
      and lower(public.school_class_label(classes.class_data)) = lower(student.class_name)
  );
$$;

alter table public.student_results enable row level security;
revoke all on public.student_results from anon, authenticated;
grant select, insert, update on public.student_results to authenticated;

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
      )
    )
  );

drop policy if exists "Teachers can submit pending student results" on public.student_results;
create policy "Teachers can submit pending student results"
  on public.student_results for insert to authenticated
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status = 'pending_approval'
    and approved_by is null
    and published_at is null
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

drop policy if exists "Teachers can update their pending student results" on public.student_results;
create policy "Teachers can update their pending student results"
  on public.student_results for update to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and status = 'pending_approval'
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  )
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status = 'pending_approval'
    and approved_by is null
    and published_at is null
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

drop policy if exists "Admins can approve student results" on public.student_results;
create policy "Admins can approve student results"
  on public.student_results for update to authenticated
  using (school_id = public.current_school_id() and public.current_school_role() = 'admin')
  with check (school_id = public.current_school_id() and public.current_school_role() = 'admin');

revoke all on function public.teacher_can_manage_student_result(uuid, uuid, text, text) from public, anon;
grant execute on function public.teacher_can_manage_student_result(uuid, uuid, text, text) to authenticated;

create or replace function public.publish_class_student_results(
  target_class_id text,
  target_term text,
  target_session text,
  student_remarks jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  admin_profile public.profiles%rowtype;
  published_count integer;
begin
  select * into admin_profile
  from public.profiles
  where id = auth.uid() and role = 'admin';
  if not found then
    raise exception 'Only a school administrator can approve and release student results.';
  end if;

  update public.student_results
  set status = 'published',
      approved_by = auth.uid(),
      published_at = now(),
      principal_remark = case
        when coalesce(student_remarks, '{}'::jsonb) ? student_id::text
          then coalesce(student_remarks->>student_id::text, '')
        else principal_remark
      end,
      updated_at = now()
  where school_id = admin_profile.school_id
    and class_id = target_class_id
    and term = target_term
    and session = target_session
    and status = 'pending_approval';
  get diagnostics published_count = row_count;

  with student_totals as (
    select student_id,
      rank() over (
        order by avg((ca_score + exam_score) / nullif(ca_max + exam_max, 0)) desc
      ) as class_rank
    from public.student_results
    where school_id = admin_profile.school_id
      and class_id = target_class_id
      and term = target_term
      and session = target_session
      and status = 'published'
    group by student_id
  )
  update public.student_results result
  set class_position = totals.class_rank::integer,
      updated_at = now()
  from student_totals totals
  where result.school_id = admin_profile.school_id
    and result.class_id = target_class_id
    and result.term = target_term
    and result.session = target_session
    and result.student_id = totals.student_id
    and result.status = 'published';

  return published_count;
end;
$$;

revoke all on function public.publish_class_student_results(text, text, text, jsonb) from public, anon;
grant execute on function public.publish_class_student_results(text, text, text, jsonb) to authenticated;

create table if not exists public.school_notification_states (
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  announcement_id text not null,
  read_at timestamptz,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, announcement_id)
);

alter table public.school_notification_states enable row level security;
revoke all on public.school_notification_states from anon, authenticated;
grant select, insert, update on public.school_notification_states to authenticated;

drop policy if exists "Users manage their own school notification states" on public.school_notification_states;
create policy "Users manage their own school notification states"
  on public.school_notification_states for all to authenticated
  using (user_id = auth.uid() and school_id = public.current_school_id())
  with check (user_id = auth.uid() and school_id = public.current_school_id());

create or replace function public.get_my_class_parents()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  teacher_profile public.profiles%rowtype;
  workspace_data jsonb;
  teacher_class_names text[] := array[]::text[];
  parent_records jsonb;
begin
  select * into teacher_profile
  from public.profiles
  where id = auth.uid() and role = 'teacher';
  if not found then
    raise exception 'Only teachers can view parents linked to their classes.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = teacher_profile.school_id;
  if workspace_data is null then
    return '[]'::jsonb;
  end if;

  select coalesce(array_agg(lower(public.school_class_label(class_data))), array[]::text[])
    into teacher_class_names
  from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(class_data)
  where class_data->>'id' = any(teacher_profile.class_ids);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', parent_record->>'id',
    'authUid', parent_record->>'authUid',
    'name', parent_record->>'name',
    'email', parent_record->>'email',
    'phone', parent_record->>'phone',
    'role', 'parent',
    'status', parent_record->>'status'
  )), '[]'::jsonb)
    into parent_records
  from jsonb_array_elements(coalesce(workspace_data->'staff', '[]'::jsonb)) parents(parent_record)
  where parent_record->>'role' = 'parent'
    and exists (
      select 1
      from jsonb_array_elements(coalesce(workspace_data->'students', '[]'::jsonb)) students(student_record)
      where lower(coalesce(student_record->>'className', '')) = any(teacher_class_names)
        and (
          upper(coalesce(parent_record->>'studentAdmissionNumber', '')) = upper(coalesce(student_record->>'admissionNumber', ''))
          or exists (
            select 1
            from jsonb_array_elements_text(
              case when jsonb_typeof(parent_record->'studentAdmissionNumbers') = 'array'
                then parent_record->'studentAdmissionNumbers'
                else '[]'::jsonb
              end
            ) linked(admission_number)
            where upper(linked.admission_number) = upper(coalesce(student_record->>'admissionNumber', ''))
          )
        )
    );

  return parent_records;
end;
$$;

revoke all on function public.get_my_class_parents() from public, anon;
grant execute on function public.get_my_class_parents() to authenticated;

notify pgrst, 'reload schema';
