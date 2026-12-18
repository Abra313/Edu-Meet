create table if not exists public.school_gallery (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  storage_path text not null unique,
  category text not null check (category in ('Campus', 'Classrooms', 'Activities', 'Events', 'Other')),
  caption text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists school_gallery_school_created_idx
  on public.school_gallery (school_id, created_at desc);

alter table public.school_gallery enable row level security;
revoke all on public.school_gallery from public;
grant select on public.school_gallery to anon, authenticated;
grant insert, delete on public.school_gallery to authenticated;

drop policy if exists "Public can view active school gallery" on public.school_gallery;
create policy "Public can view active school gallery" on public.school_gallery
  for select to anon, authenticated
  using (exists (
    select 1 from public.schools school
    where school.id = school_gallery.school_id and school.status = 'active'
  ));

drop policy if exists "School admins manage their gallery" on public.school_gallery;
create policy "School admins manage their gallery" on public.school_gallery
  for insert to authenticated
  with check (exists (
    select 1 from public.profiles profile
    where profile.id = auth.uid()
      and profile.school_id = school_gallery.school_id
      and profile.role = 'admin'
  ));

drop policy if exists "School admins delete their gallery photos" on public.school_gallery;
create policy "School admins delete their gallery photos" on public.school_gallery
  for delete to authenticated
  using (exists (
    select 1 from public.profiles profile
    where profile.id = auth.uid()
      and profile.school_id = school_gallery.school_id
      and profile.role = 'admin'
  ));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'school-gallery',
  'school-gallery',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view active school gallery images" on storage.objects;
create policy "Public can view active school gallery images" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'school-gallery'
    and exists (
      select 1 from public.schools school
      where school.id::text = split_part(storage.objects.name, '/', 1)
        and school.status = 'active'
    )
  );

drop policy if exists "School admins upload their gallery images" on storage.objects;
create policy "School admins upload their gallery images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'school-gallery'
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.school_id::text = split_part(storage.objects.name, '/', 1)
        and profile.role = 'admin'
    )
  );

drop policy if exists "School admins delete their gallery images" on storage.objects;
create policy "School admins delete their gallery images" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'school-gallery'
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.school_id::text = split_part(storage.objects.name, '/', 1)
        and profile.role = 'admin'
    )
  );

create or replace function public.preserve_student_attendance_for_admin()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  actor_role text;
  saved_student_records jsonb;
  submitted_staff_records jsonb;
begin
  select role into actor_role from public.profiles where id = auth.uid();
  if actor_role is distinct from 'admin' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(item), '[]'::jsonb)
      into saved_student_records
    from jsonb_array_elements(coalesce(old.data->'attendance', '[]'::jsonb)) records(item)
    where item->>'kind' is distinct from 'staff';
  else
    saved_student_records := '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb)
    into submitted_staff_records
  from jsonb_array_elements(coalesce(new.data->'attendance', '[]'::jsonb)) records(item)
  where item->>'kind' = 'staff';

  new.data := jsonb_set(
    coalesce(new.data, '{}'::jsonb),
    '{attendance}',
    saved_student_records || submitted_staff_records,
    true
  );
  return new;
end;
$$;

drop trigger if exists preserve_student_attendance_for_admin on public.school_workspaces;
create trigger preserve_student_attendance_for_admin
  before insert or update on public.school_workspaces
  for each row execute function public.preserve_student_attendance_for_admin();

revoke all on function public.preserve_student_attendance_for_admin() from public, anon, authenticated;
