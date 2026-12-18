create sequence if not exists public.school_code_sequence;

alter table public.schools
  add column if not exists school_code text;

update public.schools school
set school_code = 'SCH/2026/' || lpad(nextval('public.school_code_sequence')::text, 4, '0')
where school.school_code is null or btrim(school.school_code) = '';

alter table public.schools alter column school_code set not null;
alter table public.schools
  alter column school_code
  set default ('SCH/2026/' || lpad(nextval('public.school_code_sequence')::text, 4, '0'));
alter table public.schools
  add constraint schools_school_code_format
  check (school_code ~ '^[A-Z0-9]{2,8}/[0-9]{4}/[0-9]{4}$');
create unique index if not exists schools_school_code_unique
  on public.schools (upper(school_code));

alter table public.profiles
  add column if not exists linked_student_admission_numbers text[] not null default array[]::text[];

update public.profiles
set linked_student_admission_numbers = array[linked_student_admission_number]
where role = 'parent'
  and linked_student_admission_number <> ''
  and cardinality(linked_student_admission_numbers) = 0;

create or replace function public.create_school_for_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  target_school_id uuid;
  requested_code text;
  generated_code text;
begin
  if coalesce(new.raw_user_meta_data->>'signup_type', '') <> 'school_owner' then
    return new;
  end if;

  target_school_id := public.ensure_school_owner_records(new.id, new.email, new.raw_user_meta_data);
  requested_code := upper(trim(coalesce(new.raw_user_meta_data->>'school_code', '')));
  if requested_code <> '' and requested_code !~ '^[A-Z0-9]{2,8}/[0-9]{4}/[0-9]{4}$' then
    raise exception 'School code must use the format EJS/2000/0001.';
  end if;
  generated_code := 'SCH/2026/' || lpad(nextval('public.school_code_sequence')::text, 4, '0');

  update public.schools
  set school_code = coalesce(nullif(requested_code, ''), generated_code),
      updated_at = now()
  where id = target_school_id;

  return new;
end;
$$;

drop policy if exists "Public can view active school pages" on public.schools;
create policy "Public can view active school pages"
  on public.schools for select to anon
  using (status = 'active');

revoke select on public.schools from public, anon;
grant select (name, slug, school_code, phone, address, logo_url, website, motto, status)
  on public.schools to anon;
grant update (school_code) on public.schools to authenticated;

create or replace function public.get_my_school_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  user_profile public.profiles%rowtype;
  workspace_data jsonb;
  result_data jsonb;
  visible_classes jsonb := '[]'::jsonb;
  visible_students jsonb := '[]'::jsonb;
  visible_staff jsonb := '[]'::jsonb;
  visible_attendance jsonb := '[]'::jsonb;
  visible_timetable jsonb := '[]'::jsonb;
  visible_assessments jsonb := '[]'::jsonb;
  class_names text[] := array[]::text[];
  class_ids text[] := array[]::text[];
  student_ids text[] := array[]::text[];
  target_admission text;
