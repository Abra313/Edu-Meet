create table if not exists public.school_access_payments (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  school_id uuid not null references public.schools(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('id_card', 'results')),
  scope_key text not null,
  amount_kobo integer not null check (amount_kobo > 0),
  school_amount_kobo integer not null check (school_amount_kobo >= 0),
  platform_amount_kobo integer not null check (platform_amount_kobo = 50000),
  currency text not null default 'NGN' check (currency = 'NGN'),
  subaccount_code text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint school_access_payment_amounts_match check (amount_kobo = school_amount_kobo + platform_amount_kobo)
);

create unique index if not exists school_access_payments_one_pending_per_scope
  on public.school_access_payments (school_id, student_id, feature, scope_key)
  where status = 'pending';

create table if not exists public.school_paid_access_grants (
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in ('id_card', 'results')),
  scope_key text not null,
  amount_kobo integer not null check (amount_kobo > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_reference text not null unique references public.school_access_payments(reference),
  granted_at timestamptz not null default now(),
  primary key (school_id, student_id, feature, scope_key)
);

alter table public.school_access_payments enable row level security;
alter table public.school_paid_access_grants enable row level security;
revoke all on public.school_access_payments, public.school_paid_access_grants from public, anon, authenticated;

create or replace function public.student_has_paid_access(
  target_school_id uuid,
  target_student_id uuid,
  target_feature text,
  target_scope_key text
)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.school_paid_access_grants access_grant
    where access_grant.school_id = target_school_id
      and access_grant.student_id = target_student_id
      and access_grant.feature = target_feature
      and access_grant.scope_key = target_scope_key
  );
$$;

revoke all on function public.student_has_paid_access(uuid, uuid, text, text) from public, anon;
grant execute on function public.student_has_paid_access(uuid, uuid, text, text) to authenticated;

create or replace function public.student_has_demo_access(
  target_school_id uuid,
  target_student_id uuid,
  target_feature text,
  target_scope_key text
)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select public.student_has_paid_access(
    target_school_id,
    target_student_id,
    target_feature,
    target_scope_key
  );
$$;

create or replace function public.get_my_paid_access_grants()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  result jsonb;
begin
  select * into requester from public.profiles where id = auth.uid();
  if not found or requester.role not in ('parent', 'student') then
    raise exception 'Only students and parents can view paid access status.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'feature', access_grant.feature,
    'scope_key', access_grant.scope_key,
    'student_admission_number', student.admission_number,
    'amount_kobo', access_grant.amount_kobo,
    'currency', access_grant.currency,
    'granted_at', access_grant.granted_at
  ) order by access_grant.granted_at desc), '[]'::jsonb)
  into result
  from public.school_paid_access_grants access_grant
  join public.profiles student
    on student.id = access_grant.student_id
   and student.school_id = access_grant.school_id
   and student.role = 'student'
  where access_grant.school_id = requester.school_id
    and (
      (requester.role = 'student' and access_grant.student_id = requester.id)
      or (
        requester.role = 'parent'
        and upper(student.admission_number) = any (
          select upper(admission_number)
          from unnest(
            coalesce(requester.linked_student_admission_numbers, array[]::text[])
            || case
              when nullif(requester.linked_student_admission_number, '') is null then array[]::text[]
              else array[requester.linked_student_admission_number]
            end
          ) as linked(admission_number)
        )
      )
    );

  return result;
end;
$$;

revoke all on function public.get_my_paid_access_grants() from public, anon;
grant execute on function public.get_my_paid_access_grants() to authenticated;

create or replace function public.get_my_published_result_scopes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  result jsonb;
begin
  select * into requester from public.profiles where id = auth.uid();
  if not found or requester.role not in ('parent', 'student') then
    raise exception 'Only students and parents can view released result periods.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'student_admission_number', student.admission_number,
    'term', published.term,
    'session', published.session
  ) order by published.session desc, published.term), '[]'::jsonb)
  into result
  from (
    select distinct student_id, term, session
    from public.student_results
    where school_id = requester.school_id
      and status = 'published'
  ) published
  join public.profiles student
    on student.id = published.student_id
   and student.school_id = requester.school_id
   and student.role = 'student'
  where (requester.role = 'student' and student.id = requester.id)
     or (
       requester.role = 'parent'
       and upper(student.admission_number) = any (
         select upper(admission_number)
         from unnest(
           coalesce(requester.linked_student_admission_numbers, array[]::text[])
           || case
             when nullif(requester.linked_student_admission_number, '') is null then array[]::text[]
             else array[requester.linked_student_admission_number]
           end
         ) as linked(admission_number)
       )
     );

  return result;
end;
$$;

revoke all on function public.get_my_published_result_scopes() from public, anon;
grant execute on function public.get_my_published_result_scopes() to authenticated;

create or replace function public.parent_can_view_student_result(
  target_school_id uuid,
  target_student_id uuid,
  target_admission_number text,
  target_session text,
  target_term text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  parent_profile public.profiles%rowtype;
begin
  select * into parent_profile
  from public.profiles
  where id = auth.uid()
    and school_id = target_school_id
    and role = 'parent';
  if not found then return false; end if;

  return exists (
    select 1
    from public.profiles student
    where student.id = target_student_id
      and student.school_id = target_school_id
      and student.role = 'student'
      and upper(student.admission_number) = upper(target_admission_number)
      and upper(student.admission_number) = any (
        select upper(admission_number)
        from unnest(
          coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])
          || case
            when nullif(parent_profile.linked_student_admission_number, '') is null then array[]::text[]
            else array[parent_profile.linked_student_admission_number]
          end
        ) as linked(admission_number)
      )
      and public.student_has_paid_access(
        target_school_id,
        target_student_id,
        'results',
        target_session || ':' || target_term
      )
  );
