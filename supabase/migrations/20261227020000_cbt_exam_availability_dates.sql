do $migration$
declare
  function_definition text;
  previous_exam_validation text := $previous$
        if not exists (
          select 1
          from jsonb_array_elements(coalesce(existing_data->'cbtExams', '[]'::jsonb)) saved(item)
          where saved.item->>'id' = entry->>'id'
        ) and entry->>'approvalStatus' is distinct from 'pending' then
          raise exception 'New CBT exams must be submitted for administrator approval.';
        end if;
$previous$;
  dated_exam_validation text := $replacement$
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
$replacement$;
begin
  select pg_get_functiondef('public.save_my_school_workspace(jsonb)'::regprocedure)
  into function_definition;

  if position(previous_exam_validation in function_definition) = 0 then
    raise exception 'Could not find the CBT submission validation in save_my_school_workspace.';
  end if;

  execute replace(function_definition, previous_exam_validation, dated_exam_validation);
end;
$migration$;

do $migration$
declare
  function_definition text;
  previous_exam_lookup text := $previous$  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name)
    and coalesce(item->>'approvalStatus', 'approved') = 'approved';$previous$;
  available_exam_lookup text := $replacement$  where item->>'id' = exam_id
    and lower(item->>'className') = lower(student_profile.class_name)
    and coalesce(item->>'approvalStatus', 'approved') = 'approved'
    and (not (item ? 'startDate') or current_date >= (item->>'startDate')::date)
    and (not (item ? 'endDate') or current_date <= (item->>'endDate')::date);$replacement$;
  previous_unavailable_error text := $previous$  if exam_data is null then raise exception 'This exam is not available for your class.'; end if;$previous$;
  date_unavailable_error text := $replacement$  if exam_data is null then raise exception 'This exam is not available for your class or is outside its availability dates.'; end if;$replacement$;
begin
  select pg_get_functiondef('public.submit_cbt_attempt(text, jsonb)'::regprocedure)
  into function_definition;

  if position(previous_exam_lookup in function_definition) = 0
    or position(previous_unavailable_error in function_definition) = 0 then
    raise exception 'Could not find CBT exam availability checks in submit_cbt_attempt.';
  end if;

  function_definition := replace(function_definition, previous_exam_lookup, available_exam_lookup);
  function_definition := replace(function_definition, previous_unavailable_error, date_unavailable_error);
  execute function_definition;
end;
$migration$;

notify pgrst, 'reload schema';
