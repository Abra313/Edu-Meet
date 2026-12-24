create table if not exists public.school_fee_schedules (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  fee_name text not null check (length(trim(fee_name)) between 1 and 100),
  class_name text not null check (length(trim(class_name)) between 1 and 150),
  session text not null check (length(trim(session)) between 1 and 50),
  term text not null check (length(trim(term)) between 1 and 50),
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create unique index if not exists school_fee_schedules_unique_name_class_period
  on public.school_fee_schedules (
    school_id,
    lower(trim(fee_name)),
    lower(trim(class_name)),
    lower(trim(session)),
    lower(trim(term))
  );

alter table public.school_fee_schedules enable row level security;
revoke all on public.school_fee_schedules from public, anon;
grant select, insert, update, delete on public.school_fee_schedules to authenticated;

drop policy if exists "School admins manage fee schedules" on public.school_fee_schedules;
create policy "School admins manage fee schedules"
  on public.school_fee_schedules for all to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'admin'
  )
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'admin'
  );

create table if not exists public.school_fee_invoices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  invoice_number text not null unique,
  session text not null,
  term text not null,
  total_amount numeric(12, 2) not null check (total_amount > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.school_fee_invoices
  drop constraint if exists school_fee_invoices_school_id_parent_id_session_term_key;
create unique index if not exists school_fee_invoices_parent_period
  on public.school_fee_invoices (school_id, parent_id, lower(trim(session)), lower(trim(term)));

create table if not exists public.school_fee_invoice_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  invoice_id uuid not null references public.school_fee_invoices(id) on delete cascade,
  fee_schedule_id uuid references public.school_fee_schedules(id) on delete set null,
  student_id uuid not null references auth.users(id) on delete restrict,
  student_name text not null,
  admission_number text not null,
  class_name text not null,
  fee_name text not null,
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.school_fee_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  invoice_id uuid not null references public.school_fee_invoices(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  receipt_number text unique,
  principal_amount_kobo bigint not null check (principal_amount_kobo > 0),
  platform_fee_kobo bigint not null default 0 check (platform_fee_kobo >= 0),
  gross_amount_kobo bigint not null check (gross_amount_kobo > 0),
  payment_method text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'overpaid')),
  checkout_url text,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint school_fee_invoice_payment_amounts_match
    check (gross_amount_kobo = principal_amount_kobo + platform_fee_kobo)
);

create unique index if not exists school_fee_invoice_one_pending_payment
  on public.school_fee_invoice_payments (invoice_id)
  where status = 'pending';

create index if not exists school_fee_invoice_payments_invoice_status
  on public.school_fee_invoice_payments (invoice_id, status);

alter table public.school_fee_invoices enable row level security;
alter table public.school_fee_invoice_items enable row level security;
alter table public.school_fee_invoice_payments enable row level security;
revoke all on public.school_fee_invoices, public.school_fee_invoice_items, public.school_fee_invoice_payments
  from public, anon, authenticated;
grant all on public.school_fee_invoices, public.school_fee_invoice_items, public.school_fee_invoice_payments
  to service_role;

