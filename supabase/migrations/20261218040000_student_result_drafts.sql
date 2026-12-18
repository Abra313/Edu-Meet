alter table public.student_results
  alter column ca_score drop not null,
  alter column exam_score drop not null;

alter table public.student_results
  drop constraint if exists student_results_status_check,
  drop constraint if exists student_results_score_completion_check;

alter table public.student_results
  add constraint student_results_status_check
    check (status in ('draft', 'pending_approval', 'published')),
  add constraint student_results_score_completion_check
    check (
      (status = 'draft' and (ca_score is not null or exam_score is not null))
      or (
        status in ('pending_approval', 'published')
        and ca_score is not null
        and exam_score is not null
      )
    );

drop policy if exists "Teachers can submit pending student results" on public.student_results;
drop policy if exists "Class teachers can save result drafts and submit complete scores" on public.student_results;
create policy "Class teachers can save result drafts and submit complete scores"
  on public.student_results for insert to authenticated
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status in ('draft', 'pending_approval')
    and approved_by is null
    and published_at is null
    and (status = 'draft' or (ca_score is not null and exam_score is not null))
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

drop policy if exists "Teachers can update their pending student results" on public.student_results;
drop policy if exists "Class teachers can update their result drafts and submissions" on public.student_results;
create policy "Class teachers can update their result drafts and submissions"
  on public.student_results for update to authenticated
  using (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and status in ('draft', 'pending_approval')
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  )
  with check (
    school_id = public.current_school_id()
    and public.current_school_role() = 'teacher'
    and created_by = auth.uid()
    and status in ('draft', 'pending_approval')
    and approved_by is null
    and published_at is null
    and (status = 'draft' or (ca_score is not null and exam_score is not null))
    and public.teacher_can_manage_student_result(school_id, student_id, class_id, subject)
  );

notify pgrst, 'reload schema';
