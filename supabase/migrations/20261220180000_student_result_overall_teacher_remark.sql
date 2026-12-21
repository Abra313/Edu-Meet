alter table public.student_results
  add column if not exists student_remark text not null default '';

with legacy_remarks as (
  select school_id, student_id, term, session,
         string_agg(subject || ': ' || remark, ' | ' order by subject) as student_remark
  from (
    select distinct school_id, student_id, term, session, subject, trim(teacher_remark) as remark
    from public.student_results
    where nullif(trim(teacher_remark), '') is not null
  ) remarks
  group by school_id, student_id, term, session
)
update public.student_results result
set student_remark = legacy_remarks.student_remark
from legacy_remarks
where result.school_id = legacy_remarks.school_id
  and result.student_id = legacy_remarks.student_id
  and result.term = legacy_remarks.term
  and result.session = legacy_remarks.session;

notify pgrst, 'reload schema';