begin
  select * into user_profile from public.profiles where id = auth.uid();
  if not found then raise exception 'Your account is not assigned to a school.'; end if;

  select data into workspace_data from public.school_workspaces where school_id = user_profile.school_id;
  if workspace_data is null then
    workspace_data := jsonb_build_object(
      'profile', jsonb_build_object('schoolName', (select name from public.schools where id = user_profile.school_id), 'session', '2026/2027', 'term', 'First term', 'currency', 'NGN'),
      'students', '[]'::jsonb, 'staff', '[]'::jsonb, 'classes', '[]'::jsonb,
      'attendance', '[]'::jsonb, 'classTimetable', '[]'::jsonb, 'scheduledAssessments', '[]'::jsonb,
      'cbtExams', '[]'::jsonb, 'cbtAttempts', '[]'::jsonb,
      'announcements', '[]'::jsonb, 'events', '[]'::jsonb, 'payments', '[]'::jsonb, 'feeCharges', '[]'::jsonb
    );
  end if;
  if user_profile.role = 'admin' then return workspace_data; end if;

  if user_profile.role = 'teacher' then
    class_ids := user_profile.class_ids;
    select coalesce(array_agg(public.school_class_label(item)), array[]::text[])
      into class_names
      from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(item)
      where item->>'id' = any(class_ids);
    select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_classes
      from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(item)
      where item->>'id' = any(class_ids);
    select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_students
      from jsonb_array_elements(coalesce(workspace_data->'students', '[]'::jsonb)) students(item)
      where lower(coalesce(item->>'className', '')) = any(select lower(value) from unnest(class_names) value);
    visible_staff := jsonb_build_array(jsonb_build_object(
      'id', user_profile.id::text, 'authUid', user_profile.id::text,
      'name', user_profile.full_name, 'email', user_profile.email,
      'role', user_profile.role, 'teacherType', coalesce(user_profile.teacher_type, 'class'),
      'classIds', to_jsonb(user_profile.class_ids),
      'subject', coalesce(user_profile.teacher_subject, ''),
      'subjects', coalesce(to_jsonb(user_profile.teacher_subjects), '[]'::jsonb),
      'status', user_profile.status
    ));
  else
    target_admission := case when user_profile.role = 'student'
      then user_profile.admission_number else user_profile.linked_student_admission_number end;
    select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_students
      from jsonb_array_elements(coalesce(workspace_data->'students', '[]'::jsonb)) students(item)
      where upper(coalesce(item->>'admissionNumber', '')) = upper(coalesce(target_admission, ''));
    select coalesce(array_agg(item->>'id'), array[]::text[]),
           coalesce(array_agg(lower(public.school_class_label(classes.item))), array[]::text[])
      into class_ids, class_names
      from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(item)
      where exists (
        select 1 from jsonb_array_elements(visible_students) students(student)
        where lower(coalesce(students.student->>'className', '')) = lower(public.school_class_label(classes.item))
      );
    select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_classes
      from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(item)
      where item->>'id' = any(class_ids);
    if user_profile.role = 'parent' then
      visible_staff := jsonb_build_array(jsonb_build_object(
        'id', user_profile.id::text, 'authUid', user_profile.id::text,
        'name', user_profile.full_name, 'email', user_profile.email,
        'role', user_profile.role,
        'studentAdmissionNumber', user_profile.linked_student_admission_number
      ));
    end if;
  end if;

  select coalesce(array_agg(item->>'id'), array[]::text[]) into student_ids
    from jsonb_array_elements(visible_students) students(item);
  select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_attendance
    from jsonb_array_elements(coalesce(workspace_data->'attendance', '[]'::jsonb)) attendance(item)
    where item->>'studentId' = any(student_ids);
  select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_timetable
    from jsonb_array_elements(coalesce(workspace_data->'classTimetable', '[]'::jsonb)) timetable(item)
    where item->>'classId' = any(class_ids);
  select coalesce(jsonb_agg(item), '[]'::jsonb) into visible_assessments
    from jsonb_array_elements(coalesce(workspace_data->'scheduledAssessments', '[]'::jsonb)) assessments(item)
    where item->>'classId' = any(class_ids);

  result_data := workspace_data || jsonb_build_object(
    'students', visible_students, 'classes', visible_classes, 'staff', visible_staff,
    'attendance', visible_attendance, 'classTimetable', visible_timetable,
    'scheduledAssessments', visible_assessments, 'cbtExams', '[]'::jsonb,
    'cbtAttempts', '[]'::jsonb, 'payments', '[]'::jsonb, 'feeCharges', '[]'::jsonb
  );
  return result_data;
end;
$$;

create or replace function public.get_my_parent_students()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  parent_profile public.profiles%rowtype;
  workspace_data jsonb;
  visible_students jsonb := '[]'::jsonb;
  visible_classes jsonb := '[]'::jsonb;
  visible_attendance jsonb := '[]'::jsonb;
  visible_timetable jsonb := '[]'::jsonb;
  visible_assessments jsonb := '[]'::jsonb;
  student_ids text[] := array[]::text[];
  class_ids text[] := array[]::text[];
  class_names text[] := array[]::text[];
