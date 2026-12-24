create table if not exists public.school_paystack_accounts (
  school_id uuid primary key references public.schools(id) on delete cascade,
  subaccount_code text unique check (
    subaccount_code is null or subaccount_code ~ '^ACCT_[A-Za-z0-9]+$'
  ),
  status text not null default 'creating' check (status in ('creating', 'active', 'failed')),
  settlement_bank_code text,
  settlement_bank_name text,
  account_name text,
  account_number_last4 text check (
    account_number_last4 is null or account_number_last4 ~ '^[0-9]{4}$'
  ),
  created_by uuid references auth.users(id) on delete set null,
  setup_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint school_paystack_active_account_has_code
    check (status <> 'active' or subaccount_code is not null)
);

alter table public.school_paystack_accounts enable row level security;
revoke all on public.school_paystack_accounts from public, anon, authenticated;
grant select on public.school_paystack_accounts to authenticated;
grant all on public.school_paystack_accounts to service_role;

drop policy if exists "School admins can view their Paystack account"
  on public.school_paystack_accounts;
create policy "School admins can view their Paystack account"
  on public.school_paystack_accounts for select to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'admin'
  );

insert into public.school_paystack_accounts (
  school_id,
  subaccount_code,
  status,
  created_by,
  setup_started_at,
  created_at,
  updated_at
)
select
  workspace.school_id,
  btrim(workspace.data #>> '{profile,paystackSubaccountCode}'),
  'active',
  workspace.updated_by,
  workspace.updated_at,
  workspace.updated_at,
  workspace.updated_at
from public.school_workspaces workspace
where btrim(coalesce(workspace.data #>> '{profile,paystackSubaccountCode}', ''))
  ~ '^ACCT_[A-Za-z0-9]+$'
  and not exists (
    select 1
    from public.school_paystack_accounts existing
    where existing.school_id = workspace.school_id
      or existing.subaccount_code = btrim(workspace.data #>> '{profile,paystackSubaccountCode}')
  )
on conflict do nothing;

create or replace function public.reserve_school_paystack_subaccount_setup(
  target_school_id uuid,
  target_admin_id uuid,
  target_bank_code text,
  target_bank_name text,
  target_account_name text,
  target_account_number_last4 text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  account public.school_paystack_accounts%rowtype;
begin
  if nullif(trim(target_bank_code), '') is null
    or nullif(trim(target_bank_name), '') is null
    or nullif(trim(target_account_name), '') is null
    or target_account_number_last4 is null
    or target_account_number_last4 !~ '^[0-9]{4}$' then
    raise exception 'Verified bank account details are required.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = target_admin_id
      and school_id = target_school_id
      and role = 'admin'
      and lower(coalesce(status, 'active')) = 'active'
  ) then
    raise exception 'Only an active school administrator can create the school Paystack account.'
      using errcode = '42501';
  end if;

  perform 1
  from public.schools
  where id = target_school_id
  for update;
  if not found then
    raise exception 'The school account was not found.';
  end if;

  select * into account
  from public.school_paystack_accounts
  where school_id = target_school_id
  for update;

  if found and account.status = 'active' then
    return jsonb_build_object(
      'alreadyConfigured', true,
      'subaccountCode', account.subaccount_code,
      'status', account.status
    );
  end if;
  if found and account.status = 'creating' then
    raise exception 'A school Paystack account setup is already in progress. Contact support before retrying to avoid creating a duplicate subaccount.';
  end if;

  if found then
    update public.school_paystack_accounts
    set status = 'creating',
        subaccount_code = null,
        settlement_bank_code = target_bank_code,
        settlement_bank_name = target_bank_name,
        account_name = target_account_name,
        account_number_last4 = target_account_number_last4,
        created_by = target_admin_id,
        setup_started_at = now(),
        updated_at = now()
    where school_id = target_school_id;
  else
    insert into public.school_paystack_accounts (
      school_id,
      status,
      settlement_bank_code,
      settlement_bank_name,
      account_name,
      account_number_last4,
      created_by,
      setup_started_at,
      updated_at
    )
    values (
      target_school_id,
      'creating',
      target_bank_code,
      target_bank_name,
      target_account_name,
      target_account_number_last4,
      target_admin_id,
      now(),
      now()
    );
  end if;

  return jsonb_build_object('alreadyConfigured', false, 'status', 'creating');
end;
$$;

revoke all on function public.reserve_school_paystack_subaccount_setup(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.reserve_school_paystack_subaccount_setup(uuid, uuid, text, text, text, text)
  to service_role;

create or replace function public.complete_school_paystack_subaccount_setup(
  target_school_id uuid,
  target_admin_id uuid,
  target_subaccount_code text
)
returns text
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  configured_code text;
begin
  if target_subaccount_code !~ '^ACCT_[A-Za-z0-9]+$' then
    raise exception 'Paystack returned an invalid subaccount code.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = target_admin_id
      and school_id = target_school_id
      and role = 'admin'
      and lower(coalesce(status, 'active')) = 'active'
  ) then
    raise exception 'Only an active school administrator can complete the school Paystack setup.'
      using errcode = '42501';
  end if;

  update public.school_paystack_accounts
  set subaccount_code = target_subaccount_code,
      status = 'active',
      updated_at = now()
  where school_id = target_school_id
    and created_by = target_admin_id
    and status = 'creating'
  returning subaccount_code into configured_code;

  if configured_code is null then
    select subaccount_code into configured_code
    from public.school_paystack_accounts
    where school_id = target_school_id
      and status = 'active';
    if configured_code is distinct from target_subaccount_code then
      raise exception 'The school Paystack account setup is no longer active.';
    end if;
  end if;

  return configured_code;
end;
$$;

revoke all on function public.complete_school_paystack_subaccount_setup(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.complete_school_paystack_subaccount_setup(uuid, uuid, text)
  to service_role;

create or replace function public.fail_school_paystack_subaccount_setup(
  target_school_id uuid,
  target_admin_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  update public.school_paystack_accounts
  set status = 'failed',
      updated_at = now()
  where school_id = target_school_id
    and created_by = target_admin_id
    and status = 'creating';
end;
$$;

revoke all on function public.fail_school_paystack_subaccount_setup(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.fail_school_paystack_subaccount_setup(uuid, uuid)
  to service_role;

alter table public.school_fee_invoices enable row level security;
alter table public.school_fee_invoice_items enable row level security;
alter table public.school_fee_invoice_payments enable row level security;
grant select on public.school_fee_invoices, public.school_fee_invoice_items, public.school_fee_invoice_payments
  to authenticated;

drop policy if exists "School admins and linked parents can view fee invoices"
  on public.school_fee_invoices;
create policy "School admins and linked parents can view fee invoices"
  on public.school_fee_invoices for select to authenticated
  using (
    school_id = public.current_school_id()
    and (public.current_school_role() = 'admin' or parent_id = auth.uid())
  );

drop policy if exists "School admins and linked parents can view invoice items"
  on public.school_fee_invoice_items;
create policy "School admins and linked parents can view invoice items"
  on public.school_fee_invoice_items for select to authenticated
  using (
    school_id = public.current_school_id()
    and exists (
      select 1
      from public.school_fee_invoices invoice
      where invoice.id = school_fee_invoice_items.invoice_id
        and invoice.school_id = school_fee_invoice_items.school_id
        and (public.current_school_role() = 'admin' or invoice.parent_id = auth.uid())
    )
  );

drop policy if exists "School admins and linked parents can view invoice payments"
  on public.school_fee_invoice_payments;
create policy "School admins and linked parents can view invoice payments"
  on public.school_fee_invoice_payments for select to authenticated
  using (
    school_id = public.current_school_id()
    and exists (
      select 1
      from public.school_fee_invoices invoice
      where invoice.id = school_fee_invoice_payments.invoice_id
        and invoice.school_id = school_fee_invoice_payments.school_id
        and (public.current_school_role() = 'admin' or invoice.parent_id = auth.uid())
    )
  );

create index if not exists school_fee_invoice_items_invoice_id_idx
  on public.school_fee_invoice_items (invoice_id);
create index if not exists school_fee_invoice_payments_parent_id_idx
  on public.school_fee_invoice_payments (parent_id, invoice_id);

do $$
declare
  target_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise exception 'The Supabase Realtime publication is not available.';
  end if;

  foreach target_table in array array[
    'school_fee_schedules',
    'school_fee_invoices',
    'school_fee_invoice_items',
    'school_fee_invoice_payments',
    'school_paystack_accounts'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = target_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target_table);
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
