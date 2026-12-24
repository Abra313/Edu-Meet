create or replace function public.get_my_parent_payment_receipts()
returns jsonb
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
    and role = 'parent';

  if not found then
    raise exception 'Only parent accounts can view payment receipts.';
  end if;

  return (
    select coalesce(
      jsonb_agg(payment.item order by payment.item->>'date' desc, payment.item->>'receiptNumber' desc),
      '[]'::jsonb
    )
    from public.school_workspaces workspace
    cross join lateral jsonb_array_elements(
      coalesce(workspace.data->'payments', '[]'::jsonb)
    ) as payment(item)
    where workspace.school_id = parent_profile.school_id
      and nullif(payment.item->>'receiptNumber', '') is not null
      and (
        nullif(payment.item->>'parentAuthUid', '') = parent_profile.id::text
        or upper(coalesce(payment.item->>'studentAdmissionNumber', '')) = any (
          select upper(admission_number)
          from unnest(
            coalesce(parent_profile.linked_student_admission_numbers, array[]::text[])
            || case
              when nullif(parent_profile.linked_student_admission_number, '') is null then array[]::text[]
              else array[parent_profile.linked_student_admission_number]
            end
          ) as admissions(admission_number)
        )
      )
  );
end;
$$;

revoke all on function public.get_my_parent_payment_receipts() from public, anon;
grant execute on function public.get_my_parent_payment_receipts() to authenticated;
notify pgrst, 'reload schema';