begin
  select * into parent_profile from public.profiles where id = auth.uid();
  if not found or parent_profile.role <> 'parent' then
    raise exception 'Only parent accounts can access linked student records.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = parent_profile.school_id;

  if workspace_data is null then
    return jsonb_build_object('students', visible_students, 'classes', visible_classes,
      'attendance', visible_attendance, 'classTimetable', visible_timetable,
      'scheduledAssessments', visible_assessments);
  end if;

  select coalesce(jsonb_agg(student), '[]'::jsonb)
    into visible_students
  from jsonb_array_elements(coalesce(workspace_data->'students', '[]'::jsonb)) students(student)
  where upper(coalesce(student->>'admissionNumber', '')) =
    any(select upper(value) from unnest(parent_profile.linked_student_admission_numbers) value);

  select coalesce(array_agg(student->>'id'), array[]::text[]),
         coalesce(array_agg(distinct lower(student->>'className')), array[]::text[])
    into student_ids, class_names
  from jsonb_array_elements(visible_students) students(student);

  select coalesce(array_agg(class_data->>'id'), array[]::text[])
    into class_ids
  from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(class_data)
  where lower(public.school_class_label(class_data)) = any(class_names);

  select coalesce(jsonb_agg(class_data), '[]'::jsonb)
    into visible_classes
  from jsonb_array_elements(coalesce(workspace_data->'classes', '[]'::jsonb)) classes(class_data)
  where class_data->>'id' = any(class_ids);

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into visible_attendance
  from jsonb_array_elements(coalesce(workspace_data->'attendance', '[]'::jsonb)) attendance(item)
  where item->>'studentId' = any(student_ids);

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into visible_timetable
  from jsonb_array_elements(coalesce(workspace_data->'classTimetable', '[]'::jsonb)) timetable(item)
  where item->>'classId' = any(class_ids);

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into visible_assessments
  from jsonb_array_elements(coalesce(workspace_data->'scheduledAssessments', '[]'::jsonb)) assessments(item)
  where item->>'classId' = any(class_ids);

  return jsonb_build_object('students', visible_students, 'classes', visible_classes,
    'attendance', visible_attendance, 'classTimetable', visible_timetable,
    'scheduledAssessments', visible_assessments);
end;
$$;

create table if not exists public.cbt_attempts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  exam_id text not null,
  student_id uuid not null references public.profiles(id) on delete cascade,
  student_name text not null,
  answers jsonb not null default '[]'::jsonb,
  score integer not null,
  total_questions integer not null,
  submitted_at timestamptz not null default now(),
  unique (school_id, exam_id, student_id)
);

alter table public.cbt_attempts enable row level security;
revoke all on public.cbt_attempts from anon, authenticated;

create or replace function public.save_my_school_workspace(workspace_data jsonb)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  user_profile public.profiles%rowtype;
  existing_data jsonb;
  other_attendance jsonb;
  own_attendance jsonb;
  other_exams jsonb;
  own_exams jsonb;
  entry jsonb;
  question_entry jsonb;
  student_in_scope boolean;
  class_in_scope boolean;