create or replace function public.generate_school_fee_invoice(
  target_parent_id uuid,
  target_session text,
  target_term text
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  parent_profile public.profiles%rowtype;
  invoice_id uuid;
  invoice_total numeric(12, 2);
  linked_admissions text[];
begin
  select * into requester
  from public.profiles
  where id = auth.uid()
    and role = 'admin';
  if not found then
    raise exception 'Only a school administrator can create parent invoices.' using errcode = '42501';
  end if;
  if nullif(trim(target_session), '') is null or length(target_session) > 50
    or nullif(trim(target_term), '') is null or length(target_term) > 50 then
    raise exception 'Enter a valid session and term.';
  end if;

  select * into parent_profile
  from public.profiles
  where id = target_parent_id
    and school_id = requester.school_id
    and role = 'parent'
    and lower(coalesce(status, 'active')) = 'active';
  if not found then
    raise exception 'Select an active parent from your school.';
  end if;

  linked_admissions := coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])
    || case
      when nullif(parent_profile.linked_student_admission_number, '') is null then array[]::text[]
      else array[parent_profile.linked_student_admission_number]
    end;

  select coalesce(sum(schedule.amount), 0)::numeric(12, 2)
  into invoice_total
  from public.profiles student
  join public.school_fee_schedules schedule
    on schedule.school_id = requester.school_id
   and lower(trim(schedule.session)) = lower(trim(target_session))
   and lower(trim(schedule.term)) = lower(trim(target_term))
   and lower(trim(schedule.class_name)) = lower(trim(student.class_name))
  where student.school_id = requester.school_id
    and student.role = 'student'
    and lower(coalesce(student.status, 'active')) = 'active'
    and upper(trim(student.admission_number)) = any (
      select upper(trim(admission_number))
      from unnest(linked_admissions) as linked(admission_number)
    );
  if invoice_total <= 0 then
    raise exception 'No configured fees apply to the selected parent’s linked students for this term and session.';
  end if;

  insert into public.school_fee_invoices (
    school_id, parent_id, invoice_number, session, term, total_amount, created_by
  )
  values (
    requester.school_id,
    parent_profile.id,
    'INV-' || to_char(now(), 'YYYYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    trim(target_session),
    trim(target_term),
    invoice_total,
    requester.id
  )
  on conflict do nothing
  returning id into invoice_id;

  if invoice_id is null then
    select id into invoice_id
    from public.school_fee_invoices
    where school_id = requester.school_id
      and parent_id = parent_profile.id
      and lower(trim(session)) = lower(trim(target_session))
      and lower(trim(term)) = lower(trim(target_term));
    return invoice_id;
  end if;

  insert into public.school_fee_invoice_items (
    school_id,
    invoice_id,
    fee_schedule_id,
    student_id,
    student_name,
    admission_number,
    class_name,
    fee_name,
    amount
  )
  select
    requester.school_id,
    invoice_id,
    schedule.id,
    student.id,
    coalesce(nullif(trim(student.full_name), ''), student.admission_number),
    student.admission_number,
    student.class_name,
    schedule.fee_name,
    schedule.amount
  from public.profiles student
  join public.school_fee_schedules schedule
    on schedule.school_id = requester.school_id
   and lower(trim(schedule.session)) = lower(trim(target_session))
   and lower(trim(schedule.term)) = lower(trim(target_term))
   and lower(trim(schedule.class_name)) = lower(trim(student.class_name))
  where student.school_id = requester.school_id
    and student.role = 'student'
    and lower(coalesce(student.status, 'active')) = 'active'
    and upper(trim(student.admission_number)) = any (
      select upper(trim(admission_number))
      from unnest(linked_admissions) as linked(admission_number)
    );

  return invoice_id;
end;
$$;

revoke all on function public.generate_school_fee_invoice(uuid, text, text) from public, anon;
grant execute on function public.generate_school_fee_invoice(uuid, text, text) to authenticated;

create or replace function public.list_school_fee_invoices()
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
  if not found or requester.role not in ('admin', 'parent') then
    raise exception 'Only school administrators and parents can view school fee invoices.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', invoice.id,
    'invoiceNumber', invoice.invoice_number,
    'parentId', invoice.parent_id,
    'parentName', parent.full_name,
    'session', invoice.session,
    'term', invoice.term,
    'totalAmount', invoice.total_amount,
    'currency', invoice.currency,
    'createdAt', invoice.created_at,
    'paidAmount', coalesce(payments.paid_amount, 0),
    'balance', greatest(invoice.total_amount - coalesce(payments.paid_amount, 0), 0),
    'status', case
      when coalesce(payments.paid_amount, 0) >= invoice.total_amount then 'paid'
      when coalesce(payments.paid_amount, 0) > 0 then 'partial'
      else 'unpaid'
    end,
    'items', coalesce(items.item_list, '[]'::jsonb),
    'payments', coalesce(payments.payment_list, '[]'::jsonb),
    'pendingPayment', coalesce(payments.pending_payment, 'null'::jsonb)
  ) order by invoice.created_at desc), '[]'::jsonb)
  into result
  from public.school_fee_invoices invoice
  join public.profiles parent
    on parent.id = invoice.parent_id
   and parent.school_id = invoice.school_id
   and parent.role = 'parent'
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', item.id,
      'studentName', item.student_name,
      'admissionNumber', item.admission_number,
      'className', item.class_name,
      'feeName', item.fee_name,
      'amount', item.amount
    ) order by item.class_name, item.student_name, item.fee_name) as item_list
    from public.school_fee_invoice_items item
    where item.invoice_id = invoice.id
  ) items on true
  left join lateral (
    select
      coalesce(sum(payment.principal_amount_kobo) filter (where payment.status = 'paid'), 0)::numeric / 100 as paid_amount,
      jsonb_agg(jsonb_build_object(
        'id', payment.id,
        'receiptNumber', payment.receipt_number,
        'invoiceNumber', invoice.invoice_number,
        'payerName', parent.full_name,
        'parentName', parent.full_name,
        'studentName', coalesce(students.names, ''),
        'studentAdmissionNumber', coalesce(students.admission_numbers, ''),
        'className', coalesce(students.class_names, ''),
        'category', 'School fees · ' || invoice.invoice_number,
        'amount', payment.gross_amount_kobo::numeric / 100,
        'principalAmount', payment.principal_amount_kobo::numeric / 100,
        'platformFee', payment.platform_fee_kobo::numeric / 100,
        'currency', 'NGN',
        'method', payment.payment_method,
        'date', payment.paid_at,
        'recordedBy', coalesce(recorder.full_name, 'Online payment'),
        'status', payment.status
      ) order by payment.paid_at desc) filter (where payment.status = 'paid') as payment_list,
      (select jsonb_build_object(
        'reference', pending.reference,
        'principalAmount', pending.principal_amount_kobo::numeric / 100,
        'grossAmount', pending.gross_amount_kobo::numeric / 100,
        'checkoutUrl', pending.checkout_url,
        'createdAt', pending.created_at
      )
       from public.school_fee_invoice_payments pending
       where pending.invoice_id = invoice.id
         and pending.status = 'pending'
       order by pending.created_at desc
       limit 1) as pending_payment
    from public.school_fee_invoice_payments payment
    left join public.profiles recorder on recorder.id = payment.recorded_by
    left join lateral (
      select
        string_agg(distinct item.student_name, ', ' order by item.student_name) as names,
        string_agg(distinct item.admission_number, ', ' order by item.admission_number) as admission_numbers,
        string_agg(distinct item.class_name, ', ' order by item.class_name) as class_names
      from public.school_fee_invoice_items item
      where item.invoice_id = invoice.id
    ) students on true
    where payment.invoice_id = invoice.id
  ) payments on true
  where invoice.school_id = requester.school_id
    and (requester.role = 'admin' or invoice.parent_id = requester.id);

  return result;
