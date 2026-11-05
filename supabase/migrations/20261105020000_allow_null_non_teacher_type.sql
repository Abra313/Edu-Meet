alter table public.profiles
  alter column teacher_type drop not null;

notify pgrst, 'reload schema';