begin
  select * into user_profile from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Your account is not assigned to a school.';
  end if;

  if user_profile.role = 'admin' then
    insert into public.school_workspaces (school_id, data, updated_by, updated_at)
    values (user_profile.school_id, workspace_data, auth.uid(), now())
    on conflict (school_id) do update
      set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

    update public.schools
    set name = coalesce(nullif(trim(workspace_data #>> '{profile,schoolName}'), ''), name),
        school_code = coalesce(nullif(upper(trim(workspace_data #>> '{profile,schoolCode}')), ''), school_code),
        phone = nullif(trim(workspace_data #>> '{profile,phone}'), ''),
        address = nullif(trim(workspace_data #>> '{profile,address}'), ''),
        logo_url = nullif(workspace_data #>> '{profile,logoDataUri}', ''),
        updated_at = now()
    where id = user_profile.school_id;
    return;
  end if;

  if user_profile.role <> 'teacher' then
    raise exception 'Only school administrators and teachers can save workspace data.';
  end if;

  select data into existing_data from public.school_workspaces where school_id = user_profile.school_id;
  if existing_data is null then
    raise exception 'School workspace has not been initialized by an administrator.';
  end if;
  if jsonb_typeof(workspace_data->'attendance') <> 'array' then
    raise exception 'Attendance data is invalid.';
  end if;

  for entry in
    select value
    from jsonb_array_elements(workspace_data->'attendance') attendance_entry(value)
    where value->>'teacherId' = auth.uid()::text
  loop
    if coalesce(user_profile.teacher_type, 'class') <> 'class' then
      raise exception 'Only class teachers can submit student attendance.';
    end if;
    select exists (
      select 1
      from jsonb_array_elements(coalesce(existing_data->'students', '[]'::jsonb)) students(student)
      join jsonb_array_elements(coalesce(existing_data->'classes', '[]'::jsonb)) classes(class)
        on lower(coalesce(students.student->>'className', '')) = lower(public.school_class_label(classes.class))
      where students.student->>'id' = entry->>'studentId'
        and classes.class->>'id' = any(user_profile.class_ids)
    ) into student_in_scope;
    if not student_in_scope then
      raise exception 'You can only mark attendance for students in your assigned classes.';
    end if;
  end loop;

  for entry in select value from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb))
  loop
    if entry->>'createdBy' = auth.uid()::text then
      if not coalesce(entry->>'classId' = any(user_profile.class_ids), false) then
        raise exception 'You can only create CBT exams for your assigned classes.';
      end if;
      select exists (
        select 1
        from jsonb_array_elements(coalesce(existing_data->'classes', '[]'::jsonb)) classes(class_data)
        where class_data->>'id' = entry->>'classId'
          and lower(public.school_class_label(class_data)) = lower(coalesce(entry->>'className', ''))
      ) into class_in_scope;
      if not class_in_scope then
        raise exception 'The CBT exam class does not match your assigned class.';
      end if;
      if user_profile.teacher_type = 'subject'
        and not coalesce(entry->>'subject' = any(user_profile.teacher_subjects), false) then
        raise exception 'You can only create CBT exams for your assigned subjects.';
      end if;
      if jsonb_typeof(entry->'questions') is distinct from 'array' then
        raise exception 'A CBT exam must include its questions as an array.';
      end if;
      if jsonb_array_length(entry->'questions') = 0 then
        raise exception 'A CBT exam must include at least one question.';
      end if;
      for question_entry in select value from jsonb_array_elements(entry->'questions')
      loop
        if coalesce(question_entry->>'text', '') = ''
          or jsonb_typeof(question_entry->'options') is distinct from 'array' then
          raise exception 'Each CBT question needs text and four options.';
        end if;
        if jsonb_array_length(question_entry->'options') <> 4
          or coalesce(question_entry->>'correctAnswer', '') !~ '^[0-3]$' then
          raise exception 'Each CBT question needs text, four options, and a valid correct answer.';
        end if;
      end loop;
    end if;
  end loop;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into other_attendance
  from jsonb_array_elements(coalesce(existing_data->'attendance', '[]'::jsonb)) attendance(item)
  where item->>'teacherId' is distinct from auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into own_attendance
  from jsonb_array_elements(workspace_data->'attendance') attendance(item)
  where item->>'teacherId' = auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into other_exams
  from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) exams(item)
  where item->>'createdBy' is distinct from auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into own_exams
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(item)
  where item->>'createdBy' = auth.uid()::text;

  update public.school_workspaces
  set data = existing_data || jsonb_build_object(
      'attendance', other_attendance || own_attendance,
      'cbtExams', other_exams || own_exams
    ),
    updated_by = auth.uid(), updated_at = now()
  where school_id = user_profile.school_id;
end;
$$;

create or replace function public.get_my_cbt_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  user_profile public.profiles%rowtype;
  workspace_data jsonb;
  exams jsonb := '[]'::jsonb;
  attempts jsonb := '[]'::jsonb;
  linked_student_ids uuid[];
begin
  select * into user_profile from public.profiles where id = auth.uid();
  if not found then raise exception 'Your account is not assigned to a school.'; end if;
  select data into workspace_data from public.school_workspaces where school_id = user_profile.school_id;

  if user_profile.role = 'student' then
    select coalesce(array_agg(profile.id), array[]::uuid[]) into linked_student_ids
    from public.profiles profile
    where profile.school_id = user_profile.school_id
      and profile.role = 'student'
      and upper(profile.admission_number) = upper(user_profile.admission_number);

    select coalesce(jsonb_agg(exam || jsonb_build_object(
      'questions',
      (select coalesce(jsonb_agg(question - 'correctAnswer'), '[]'::jsonb)
       from jsonb_array_elements(coalesce(exam->'questions', '[]'::jsonb)) questions(question))
    )), '[]'::jsonb) into exams
    from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) items(exam)
    where lower(exam->>'className') = lower(user_profile.class_name)
      or exam->>'classId' = any(user_profile.class_ids);

    select coalesce(jsonb_agg(to_jsonb(attempt)), '[]'::jsonb) into attempts
    from public.cbt_attempts attempt
    where attempt.school_id = user_profile.school_id
      and attempt.student_id = any(linked_student_ids);
  elsif user_profile.role = 'parent' then
    select coalesce(array_agg(student_profile.id), array[]::uuid[]) into linked_student_ids
    from public.profiles student_profile
    where student_profile.school_id = user_profile.school_id
      and student_profile.role = 'student'
      and upper(student_profile.admission_number) = any(
        select upper(value) from unnest(user_profile.linked_student_admission_numbers) value
      );
    select coalesce(jsonb_agg(exam || jsonb_build_object(
      'questions',
      (select coalesce(jsonb_agg(question - 'correctAnswer'), '[]'::jsonb)
       from jsonb_array_elements(coalesce(exam->'questions', '[]'::jsonb)) questions(question))
    )), '[]'::jsonb) into exams
    from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) items(exam)
    where lower(exam->>'className') = any(
      select lower(student_profile.class_name)
      from public.profiles student_profile
      where student_profile.id = any(linked_student_ids)
    );
    select coalesce(jsonb_agg(to_jsonb(attempt)), '[]'::jsonb) into attempts
    from public.cbt_attempts attempt
    where attempt.school_id = user_profile.school_id
      and attempt.student_id = any(linked_student_ids);
  else
    select coalesce(jsonb_agg(exam), '[]'::jsonb) into exams
    from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) items(exam)
    where user_profile.role = 'admin'
      or (
        exam->>'classId' = any(user_profile.class_ids)
        and (coalesce(user_profile.teacher_type, 'class') <> 'subject'
          or exam->>'subject' = any(user_profile.teacher_subjects))
      );

    select coalesce(jsonb_agg(to_jsonb(attempt)), '[]'::jsonb) into attempts
    from public.cbt_attempts attempt
    where attempt.school_id = user_profile.school_id
      and (user_profile.role = 'admin' or exists (
        select 1
        from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) items(exam)
        where exam->>'id' = attempt.exam_id
          and exam->>'classId' = any(user_profile.class_ids)
          and (coalesce(user_profile.teacher_type, 'class') <> 'subject'
            or exam->>'subject' = any(user_profile.teacher_subjects))
      ));
  end if;
  return jsonb_build_object('exams', exams, 'attempts', attempts);
end;
$$;

create or replace function public.submit_cbt_attempt(exam_id text, answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  student_profile public.profiles%rowtype;
  workspace_data jsonb;
  exam_data jsonb;
  question jsonb;
  submitted_answer integer;
  question_index integer := 0;
  score_value integer := 0;
  question_total integer := 0;
  attempt_record public.cbt_attempts%rowtype;
begin
  select * into student_profile from public.profiles where id = auth.uid();
  if not found or student_profile.role <> 'student' then
    raise exception 'Only student accounts can submit CBT exams.';
  end if;
  if jsonb_typeof(answers) <> 'array' then raise exception 'Exam answers must be an array.'; end if;

  select data into workspace_data from public.school_workspaces where school_id = student_profile.school_id;
  select item into exam_data
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(item)
  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name);
  if exam_data is null then raise exception 'This exam is not available for your class.'; end if;

  for question in select value from jsonb_array_elements(coalesce(exam_data->'questions', '[]'::jsonb))
  loop
    submitted_answer := nullif(answers->>question_index, '')::integer;
    if submitted_answer is null or submitted_answer < 0 or submitted_answer > 3 then
      raise exception 'Answer every question using one of its four options.';
    end if;
    if submitted_answer = (question->>'correctAnswer')::integer then score_value := score_value + 1; end if;
    question_index := question_index + 1;
  end loop;
  question_total := question_index;
  if question_total = 0 then raise exception 'This exam has no questions.'; end if;

  insert into public.cbt_attempts (school_id, exam_id, student_id, student_name, answers, score, total_questions)
  values (student_profile.school_id, exam_id, student_profile.id, student_profile.full_name, answers, score_value, question_total)
  on conflict (school_id, exam_id, student_id) do nothing
  returning * into attempt_record;
  if not found then raise exception 'You have already submitted this exam.'; end if;
  return jsonb_build_object('score', attempt_record.score, 'totalQuestions', attempt_record.total_questions,
    'submittedAt', attempt_record.submitted_at);
end;
$$;

revoke all on function public.get_my_parent_students() from public, anon;
revoke all on function public.get_my_cbt_data() from public, anon;
revoke all on function public.submit_cbt_attempt(text, jsonb) from public, anon;
revoke all on function public.save_my_school_workspace(jsonb) from public, anon;
grant execute on function public.get_my_parent_students() to authenticated;
grant execute on function public.get_my_cbt_data() to authenticated;
grant execute on function public.submit_cbt_attempt(text, jsonb) to authenticated;
grant execute on function public.save_my_school_workspace(jsonb) to authenticated;

notify pgrst, 'reload schema';
