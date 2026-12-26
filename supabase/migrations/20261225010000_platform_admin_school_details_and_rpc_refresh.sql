create or replace function public.list_platform_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view platform users.'
      using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', account.id,
    'email', account.email,
    'name', coalesce(profile.full_name, account.raw_user_meta_data->>'full_name', account.email),
    'role', coalesce(profile.role, 'platform_admin'),
    'status', case
      when account.banned_until is not null and account.banned_until > now() then 'suspended'
      else coalesce(profile.status, 'active')
    end,
    'schoolId', profile.school_id,
    'schoolName', school.name,
    'isPlatformAdmin', platform_admin.user_id is not null,
    'createdAt', account.created_at,
    'lastSignInAt', account.last_sign_in_at
  ) order by account.created_at desc), '[]'::jsonb)
  into result
  from auth.users account
  left join public.profiles profile on profile.id = account.id
  left join public.schools school on school.id = profile.school_id
  left join public.platform_admins platform_admin on platform_admin.user_id = account.id;
  return result;
end;
$$;

create or replace function public.list_platform_audit_logs(limit_count integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view audit logs.'
      using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'createdAt', audit.created_at,
      'action', audit.action,
      'targetType', audit.target_type,
      'targetId', audit.target_id,
      'metadata', audit.metadata,
      'actorName', coalesce(profile.full_name, account.email, 'System'),
      'actorEmail', account.email
    ) order by audit.created_at desc)
    from (
      select *
      from public.platform_audit_logs
      order by created_at desc
      limit greatest(1, least(coalesce(limit_count, 100), 500))
    ) audit
    left join auth.users account on account.id = audit.actor_id
    left join public.profiles profile on profile.id = audit.actor_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_platform_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view platform settings.'
      using errcode = '42501';
  end if;
  return coalesce(
    (select jsonb_object_agg(setting.key, setting.value) from public.platform_settings setting),
    '{}'::jsonb
  );
end;
$$;

