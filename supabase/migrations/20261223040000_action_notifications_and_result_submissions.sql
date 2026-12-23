create or replace function public.notify_admin_on_result_submission()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  teacher_name text;
  already_notified boolean;
begin
  if new.status <> 'pending_approval' then
    return new;
  end if;

  select full_name into teacher_name
  from public.profiles
  where id = new.created_by;

  select exists (
    select 1
    from public.notifications
    where school_id = new.school_id
      and reference_type = 'student_result'
      and reference_id = new.id
      and notification_type = 'result_submission'
  ) into already_notified;

  if not already_notified then
    insert into public.notifications (
      school_id, user_id, title, message, notification_type,
      reference_type, reference_id, is_read
    )
    select
      new.school_id,
      admin.id,
      'Broadsheet result submitted',
      coalesce(teacher_name, 'A class teacher') || ' submitted ' || new.subject
        || ' results for ' || new.class_name || ' (' || new.term || ', ' || new.session || ').',
      'result_submission',
      'student_result',
      new.id,
      false
    from public.profiles admin
    where admin.school_id = new.school_id
      and admin.role = 'admin';
  end if;
  return new;
end;
$$;

drop trigger if exists notify_admin_on_result_submission on public.student_results;
create trigger notify_admin_on_result_submission
after insert or update of status
on public.student_results
for each row
execute function public.notify_admin_on_result_submission();

notify pgrst, 'reload schema';
