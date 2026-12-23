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
  other_assessments jsonb;
  own_assessments jsonb;
  other_timetable jsonb;
  own_timetable jsonb;
  entry jsonb;
  question_entry jsonb;
  student_in_scope boolean;
  class_in_scope boolean;
  attendance_record_unchanged boolean;
begin
  select * into user_profile from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Your account is not assigned to a school.';
  end if;

  select data into existing_data
  from public.school_workspaces
  where school_id = user_profile.school_id;

  if user_profile.role = 'admin' then
    if coalesce(workspace_data->'scheduledAssessments', '[]'::jsonb) is distinct from coalesce(existing_data->'scheduledAssessments', '[]'::jsonb)
      or coalesce(workspace_data->'cbtExams', '[]'::jsonb) is distinct from coalesce(existing_data->'cbtExams', '[]'::jsonb) then
      raise exception 'Only teachers can create or edit tests and CBT exams.';
    end if;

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
  if existing_data is null then
    raise exception 'School workspace has not been initialized by an administrator.';
  end if;
  if jsonb_typeof(workspace_data->'attendance') is distinct from 'array' then
    raise exception 'Attendance data is invalid.';
  end if;

  if coalesce(user_profile.teacher_type, 'class') = 'class' then
    for entry in
      select value
      from jsonb_array_elements(coalesce(workspace_data->'classTimetable', '[]'::jsonb))
      where value->>'createdBy' = auth.uid()::text
    loop
      if not coalesce(entry->>'classId' = any(user_profile.class_ids), false) then
        raise exception 'A class teacher can only add timetable periods for assigned classes.';
      end if;
      if coalesce(entry->>'day', '') = ''
        or coalesce(entry->>'startTime', '') = ''
        or coalesce(entry->>'endTime', '') = ''
        or coalesce(entry->>'periodType', '') = '' then
        raise exception 'Every timetable period needs a day, period type, start time, and end time.';
      end if;
      if entry->>'periodType' in ('Lesson', 'Extra-curricular subject', 'School activity', 'Other')
        and coalesce(trim(entry->>'subject'), '') = '' then
        raise exception 'Lessons, extra-curricular subjects, school activities, and custom periods need a name.';
      end if;
      if entry->>'endTime' <= entry->>'startTime' then
        raise exception 'Each timetable period end time must be after its start time.';
      end if;
    end loop;
  else
    if user_profile.teacher_type = 'subject'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(workspace_data->'classTimetable', '[]'::jsonb)) timetable(item)
        where timetable.item->>'createdBy' = auth.uid()::text
      ) then
      raise exception 'Only class teachers can add or update timetable periods.';
    end if;
  end if;

  for entry in
    select value
    from jsonb_array_elements(workspace_data->'attendance') attendance_entry(value)
    where value->>'teacherId' = auth.uid()::text
  loop
    select exists (
      select 1
      from jsonb_array_elements(coalesce(existing_data->'attendance', '[]'::jsonb)) saved(item)
      where saved.item = entry
        and saved.item->>'teacherId' = auth.uid()::text
    ) into attendance_record_unchanged;

    if not attendance_record_unchanged then
      if coalesce(user_profile.teacher_type, 'class') = 'class' then
        if entry->>'kind' = 'classroom' then
          raise exception 'Class teachers can only submit school attendance.';
        end if;
      elsif user_profile.teacher_type = 'subject' then
        if entry->>'kind' is distinct from 'classroom' then
          raise exception 'Subject teachers can only submit classroom attendance.';
        end if;
        if not coalesce(entry->>'classId' = any(user_profile.class_ids), false) then
          raise exception 'You can only take classroom attendance for your assigned classes.';
        end if;
        if not coalesce(entry->>'subject' = any(user_profile.teacher_subjects), false) then
          raise exception 'You can only take classroom attendance for your assigned subjects.';
        end if;
      else
        raise exception 'This teacher account is not assigned a valid attendance role.';
      end if;

      select exists (
        select 1
        from jsonb_array_elements(coalesce(existing_data->'students', '[]'::jsonb)) students(student)
        join jsonb_array_elements(coalesce(existing_data->'classes', '[]'::jsonb)) classes(class)
          on lower(coalesce(students.student->>'className', '')) = lower(public.school_class_label(classes.class))
        where students.student->>'id' = entry->>'studentId'
          and classes.class->>'id' = any(user_profile.class_ids)
          and (
            coalesce(user_profile.teacher_type, 'class') = 'class'
            or classes.class->>'id' = entry->>'classId'
          )
      ) into student_in_scope;
      if not student_in_scope then
        raise exception 'You can only mark attendance for students in your assigned classes.';
      end if;
    end if;
  end loop;

  for entry in
    select value
    from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb))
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
      if jsonb_typeof(entry->'questions') is distinct from 'array'
        or jsonb_array_length(entry->'questions') = 0 then
        raise exception 'A CBT exam must include at least one question.';
      end if;
      for question_entry in select value from jsonb_array_elements(entry->'questions')
      loop
        if coalesce(question_entry->>'text', '') = ''
          or jsonb_typeof(question_entry->'options') is distinct from 'array'
          or jsonb_array_length(question_entry->'options') <> 4
          or coalesce(question_entry->>'correctAnswer', '') !~ '^[0-3]$' then
          raise exception 'Each CBT question needs text, four options, and a valid correct answer.';
        end if;
      end loop;
    end if;
  end loop;

  for entry in
    select value
    from jsonb_array_elements(coalesce(workspace_data->'scheduledAssessments', '[]'::jsonb))
  loop
    if entry->>'createdBy' = auth.uid()::text then
      if not coalesce(entry->>'classId' = any(user_profile.class_ids), false) then
        raise exception 'You can only schedule assessments for your assigned classes.';
      end if;
      select exists (
        select 1
        from jsonb_array_elements(coalesce(existing_data->'classes', '[]'::jsonb)) classes(class_data)
        where class_data->>'id' = entry->>'classId'
      ) into class_in_scope;
      if not class_in_scope then
        raise exception 'The assessment class is not available in your school.';
      end if;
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

  select coalesce(jsonb_agg(item), '[]'::jsonb) into other_assessments
  from jsonb_array_elements(coalesce(existing_data->'scheduledAssessments', '[]'::jsonb)) assessments(item)
  where item->>'createdBy' is distinct from auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into own_assessments
  from jsonb_array_elements(coalesce(workspace_data->'scheduledAssessments', '[]'::jsonb)) assessments(item)
  where item->>'createdBy' = auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into other_timetable
  from jsonb_array_elements(coalesce(existing_data->'classTimetable', '[]'::jsonb)) timetable(item)
  where item->>'createdBy' is distinct from auth.uid()::text;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into own_timetable
  from jsonb_array_elements(coalesce(workspace_data->'classTimetable', '[]'::jsonb)) timetable(item)
  where item->>'createdBy' = auth.uid()::text;

  update public.school_workspaces
  set data = existing_data || jsonb_build_object(
      'attendance', other_attendance || own_attendance,
      'cbtExams', other_exams || own_exams,
      'scheduledAssessments', other_assessments || own_assessments,
      'classTimetable', other_timetable || own_timetable
    ),
    updated_by = auth.uid(), updated_at = now()
  where school_id = user_profile.school_id;
end;
$$;

revoke all on function public.save_my_school_workspace(jsonb) from public, anon;
grant execute on function public.save_my_school_workspace(jsonb) to authenticated;

notify pgrst, 'reload schema';
