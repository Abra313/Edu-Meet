alter table public.cbt_attempts
  add column if not exists assessment_type text
    check (assessment_type is null or assessment_type in ('CA', 'Exam')),
  add column if not exists class_id text,
  add column if not exists class_name text,
  add column if not exists subject text,
  add column if not exists result_term text,
  add column if not exists result_session text;

do $migration$
declare
  function_definition text;
  category_validation text := $validation$
        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) and coalesce(entry->>'assessmentType', '') not in ('CA', 'Exam') then
          raise exception 'New CBT exams must be classified as CA or Exam.';
        end if;
        if entry ? 'assessmentType'
          and coalesce(entry->>'assessmentType', '') not in ('CA', 'Exam') then
          raise exception 'Choose CA or Exam as the CBT category.';
        end if;
$validation$;
  approval_validation_anchor text := $anchor$
        if entry->>'approvalStatus' is not null
          and entry->>'approvalStatus' not in ('pending', 'approved', 'rejected') then
$anchor$;
begin
  select pg_get_functiondef('public.save_my_school_workspace(jsonb)'::regprocedure)
    into function_definition;

  if position(category_validation in function_definition) = 0 then
    if position(approval_validation_anchor in function_definition) = 0 then
      raise exception 'Could not find the CBT approval validation in save_my_school_workspace.';
    end if;
    function_definition := replace(function_definition, approval_validation_anchor,
      category_validation || approval_validation_anchor);
    execute function_definition;
  end if;
end;
$migration$;

alter table public.student_results
  alter column ca_score drop not null,
  alter column exam_score drop not null;

alter table public.student_results
  drop constraint if exists student_results_status_check,
  drop constraint if exists student_results_score_completion_check;

alter table public.student_results
  add constraint student_results_status_check
    check (status in ('draft', 'pending_approval', 'published')),
  add constraint student_results_score_completion_check
    check (
      (status = 'draft' and (ca_score is not null or exam_score is not null))
      or (
        status = 'pending_approval'
        and (ca_score is not null or exam_score is not null)
      )
      or (
        status = 'published'
        and ca_score is not null
        and exam_score is not null
      )
    );

drop policy if exists "Class teachers can save result drafts and submit complete scores"
  on public.student_results;
create policy "Class teachers can save result drafts and submit complete scores"
  on public.student_results for insert to authenticated
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status in ('draft', 'pending_approval')
    and approved_by is null
    and published_at is null
    and (status = 'draft' or ca_score is not null or exam_score is not null)
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

drop policy if exists "Class teachers can update their result drafts and submissions"
  on public.student_results;
create policy "Class teachers can update their result drafts and submissions"
  on public.student_results for update to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and status in ('draft', 'pending_approval')
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  )
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status in ('draft', 'pending_approval')
    and approved_by is null
    and published_at is null
    and (status = 'draft' or ca_score is not null or exam_score is not null)
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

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
    and status = 'pending_approval'
    and ca_score is not null
    and exam_score is not null;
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
  attempt_session public.cbt_attempt_sessions%rowtype;
  assessment_category text;
  result_maximum numeric(7, 2);
  aggregate_score numeric(7, 2);
  result_term text;
  result_session text;
  result_teacher_id uuid;
  admission_value text;
