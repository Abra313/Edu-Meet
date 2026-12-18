alter table public.profiles
  add column if not exists state varchar(100);

notify pgrst, 'reload schema';
