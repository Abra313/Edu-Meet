do $migration$
declare
  function_definition text;
  previous_validation text := $previous$
        if coalesce(question_entry->>'text', '') = ''
          or jsonb_typeof(question_entry->'options') is distinct from 'array'
          or jsonb_array_length(question_entry->'options') <> 4
          or coalesce(question_entry->>'correctAnswer', '') !~ '^[0-3]$' then
          raise exception 'Each CBT question needs text, four options, and a valid correct answer.';
        end if;
$previous$;
  optional_validation text := $replacement$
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
$replacement$;
begin
  select pg_get_functiondef('public.save_my_school_workspace(jsonb)'::regprocedure)
  into function_definition;

  if position(previous_validation in function_definition) = 0 then
    raise exception 'Could not find the current CBT validation in save_my_school_workspace.';
  end if;

  execute replace(function_definition, previous_validation, optional_validation);
end;
$migration$;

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
    if not exists (
      select 1
      from jsonb_array_elements_text(coalesce(question->'options', '[]'::jsonb)) as option_item(value)
      where btrim(option_item.value) <> ''
    ) then
      if submitted_answer is not null then
        raise exception 'A question without answer choices cannot have a submitted answer.';
      end if;
    else
      if submitted_answer is null
        or submitted_answer < 0
        or submitted_answer > 3
        or btrim(coalesce(question->'options'->>submitted_answer, '')) = '' then
        raise exception 'Answer every question using one of its available options.';
      end if;
      if submitted_answer = nullif(question->>'correctAnswer', '')::integer then
        score_value := score_value + 1;
      end if;
    end if;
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

revoke all on function public.submit_cbt_attempt(text, jsonb) from public, anon;
grant execute on function public.submit_cbt_attempt(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
