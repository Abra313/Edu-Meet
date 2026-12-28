do $migration$
begin
  if to_regprocedure('public.start_cbt_attempt(text)') is null then
    raise exception 'The CBT start function is missing from the database.';
  end if;
end;
$migration$;

notify pgrst, 'reload schema';
