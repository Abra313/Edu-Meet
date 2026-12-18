update public.school_workspaces workspace
set data = jsonb_set(
      coalesce(workspace.data, '{}'::jsonb),
      '{profile,schoolName}',
      to_jsonb(school.name),
      true
    ),
    updated_at = now()
from public.schools school
where workspace.school_id = school.id
  and btrim(coalesce(school.name, '')) <> ''
  and lower(btrim(school.name)) not in ('your school', 'school', 'school name');

notify pgrst, 'reload schema';
