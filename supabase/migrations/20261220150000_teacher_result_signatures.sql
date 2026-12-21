alter table public.profiles
  add column if not exists teacher_signature_url text;

drop function if exists public.update_my_teacher_profile(text, text, text);

create function public.update_my_teacher_profile(
  full_name text,
  phone_number text,
  avatar_url text,
  teacher_signature_url text
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  teacher_school_id uuid;
begin
  select school_id into teacher_school_id
  from public.profiles
  where id = auth.uid() and role = 'teacher';

  if teacher_school_id is null then
    raise exception 'Only teachers can update their profile here.';
  end if;
  if nullif(trim(full_name), '') is null then
    raise exception 'Your full name is required.';
  end if;

  update public.profiles
  set full_name = trim(update_my_teacher_profile.full_name),
      phone = trim(coalesce(phone_number, '')),
      avatar_url = nullif(trim(update_my_teacher_profile.avatar_url), ''),
      teacher_signature_url = nullif(trim(update_my_teacher_profile.teacher_signature_url), '')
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
            'avatarUrl', nullif(trim(update_my_teacher_profile.avatar_url), ''),
            'teacherSignatureUrl', nullif(trim(update_my_teacher_profile.teacher_signature_url), '')
          )
          else staff_entry
        end
      )
      from jsonb_array_elements(coalesce(workspace.data->'staff', '[]'::jsonb)) staff_entries(staff_entry)
    ), '[]'::jsonb),
    true
  )
  where workspace.school_id = teacher_school_id;
end;
$$;

revoke all on function public.update_my_teacher_profile(text, text, text, text) from public, anon;
grant execute on function public.update_my_teacher_profile(text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
