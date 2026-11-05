alter table public.profiles
  add column if not exists teacher_type text not null default 'class',
  add column if not exists teacher_subject text not null default '',
  add column if not exists teacher_subjects text[] not null default array[]::text[];

notify pgrst, 'reload schema';