end;
$$;

revoke all on function public.list_school_fee_invoices() from public, anon;
grant execute on function public.list_school_fee_invoices() to authenticated;

create or replace function public.record_school_fee_invoice_payment(
  target_invoice_id uuid,
  target_amount numeric,
  target_method text
)
returns text
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  requester public.profiles%rowtype;
  invoice public.school_fee_invoices%rowtype;
  paid_kobo bigint;
  pending_kobo bigint;
  amount_kobo bigint;
  receipt text;
begin
  select * into requester
  from public.profiles
  where id = auth.uid()
    and role = 'admin';
  if not found then
    raise exception 'Only a school administrator can record an invoice payment.' using errcode = '42501';
  end if;
  if target_amount is null or target_amount <= 0 or target_amount * 100 <> trunc(target_amount * 100) then
    raise exception 'Enter a payment greater than zero with no more than two decimal places.';
  end if;
  if target_method is null or lower(trim(target_method)) not in ('cash', 'bank transfer', 'pos') then
    raise exception 'Choose Cash, Bank transfer, or POS for a manually recorded payment.';
  end if;

  select * into invoice
  from public.school_fee_invoices
  where id = target_invoice_id
    and school_id = requester.school_id
  for update;
  if not found then raise exception 'The selected invoice was not found.'; end if;

  select
    coalesce(sum(principal_amount_kobo) filter (where status = 'paid'), 0),
    coalesce(sum(principal_amount_kobo) filter (where status = 'pending'), 0)
  into paid_kobo, pending_kobo
  from public.school_fee_invoice_payments
  where invoice_id = invoice.id;
  amount_kobo := round(target_amount * 100)::bigint;
  if amount_kobo > round(invoice.total_amount * 100)::bigint - paid_kobo - pending_kobo then
    raise exception 'The payment is greater than the remaining invoice balance.';
  end if;

  receipt := 'EM-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.school_fee_invoice_payments (
    school_id,
    invoice_id,
    parent_id,
    reference,
    receipt_number,
    principal_amount_kobo,
    platform_fee_kobo,
    gross_amount_kobo,
    payment_method,
    status,
    recorded_by,
    paid_at
  )
  values (
    requester.school_id,
    invoice.id,
    invoice.parent_id,
    'MANUAL-' || gen_random_uuid()::text,
    receipt,
    amount_kobo,
    0,
    amount_kobo,
    initcap(trim(target_method)),
    'paid',
    requester.id,
    now()
  );
  return receipt;
