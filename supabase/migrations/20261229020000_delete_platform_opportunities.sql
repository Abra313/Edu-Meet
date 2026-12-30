drop policy if exists "Platform admins delete opportunity flyers" on storage.objects;
create policy "Platform admins delete opportunity flyers"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'platform-opportunity-flyers'
    and public.is_platform_admin()
  );

create or replace function public.delete_platform_opportunity(target_opportunity_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  opportunity public.platform_opportunities%rowtype;
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can delete opportunities.'
      using errcode = '42501';
  end if;

  delete from public.platform_opportunities
  where id = target_opportunity_id
  returning * into opportunity;
  if not found then
    raise exception 'This opportunity no longer exists.';
  end if;

  return jsonb_build_object(
    'id', opportunity.id,
    'flyerPath', opportunity.flyer_path
  );
end;
$$;

revoke all on function public.delete_platform_opportunity(uuid) from public, anon;
grant execute on function public.delete_platform_opportunity(uuid) to authenticated;

notify pgrst, 'reload schema';