create or replace function public.get_platform_school_details(target_school_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  school_details jsonb;
  member_rows jsonb;
  transaction_rows jsonb;
  member_counts jsonb;
  total_platform_charge numeric(14, 2);
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can view school details.'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', school.id,
    'name', school.name,
    'schoolCode', school.school_code,
    'status', school.status,
    'email', school.email,
    'phone', school.phone,
    'address', school.address,
    'city', school.city,
    'state', school.state,
    'country', school.country,
    'website', school.website,
    'schoolType', school.school_type,
    'motto', school.motto,
    'createdAt', school.created_at,
    'currency', coalesce(settings.currency, 'NGN')
  )
  into school_details
  from public.schools school
  left join public.school_settings settings on settings.school_id = school.id
  where school.id = target_school_id;

  if school_details is null then
    raise exception 'This school no longer exists.';
  end if;

  select jsonb_build_object(
    'schoolAdmins', count(*) filter (where profile.role in ('admin', 'school_admin')),
    'teachers', count(*) filter (where profile.role in ('teacher', 'class_teacher', 'subject_teacher')),
    'staff', count(*) filter (where profile.role in ('admin', 'school_admin', 'teacher', 'class_teacher', 'subject_teacher')),
    'students', count(*) filter (where profile.role = 'student'),
    'parents', count(*) filter (where profile.role = 'parent'),
    'totalUsers', count(*)
  )
  into member_counts
  from public.profiles profile
  where profile.school_id = target_school_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', profile.id,
    'name', profile.full_name,
    'email', profile.email,
    'phone', profile.phone,
    'role', profile.role,
    'status', profile.status,
    'gender', profile.gender,
    'dateOfBirth', profile.date_of_birth,
    'address', profile.address,
    'staffId', profile.staff_id,
    'admissionNumber', profile.admission_number,
    'className', profile.class_name,
    'createdAt', profile.created_at
  ) order by profile.created_at desc), '[]'::jsonb)
  into member_rows
  from public.profiles profile
  where profile.school_id = target_school_id;

  select coalesce(jsonb_agg(tx.item order by tx.created_at desc), '[]'::jsonb)
  into transaction_rows
  from (
    select
      jsonb_build_object(
        'id', payment.id,
        'category', case payment.feature when 'id_card' then 'Student ID card' else 'Student results' end,
        'accountName', coalesce(parent.full_name, student.full_name, 'School member'),
        'reference', payment.reference,
        'status', payment.status,
        'date', coalesce(payment.paid_at, payment.created_at),
        'amount', payment.amount_kobo::numeric / 100,
        'chargeAmount', case when payment.status = 'paid' then payment.platform_amount_kobo::numeric / 100 else 0 end,
        'currency', payment.currency
      ) as item,
      coalesce(payment.paid_at, payment.created_at) as created_at
    from public.school_access_payments payment
    left join public.profiles parent on parent.id = payment.parent_id and parent.school_id = payment.school_id
    left join public.profiles student on student.id = payment.student_id and student.school_id = payment.school_id
    where payment.school_id = target_school_id

    union all

    select
      jsonb_build_object(
        'id', payment.id,
        'category', 'School fee invoice',
        'accountName', coalesce(parent.full_name, 'School member'),
        'reference', coalesce(payment.receipt_number, payment.reference),
        'status', payment.status,
        'date', coalesce(payment.paid_at, payment.created_at),
        'amount', payment.gross_amount_kobo::numeric / 100,
        'chargeAmount', case when payment.status = 'paid' then payment.platform_fee_kobo::numeric / 100 else 0 end,
        'currency', 'NGN'
      ) as item,
      coalesce(payment.paid_at, payment.created_at) as created_at
    from public.school_fee_invoice_payments payment
    left join public.profiles parent on parent.id = payment.parent_id and parent.school_id = payment.school_id
    where payment.school_id = target_school_id

    union all

    select
      jsonb_build_object(
        'id', payment.id,
        'category', 'School subscription',
        'accountName', school.name,
        'reference', payment.transaction_reference,
        'status', payment.payment_status,
        'date', coalesce(payment.paid_at, payment.created_at),
        'amount', payment.amount,
        'chargeAmount', case when lower(payment.payment_status) = 'paid' then payment.amount else 0 end,
        'currency', payment.currency
      ) as item,
      coalesce(payment.paid_at, payment.created_at) as created_at
    from public.subscription_payments payment
    join public.schools school on school.id = payment.school_id
    where payment.school_id = target_school_id
  ) tx;

  select coalesce(sum(charge_amount), 0)::numeric(14, 2)
  into total_platform_charge
  from (
    select platform_amount_kobo::numeric / 100 as charge_amount
    from public.school_access_payments
    where school_id = target_school_id and status = 'paid'
    union all
    select platform_fee_kobo::numeric / 100
    from public.school_fee_invoice_payments
    where school_id = target_school_id and status = 'paid'
    union all
    select amount
    from public.subscription_payments
    where school_id = target_school_id and lower(payment_status) = 'paid'
  ) paid_charges;

  return jsonb_build_object(
    'school', school_details,
    'counts', member_counts,
    'members', member_rows,
    'transactions', transaction_rows,
    'chargeTotal', total_platform_charge
  );
end;
$$;

revoke all on function public.list_platform_users() from public, anon;
revoke all on function public.list_platform_audit_logs(integer) from public, anon;
revoke all on function public.get_platform_settings() from public, anon;
revoke all on function public.get_platform_school_details(uuid) from public, anon;
grant execute on function public.list_platform_users() to authenticated;
grant execute on function public.list_platform_audit_logs(integer) to authenticated;
grant execute on function public.get_platform_settings() to authenticated;
grant execute on function public.get_platform_school_details(uuid) to authenticated;

notify pgrst, 'reload schema';
