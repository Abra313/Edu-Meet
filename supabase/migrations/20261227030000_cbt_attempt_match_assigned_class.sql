do $migration$
declare
  function_definition text;
  previous_exam_lookup text := $previous$  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name)
    and coalesce(item->>'approvalStatus', 'approved') = 'approved'
    and (not (item ? 'startDate') or current_date >= (item->>'startDate')::date)
    and (not (item ? 'endDate') or current_date <= (item->>'endDate')::date);$previous$;
  class_id_exam_lookup text := $replacement$  where item->>'id' = exam_id
    and (
      lower(item->>'className') = lower(student_profile.class_name)
      or item->>'classId' = any(student_profile.class_ids)
    )
    and coalesce(item->>'approvalStatus', 'approved') = 'approved'
    and (not (item ? 'startDate') or current_date >= (item->>'startDate')::date)
    and (not (item ? 'endDate') or current_date <= (item->>'endDate')::date);$replacement$;
  previous_availability_error text := $previous$  if exam_data is null then raise exception 'This exam is not available for your class or is outside its availability dates.'; end if;$previous$;
  class_availability_error text := $replacement$  if exam_data is null then raise exception 'This approved exam is not assigned to your class or is outside its availability dates.'; end if;$replacement$;
begin
  select pg_get_functiondef('public.submit_cbt_attempt(text, jsonb)'::regprocedure)
  into function_definition;

  if position(previous_exam_lookup in function_definition) = 0
    or position(previous_availability_error in function_definition) = 0 then
    raise exception 'Could not find the CBT class and date checks in submit_cbt_attempt.';
  end if;

  function_definition := replace(function_definition, previous_exam_lookup, class_id_exam_lookup);
  function_definition := replace(function_definition, previous_availability_error, class_availability_error);
  execute function_definition;
end;
$migration$;

notify pgrst, 'reload schema';
