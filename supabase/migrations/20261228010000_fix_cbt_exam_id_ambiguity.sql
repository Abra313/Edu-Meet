do $migration$
declare
  function_definition text;
  ambiguous_conflict_target text := 'on conflict (school_id, exam_id, student_id) do nothing';
begin
  select pg_get_functiondef('public.start_cbt_attempt(text)'::regprocedure)
  into function_definition;
  if position(ambiguous_conflict_target in function_definition) = 0
    or position('start_cbt_attempt.exam_id' in function_definition) = 0
    or position('where item->>''id'' = exam_id' in function_definition) = 0 then
    raise exception 'Could not find the CBT start-session conflict target.';
  end if;
  function_definition := replace(function_definition, ambiguous_conflict_target,
    'on conflict on constraint cbt_attempt_sessions_pkey do nothing');
  function_definition := replace(function_definition, 'start_cbt_attempt.exam_id', '$1');
  function_definition := replace(function_definition, 'where item->>''id'' = exam_id',
    'where item->>''id'' = $1');
  execute function_definition;

  select pg_get_functiondef('public.submit_cbt_attempt(text, jsonb)'::regprocedure)
  into function_definition;
  if position(ambiguous_conflict_target in function_definition) = 0
    or position('submit_cbt_attempt.exam_id' in function_definition) = 0
    or position('student_profile.full_name, answers, score_value' in function_definition) = 0 then
    raise exception 'Could not find the CBT submission conflict target.';
  end if;
  function_definition := replace(function_definition, ambiguous_conflict_target,
    'on conflict on constraint cbt_attempts_school_id_exam_id_student_id_key do nothing');
  function_definition := replace(function_definition, 'submit_cbt_attempt.exam_id', '$1');
  function_definition := replace(function_definition, 'student_profile.full_name, answers, score_value',
    'student_profile.full_name, $2, score_value');
  execute function_definition;
end;
$migration$;

notify pgrst, 'reload schema';
