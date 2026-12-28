do $migration$
declare
  function_definition text;
  previous_exam_validation text := $previous$
        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) then
          if entry->>'approvalStatus' is distinct from 'pending' then
            raise exception 'New CBT exams must be submitted for administrator approval.';
          end if;
          if coalesce(entry->>'startDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            or coalesce(entry->>'endDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
            raise exception 'New CBT exams need a start date and an end date.';
          end if;
          if (entry->>'endDate')::date < (entry->>'startDate')::date then
            raise exception 'The CBT exam end date must be on or after its start date.';
          end if;
        elsif entry ? 'startDate' or entry ? 'endDate' then
          if coalesce(entry->>'startDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            or coalesce(entry->>'endDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
            raise exception 'CBT exam availability needs both valid dates.';
          end if;
          if (entry->>'endDate')::date < (entry->>'startDate')::date then
            raise exception 'The CBT exam end date must be on or after its start date.';
          end if;
        end if;
$previous$;
  timed_exam_validation text := $replacement$
        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) then
          if entry->>'approvalStatus' is distinct from 'pending' then
            raise exception 'New CBT exams must be submitted for administrator approval.';
          end if;
          if coalesce(entry->>'startDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            or coalesce(entry->>'endDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
            raise exception 'New CBT exams need a start date and an end date.';
          end if;
          if (entry->>'endDate')::date < (entry->>'startDate')::date then
            raise exception 'The CBT exam end date must be on or after its start date.';
          end if;
        elsif entry ? 'startDate' or entry ? 'endDate' then
          if coalesce(entry->>'startDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
            or coalesce(entry->>'endDate', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
            raise exception 'CBT exam availability needs both valid dates.';
          end if;
          if (entry->>'endDate')::date < (entry->>'startDate')::date then
            raise exception 'The CBT exam end date must be on or after its start date.';
          end if;
        end if;

        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) or entry ? 'startTime' or entry ? 'durationMinutes' or entry ? 'startAt' or entry ? 'endAt' then
          if coalesce(entry->>'startTime', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
            raise exception 'CBT exams need a valid scheduled start time.';
          end if;
          if coalesce(entry->>'durationMinutes', '') !~ '^[0-9]+$'
            or (entry->>'durationMinutes')::numeric < 1
            or (entry->>'durationMinutes')::numeric > 2147483647 then
            raise exception 'CBT exam duration must be a positive whole number of minutes.';
          end if;
          if coalesce(entry->>'startAt', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then
            raise exception 'CBT exams need a valid scheduled start timestamp.';
          end if;
          if coalesce(entry->>'endAt', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then
            raise exception 'CBT exams need a valid availability end timestamp.';
          end if;
          perform (entry->>'startAt')::timestamptz;
          perform (entry->>'endAt')::timestamptz;
          if (entry->>'endAt')::timestamptz < (entry->>'startAt')::timestamptz then
            raise exception 'The CBT exam end time must be after its scheduled start time.';
          end if;
        end if;
$replacement$;
begin
  select pg_get_functiondef('public.save_my_school_workspace(jsonb)'::regprocedure)
  into function_definition;

  if position(previous_exam_validation in function_definition) = 0 then
    raise exception 'Could not find the CBT date validation in save_my_school_workspace.';
  end if;

  execute replace(function_definition, previous_exam_validation, timed_exam_validation);
end;
$migration$;

create table if not exists public.cbt_attempt_sessions (
  school_id uuid not null references public.schools(id) on delete cascade,
  exam_id text not null,
  student_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  duration_minutes integer not null check (duration_minutes > 0),
  primary key (school_id, exam_id, student_id)
);

alter table public.cbt_attempt_sessions enable row level security;
revoke all on public.cbt_attempt_sessions from public, anon, authenticated;

create or replace function public.start_cbt_attempt(exam_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  student_profile public.profiles%rowtype;
  workspace_data jsonb;
  exam_data jsonb;
  attempt_session public.cbt_attempt_sessions%rowtype;
  duration_value integer;
begin
  select * into student_profile from public.profiles where id = auth.uid();
  if not found or student_profile.role <> 'student' then
    raise exception 'Only student accounts can start CBT exams.';
  end if;

  select data into workspace_data
  from public.school_workspaces
  where school_id = student_profile.school_id;

  select item into exam_data
  from jsonb_array_elements(coalesce(workspace_data->'cbtExams', '[]'::jsonb)) exams(item)
  where item->>'id' = exam_id
    and (
      lower(item->>'className') = lower(student_profile.class_name)
      or item->>'classId' = any(student_profile.class_ids)
    )
    and coalesce(item->>'approvalStatus', 'approved') = 'approved';
  if exam_data is null then
    raise exception 'This approved exam is not assigned to your class.';
  end if;
  if exists (
    select 1 from public.cbt_attempts
    where school_id = student_profile.school_id
      and cbt_attempts.exam_id = start_cbt_attempt.exam_id
      and student_id = student_profile.id
  ) then
    raise exception 'You have already submitted this exam.';
  end if;

  select * into attempt_session
  from public.cbt_attempt_sessions
  where school_id = student_profile.school_id
    and cbt_attempt_sessions.exam_id = start_cbt_attempt.exam_id
    and student_id = student_profile.id;
  if found then
    if now() > attempt_session.started_at + interval '1 minute' * attempt_session.duration_minutes + interval '2 minutes' then
      raise exception 'The time allowed for this exam has expired.';
    end if;
    return jsonb_build_object(
      'startedAt', attempt_session.started_at,
      'expiresAt', attempt_session.started_at + interval '1 minute' * attempt_session.duration_minutes
    );
  end if;

  if exam_data ? 'endAt' then
    if now() > (exam_data->>'endAt')::timestamptz then
      raise exception 'This exam is outside its availability dates.';
    end if;
  elsif (exam_data ? 'startDate' and current_date < (exam_data->>'startDate')::date)
    or (exam_data ? 'endDate' and current_date > (exam_data->>'endDate')::date) then
    raise exception 'This exam is outside its availability dates.';
  end if;
  if exam_data ? 'startAt' and now() < (exam_data->>'startAt')::timestamptz then
    raise exception 'This exam has not reached its scheduled start time.';
  end if;

  duration_value := coalesce(nullif(exam_data->>'durationMinutes', '')::integer, 60);
  if duration_value < 1 then
    raise exception 'This exam has an invalid duration. Contact your teacher.';
  end if;

  insert into public.cbt_attempt_sessions (school_id, exam_id, student_id, duration_minutes)
  values (student_profile.school_id, start_cbt_attempt.exam_id, student_profile.id, duration_value)
  on conflict (school_id, exam_id, student_id) do nothing;

  select * into attempt_session
  from public.cbt_attempt_sessions
  where school_id = student_profile.school_id
    and cbt_attempt_sessions.exam_id = start_cbt_attempt.exam_id
    and student_id = student_profile.id;

  return jsonb_build_object(
    'startedAt', attempt_session.started_at,
    'expiresAt', attempt_session.started_at + interval '1 minute' * attempt_session.duration_minutes
  );
end;
$$;

revoke all on function public.start_cbt_attempt(text) from public, anon;
grant execute on function public.start_cbt_attempt(text) to authenticated;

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
begin
  select * into student_profile from public.profiles where id = auth.uid();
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
    if now() > attempt_session.started_at + interval '1 minute' * attempt_session.duration_minutes + interval '2 minutes' then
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

  for question in select value from jsonb_array_elements(coalesce(exam_data->'questions', '[]'::jsonb))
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

  insert into public.cbt_attempts (school_id, exam_id, student_id, student_name, answers, score, total_questions)
  values (student_profile.school_id, submit_cbt_attempt.exam_id, student_profile.id, student_profile.full_name, answers, score_value, question_total)
  on conflict (school_id, exam_id, student_id) do nothing
  returning * into attempt_record;
  if not found then
    raise exception 'You have already submitted this exam.';
  end if;

  return jsonb_build_object(
    'score', attempt_record.score,
    'totalQuestions', attempt_record.total_questions,
    'submittedAt', attempt_record.submitted_at
  );
end;
$$;

revoke all on function public.submit_cbt_attempt(text, jsonb) from public, anon;
grant execute on function public.submit_cbt_attempt(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
