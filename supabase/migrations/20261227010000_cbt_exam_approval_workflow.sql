do $migration$
declare
  function_definition text;
  previous_validation text := $previous$
        if coalesce(question_entry->>'text', '') = ''
          or jsonb_typeof(question_entry->'options') is distinct from 'array'
          or jsonb_array_length(question_entry->'options') <> 4
          or exists (
            select 1
            from jsonb_array_elements(question_entry->'options') as option_item(value)
            where jsonb_typeof(option_item.value) is distinct from 'string'
          ) then
          raise exception 'Each CBT question needs text and four option slots.';
        end if;
        if exists (
          select 1
          from jsonb_array_elements_text(question_entry->'options') as option_item(value)
          where btrim(option_item.value) <> ''
        ) then
          if coalesce(question_entry->>'correctAnswer', '') !~ '^[0-3]$' then
            raise exception 'Select the correct answer from the available CBT options.';
          end if;
          if btrim(question_entry->'options'->>(question_entry->>'correctAnswer')::integer) = '' then
            raise exception 'The correct answer must refer to a populated CBT option.';
          end if;
        elsif nullif(question_entry->>'correctAnswer', '') is not null then
          raise exception 'A CBT question without options cannot have a correct answer.';
        end if;
$previous$;
  approval_validation text := $replacement$
        if coalesce(question_entry->>'text', '') = ''
          or jsonb_typeof(question_entry->'options') is distinct from 'array'
          or jsonb_array_length(question_entry->'options') <> 4
          or exists (
            select 1
            from jsonb_array_elements(question_entry->'options') as option_item(value)
            where jsonb_typeof(option_item.value) is distinct from 'string'
          ) then
          raise exception 'Each CBT question needs text and four option slots.';
        end if;
        if exists (
          select 1
          from jsonb_array_elements_text(question_entry->'options') as option_item(value)
          where btrim(option_item.value) <> ''
        ) then
          if coalesce(question_entry->>'correctAnswer', '') !~ '^[0-3]$' then
            raise exception 'Select the correct answer from the available CBT options.';
          end if;
          if btrim(question_entry->'options'->>((question_entry->>'correctAnswer')::integer)) = '' then
            raise exception 'The correct answer must refer to a populated CBT option.';
          end if;
        elsif nullif(question_entry->>'correctAnswer', '') is not null then
          raise exception 'A CBT question without options cannot have a correct answer.';
        end if;

        if entry->>'approvalStatus' is not null
          and entry->>'approvalStatus' not in ('pending', 'approved', 'rejected') then
          raise exception 'The CBT exam approval status is invalid.';
        end if;
        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) and entry->>'approvalStatus' is distinct from 'pending' then
          raise exception 'New CBT exams must be submitted for administrator approval.';
        end if;
        if exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
            and coalesce(saved.item->>'approvalStatus', 'approved') = 'approved'
        ) and coalesce(entry->>'approvalStatus', 'approved') <> 'approved' then
          raise exception 'An approved CBT exam cannot be returned to pending status.';
        end if;
        if entry->>'approvalStatus' = 'approved'
          and not exists (
            select 1
            from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
            where saved.item->>'id' = entry->>'id'
              and coalesce(saved.item->>'approvalStatus', 'approved') = 'approved'
          ) then
          raise exception 'Only an administrator can approve a CBT exam.';
        end if;
        if entry->>'approvalStatus' = 'rejected'
          and not exists (
            select 1
            from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
            where saved.item->>'id' = entry->>'id'
              and saved.item->>'approvalStatus' = 'rejected'
          ) then
          raise exception 'Only an administrator can reject a CBT exam.';
        end if;
$replacement$;
begin
  select pg_get_functiondef('public.save_my_school_workspace(jsonb)'::regprocedure)
  into function_definition;

  if position(previous_validation in function_definition) = 0 then
    raise exception 'Could not find the current CBT validation in save_my_school_workspace.';
  end if;

  execute replace(function_definition, previous_validation, approval_validation);
end;
$migration$;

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
    where (
      lower(exam->>'className') = lower(user_profile.class_name)
      or exam->>'classId' = any(user_profile.class_ids)
    )
      and coalesce(exam->>'approvalStatus', 'approved') = 'approved';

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
    )
      and coalesce(exam->>'approvalStatus', 'approved') = 'approved';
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

create or replace function public.review_cbt_exam(target_exam_id text, decision text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  reviewer public.profiles%rowtype;
  workspace_data jsonb;
  exam_data jsonb;
  updated_exams jsonb;
  reviewed_at timestamptz := now();
begin
  select * into reviewer from public.profiles where id = auth.uid();
  if not found or reviewer.role <> 'admin' then
    raise exception 'Only a school administrator can review CBT exams.';
  end if;
  if decision is null or decision not in ('approved', 'rejected') then
    raise exception 'Choose approve or reject for this CBT exam.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = reviewer.school_id
  for update;
  if workspace_data is null then raise exception 'The school workspace could not be found.'; end if;

  select exam into exam_data
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(exam)
  where exam->>'id' = target_exam_id;
  if exam_data is null then raise exception 'This CBT exam request no longer exists.'; end if;
  if exam_data->>'approvalStatus' is distinct from 'pending' then
    raise exception 'This CBT exam request has already been reviewed.';
  end if;

  select coalesce(jsonb_agg(
    case when exam->>'id' = target_exam_id then
      exam || jsonb_build_object(
        'approvalStatus', decision,
        'reviewedAt', reviewed_at,
        'reviewedBy', auth.uid()::text
      )
    else exam end
  ), '[]'::jsonb)
  into updated_exams
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(exam);

  update public.school_workspaces
  set data = jsonb_set(workspace_data, '{cbtExams}', updated_exams, true),
      updated_by = auth.uid(),
      updated_at = reviewed_at
  where school_id = reviewer.school_id;

  return jsonb_build_object(
    'id', target_exam_id,
    'approvalStatus', decision,
    'reviewedAt', reviewed_at
  );
end;
$$;

revoke all on function public.review_cbt_exam(text, text) from public, anon;
grant execute on function public.review_cbt_exam(text, text) to authenticated;

do $migration$
declare
  function_definition text;
  previous_exam_lookup text := $previous$  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name);$previous$;
  approved_exam_lookup text := $replacement$  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name)
    and coalesce(item->>'approvalStatus', 'approved') = 'approved';$replacement$;
begin
  select pg_get_functiondef('public.submit_cbt_attempt(text, jsonb)'::regprocedure)
  into function_definition;

  if position(previous_exam_lookup in function_definition) = 0 then
    raise exception 'Could not find the exam lookup in submit_cbt_attempt.';
  end if;

  execute replace(function_definition, previous_exam_lookup, approved_exam_lookup);
end;
$migration$;

revoke all on function public.get_my_cbt_data() from public, anon;
grant execute on function public.get_my_cbt_data() to authenticated;
revoke all on function public.submit_cbt_attempt(text, jsonb) from public, anon;
grant execute on function public.submit_cbt_attempt(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