end;
$$;

revoke all on function public.record_school_fee_invoice_payment(uuid, numeric, text) from public, anon;
grant execute on function public.record_school_fee_invoice_payment(uuid, numeric, text) to authenticated;

create or replace function public.reserve_school_fee_invoice_payment(
  target_invoice_id uuid,
  target_parent_id uuid,
  target_reference text,
  target_principal_amount_kobo bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  invoice public.school_fee_invoices%rowtype;
  paid_kobo bigint;
  pending_kobo bigint;
  platform_fee bigint := 5000;
  attempt_id uuid;
begin
  select * into invoice
  from public.school_fee_invoices
  where id = target_invoice_id
    and parent_id = target_parent_id
  for update;
  if not found then
    raise exception 'The invoice is not available to this parent.';
  end if;
  if target_principal_amount_kobo <= 0 then
    raise exception 'Enter a payment greater than zero.';
  end if;

  select
    coalesce(sum(principal_amount_kobo) filter (where status = 'paid'), 0),
    coalesce(sum(principal_amount_kobo) filter (where status = 'pending'), 0)
  into paid_kobo, pending_kobo
  from public.school_fee_invoice_payments
  where invoice_id = invoice.id;
  if target_principal_amount_kobo > round(invoice.total_amount * 100)::bigint - paid_kobo - pending_kobo then
    raise exception 'The payment is greater than the remaining invoice balance.';
  end if;

  insert into public.school_fee_invoice_payments (
    school_id,
    invoice_id,
    parent_id,
    reference,
    principal_amount_kobo,
    platform_fee_kobo,
    gross_amount_kobo,
    payment_method,
    status
  )
  values (
    invoice.school_id,
    invoice.id,
    invoice.parent_id,
    target_reference,
    target_principal_amount_kobo,
    platform_fee,
    target_principal_amount_kobo + platform_fee,
    'Paystack',
    'pending'
  )
  returning id into attempt_id;

  return jsonb_build_object(
    'id', attempt_id,
    'reference', target_reference,
    'principalAmountKobo', target_principal_amount_kobo,
    'platformFeeKobo', platform_fee,
    'grossAmountKobo', target_principal_amount_kobo + platform_fee,
    'invoiceNumber', invoice.invoice_number
  );
end;
$$;

revoke all on function public.reserve_school_fee_invoice_payment(uuid, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.reserve_school_fee_invoice_payment(uuid, uuid, text, bigint) to service_role;

create or replace function public.complete_school_fee_invoice_payment(target_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  payment public.school_fee_invoice_payments%rowtype;
  invoice public.school_fee_invoices%rowtype;
  paid_kobo bigint;
  receipt text;
begin
  select * into payment
  from public.school_fee_invoice_payments
  where reference = target_reference
  for update;
  if not found then raise exception 'The payment reference was not found.'; end if;
  if payment.status = 'paid' then
    return jsonb_build_object('paid', true, 'receiptNumber', payment.receipt_number);
  end if;
  if payment.status <> 'pending' then
    return jsonb_build_object('paid', false);
  end if;

  select * into invoice
  from public.school_fee_invoices
  where id = payment.invoice_id
  for update;

  select coalesce(sum(principal_amount_kobo), 0)
  into paid_kobo
  from public.school_fee_invoice_payments
  where invoice_id = invoice.id
    and status = 'paid';
  if paid_kobo + payment.principal_amount_kobo > round(invoice.total_amount * 100)::bigint then
    update public.school_fee_invoice_payments
      set status = 'overpaid'
      where id = payment.id;
    return jsonb_build_object('paid', false, 'overpaid', true);
  end if;

  receipt := 'EM-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  update public.school_fee_invoice_payments
  set status = 'paid',
      receipt_number = receipt,
      paid_at = now()
  where id = payment.id;

  return jsonb_build_object('paid', true, 'receiptNumber', receipt);
end;
$$;

revoke all on function public.complete_school_fee_invoice_payment(text) from public, anon, authenticated;
grant execute on function public.complete_school_fee_invoice_payment(text) to service_role;

notify pgrst, 'reload schema';
