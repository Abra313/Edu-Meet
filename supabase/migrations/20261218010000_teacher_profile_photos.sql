alter table public.profiles
  add column if not exists avatar_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'teacher-avatars',
  'teacher-avatars',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view teacher profile pictures" on storage.objects;
create policy "Public can view teacher profile pictures"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'teacher-avatars');

drop policy if exists "Teachers upload their own profile pictures" on storage.objects;
create policy "Teachers upload their own profile pictures"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'teacher-avatars'
    and exists (
      select 1
      from public.profiles profile
      where profile.id = auth.uid()
        and profile.role = 'teacher'
        and profile.school_id::text = split_part(storage.objects.name, '/', 1)
        and auth.uid()::text = split_part(storage.objects.name, '/', 2)
    )
  );

drop function if exists public.update_my_teacher_profile(text, text);

create function public.update_my_teacher_profile(
  full_name text,
  phone_number text,
  avatar_url text
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'teacher'
  ) then
    raise exception 'Only teachers can update their profile here.';
  end if;
  if nullif(trim(full_name), '') is null then
    raise exception 'Your full name is required.';
  end if;

  update public.profiles
  set full_name = trim(update_my_teacher_profile.full_name),
      phone = trim(coalesce(phone_number, '')),
      avatar_url = nullif(trim(update_my_teacher_profile.avatar_url), '')
  where id = auth.uid();

  update public.school_workspaces workspace
  set data = jsonb_set(
    workspace.data,
    '{staff}',
    coalesce((
      select jsonb_agg(
        case
          when staff_entry->>'authUid' = auth.uid()::text then staff_entry || jsonb_build_object(
            'name', trim(update_my_teacher_profile.full_name),
            'phone', trim(coalesce(phone_number, '')),
            'avatarUrl', nullif(trim(update_my_teacher_profile.avatar_url), '')
          )
          else staff_entry
        end
      )
      from jsonb_array_elements(coalesce(workspace.data->'staff', '[]'::jsonb)) staff_entries(staff_entry)
    ), '[]'::jsonb),
    true
  )
  where workspace.school_id = (
    select school_id from public.profiles where id = auth.uid()
  );
end;
$$;

revoke all on function public.update_my_teacher_profile(text, text, text) from public, anon;
grant execute on function public.update_my_teacher_profile(text, text, text) to authenticated;

notify pgrst, 'reload schema';