end;
$$;

revoke all on function public.parent_can_view_student_result(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.parent_can_view_student_result(uuid, uuid, text, text, text) to authenticated;

create or replace function public.student_can_view_results(
  target_school_id uuid,
  target_student_id uuid,
  target_term text,
  target_session text
)
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select target_student_id = auth.uid()
    and public.current_school_role() = 'student'
    and public.student_has_paid_access(
      target_school_id,
      target_student_id,
      'results',
      target_session || ':' || target_term
    );
$$;

revoke all on function public.student_can_view_results(uuid, uuid, text, text) from public, anon;
grant execute on function public.student_can_view_results(uuid, uuid, text, text) to authenticated;

drop policy if exists "Members can read authorized student results" on public.student_results;
create policy "Members can read authorized student results"
  on public.student_results for select to authenticated
  using (
    school_id = public.current_school_id()
    and (
      public.current_school_role() = 'admin'
      or (
        public.current_school_role() = 'teacher'
        and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
      )
      or (
        public.current_school_role() = 'student'
        and student_id = auth.uid()
        and status = 'published'
        and public.student_can_view_results(school_id, student_id, term, session)
      )
    )
  );

create or replace function public.get_student_report_class_average(
  target_student_id uuid,
  target_term text,
  target_session text
)
returns numeric
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  student_profile public.profiles%rowtype;
  target_class_id text;
  average_score numeric;
begin
  select * into requester from public.profiles where id = auth.uid();
  if not found then raise exception 'Your account is not assigned to a school.'; end if;

  select * into student_profile
  from public.profiles
  where id = target_student_id
    and school_id = requester.school_id
    and role = 'student';
  if not found then raise exception 'The selected student is not in your school.'; end if;

  if requester.role = 'student' then
    if requester.id <> student_profile.id then
      raise exception 'Students can only view their own report summary.';
    end if;
    if not public.student_has_paid_access(
      student_profile.school_id, student_profile.id, 'results', target_session || ':' || target_term
    ) then
      raise exception 'Payment is required before viewing this report summary.';
    end if;
  elsif requester.role = 'parent' then
    if not public.parent_can_view_student_result(
      student_profile.school_id,
      student_profile.id,
      student_profile.admission_number,
      target_session,
      target_term
    ) then
      raise exception 'This student report is not available to your parent account.';
    end if;
  else
    raise exception 'Only a student or linked parent can view a student report summary.';
  end if;

  select result.class_id into target_class_id
  from public.student_results result
  where result.school_id = student_profile.school_id
    and result.student_id = student_profile.id
    and result.term = target_term
    and result.session = target_session
    and result.status = 'published'
  limit 1;
  if target_class_id is null then return null; end if;

  select avg(student_average)
  into average_score
  from (
    select result.student_id,
      avg((result.ca_score + result.exam_score) / nullif(result.ca_max + result.exam_max, 0)) * 100 as student_average
    from public.student_results result
    where result.school_id = student_profile.school_id
      and result.class_id = target_class_id
      and result.term = target_term
      and result.session = target_session
      and result.status = 'published'
    group by result.student_id
  ) class_results;

  return average_score;
end;
$$;

revoke all on function public.get_student_report_class_average(uuid, text, text) from public, anon;
grant execute on function public.get_student_report_class_average(uuid, text, text) to authenticated;

create or replace function public.record_parent_student_id_card_view(target_student_admission text)
returns timestamptz
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  parent_profile public.profiles%rowtype;
  student_profile public.profiles%rowtype;
  first_viewed_at timestamptz;
  target_admission text := upper(nullif(btrim(target_student_admission), ''));
begin
  select * into parent_profile
  from public.profiles
  where id = auth.uid() and role = 'parent';
  if not found then
    raise exception 'Only a parent can record a student ID-card view.' using errcode = '42501';
  end if;
  if target_admission is null then
    raise exception 'Choose a linked student before opening the ID card.';
  end if;

  select * into student_profile
  from public.profiles
  where school_id = parent_profile.school_id
    and role = 'student'
    and upper(admission_number) = target_admission;
  if not found then raise exception 'The requested student was not found.'; end if;

  if not exists (
    select 1 from unnest(
      coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])
      || case
        when nullif(parent_profile.linked_student_admission_number, '') is null then array[]::text[]
        else array[parent_profile.linked_student_admission_number]
      end
    ) as linked(admission_number)
    where upper(btrim(linked.admission_number)) = target_admission
  ) then
    raise exception 'This student is not linked to your parent account.' using errcode = '42501';
  end if;

  if not public.student_has_paid_access(parent_profile.school_id, student_profile.id, 'id_card', 'once') then
    raise exception 'Payment is required before viewing this student ID card.' using errcode = '42501';
  end if;

  insert into public.parent_student_id_card_views (school_id, student_id, parent_id)
  values (parent_profile.school_id, student_profile.id, parent_profile.id)
  on conflict (school_id, student_id, parent_id) do nothing;

  select viewed_at into first_viewed_at
  from public.parent_student_id_card_views
  where school_id = parent_profile.school_id
    and student_id = student_profile.id
    and parent_id = parent_profile.id;
  return first_viewed_at;
end;
$$;

revoke all on function public.record_parent_student_id_card_view(text) from public, anon;
grant execute on function public.record_parent_student_id_card_view(text) to authenticated;

notify pgrst, 'reload schema';