begin
  select * into student_profile
  from public.profiles
  where id = auth.uid();
  if not found or student_profile.role <> 'student' then
    raise exception 'Only student accounts can submit CBT exams.';
  end if;
  if jsonb_typeof(answers) <> 'array' then
    raise exception 'Exam answers must be an array.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = student_profile.school_id;

  select item into exam_data
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(item)
  where item->>'id' = submit_cbt_attempt.exam_id
    and (
      lower(item->>'className') = lower(student_profile.class_name)
      or item->>'classId' = any(student_profile.class_ids)
    )
    and coalesce(item->>'approvalStatus', 'approved') = 'approved';
  if exam_data is null then
    raise exception 'This approved exam is not assigned to your class.';
  end if;

  select * into attempt_session
  from public.cbt_attempt_sessions
  where school_id = student_profile.school_id
    and cbt_attempt_sessions.exam_id = submit_cbt_attempt.exam_id
    and student_id = student_profile.id;
  if found then
    if now() > attempt_session.started_at
      + interval '1 minute' * attempt_session.duration_minutes
      + interval '2 minutes' then
      raise exception 'The time allowed for this exam has expired.';
    end if;
  else
    if exam_data ? 'startAt' or exam_data ? 'durationMinutes' then
      raise exception 'Start this timed exam before submitting your answers.';
    end if;
    if (exam_data ? 'startDate' and current_date < (exam_data->>'startDate')::date)
      or (exam_data ? 'endDate' and current_date > (exam_data->>'endDate')::date) then
      raise exception 'This exam is outside its availability dates.';
    end if;
  end if;

  for question in
    select value from jsonb_array_elements(coalesce(exam_data->'questions', '[]'::jsonb))
  loop
    submitted_answer := nullif(answers->>question_index, '')::integer;
    if not exists (
      select 1
      from jsonb_array_elements_text(coalesce(question->'options', '[]'::jsonb)) as option_item(value)
      where btrim(option_item.value) <> ''
    ) then
      if submitted_answer is not null then
        raise exception 'A question without answer choices cannot have a submitted answer.';
      end if;
    elsif submitted_answer is not null then
      if submitted_answer < 0
        or submitted_answer > 3
        or btrim(coalesce(question->'options'->>submitted_answer, '')) = '' then
        raise exception 'An answer refers to an unavailable option.';
      end if;
      if submitted_answer = nullif(question->>'correctAnswer', '')::integer then
        score_value := score_value + 1;
      end if;
    end if;
    question_index := question_index + 1;
  end loop;

  question_total := question_index;
  if question_total = 0 then
    raise exception 'This exam has no questions.';
  end if;

  assessment_category := exam_data->>'assessmentType';
  if assessment_category not in ('CA', 'Exam') then
    assessment_category := null;
  end if;
  if assessment_category = 'CA' then
    result_maximum := 40;
  elsif assessment_category = 'Exam' then
    result_maximum := 60;
  end if;
  result_term := coalesce(nullif(workspace_data #>> '{profile,term}', ''), 'First term');
  result_session := coalesce(nullif(workspace_data #>> '{profile,session}', ''), '2026/2027');

  insert into public.cbt_attempts (
    school_id, exam_id, student_id, student_name, answers, score, total_questions,
    assessment_type, class_id, class_name, subject, result_term, result_session
  )
  values (
    student_profile.school_id, $1, student_profile.id, student_profile.full_name,
    $2, score_value, question_total,
    assessment_category, exam_data->>'classId', exam_data->>'className',
    exam_data->>'subject', result_term, result_session
  )
  on conflict on constraint cbt_attempts_school_id_exam_id_student_id_key do nothing
  returning * into attempt_record;
  if not found then
    raise exception 'You have already submitted this exam.';
  end if;

  if assessment_category is not null then
    select round(
      avg(attempt.score::numeric / nullif(attempt.total_questions, 0) * result_maximum),
      2
    )
    into aggregate_score
    from public.cbt_attempts attempt
    where attempt.school_id = student_profile.school_id
      and attempt.student_id = student_profile.id
      and attempt.class_id = exam_data->>'classId'
      and attempt.subject = exam_data->>'subject'
      and attempt.assessment_type = assessment_category
      and attempt.result_term = result_term
      and attempt.result_session = result_session;

    select id into result_teacher_id
    from public.profiles teacher
    where teacher.school_id = student_profile.school_id
      and teacher.role = 'teacher'
      and teacher.teacher_type = 'class'
      and exam_data->>'classId' = any(teacher.class_ids)
      and exists (
        select 1
        from public.school_workspaces result_workspace
        cross join lateral jsonb_array_elements(coalesce(result_workspace.data->'classes', '[]'::jsonb)) classes(class_data)
        where result_workspace.school_id = student_profile.school_id
          and classes.class_data->>'id' = exam_data->>'classId'
          and lower(public.school_class_label(classes.class_data)) = lower(student_profile.class_name)
      )
    order by teacher.created_at, teacher.id
    limit 1;

    select coalesce(
      nullif(student_profile.admission_number, ''),
      (
        select nullif(student_data->>'admissionNumber', '')
        from jsonb_array_elements(coalesce(workspace_data->'students', '[]'::jsonb)) students(student_data)
        where coalesce(student_data->>'authUid', student_data->>'id') = student_profile.id::text
        limit 1
      ),
      student_profile.id::text
    )
    into admission_value;

    insert into public.student_results (
      school_id, student_id, student_name, admission_number, class_id, class_name,
      subject, term, session, ca_score, ca_max, exam_score, exam_max,
      teacher_remark, student_remark, behavior_rating, conduct_rating,
      status, created_by, updated_at
    )
    values (
      student_profile.school_id, student_profile.id, student_profile.full_name,
      admission_value, exam_data->>'classId', exam_data->>'className',
      exam_data->>'subject', result_term, result_session,
      case when assessment_category = 'CA' then aggregate_score else null end,
      40,
      case when assessment_category = 'Exam' then aggregate_score else null end,
      60,
      '', '', 3, 3, 'pending_approval',
      coalesce(result_teacher_id, student_profile.id),
      now()
    )
    on conflict (school_id, student_id, subject, term, session)
    do update set
      ca_score = case when assessment_category = 'CA'
        then excluded.ca_score else student_results.ca_score end,
      ca_max = case when assessment_category = 'CA'
        then excluded.ca_max else student_results.ca_max end,
      exam_score = case when assessment_category = 'Exam'
        then excluded.exam_score else student_results.exam_score end,
      exam_max = case when assessment_category = 'Exam'
        then excluded.exam_max else student_results.exam_max end,
      status = 'pending_approval',
      approved_by = null,
      published_at = null,
      class_position = null,
      created_by = coalesce(result_teacher_id, student_results.created_by),
      updated_at = now()
    where student_results.status in ('draft', 'pending_approval', 'published');
  end if;

  return jsonb_build_object(
    'score', attempt_record.score,
    'totalQuestions', attempt_record.total_questions,
    'submittedAt', attempt_record.submitted_at,
    'broadsheet', case when assessment_category is null then null else jsonb_build_object(
      'assessmentType', assessment_category,
      'score', aggregate_score,
      'maximum', result_maximum,
      'term', result_term,
      'session', result_session
    ) end
  );
end;
$$;

revoke all on function public.submit_cbt_attempt(text, jsonb) from public, anon;
grant execute on function public.submit_cbt_attempt(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
