create extension if not exists pgcrypto;

alter table public.schools
  add column if not exists slug text,
  add column if not exists email varchar(255),
  add column if not exists phone varchar(30),
  add column if not exists address text,
  add column if not exists city varchar(100),
  add column if not exists state varchar(100),
  add column if not exists country varchar(100),
  add column if not exists logo_url text,
  add column if not exists website text,
  add column if not exists school_type varchar(50),
  add column if not exists motto text,
  add column if not exists established_year integer,
  add column if not exists status varchar(30) not null default 'active';

update public.schools
set slug = coalesce(
  nullif(btrim(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), '-'), ''),
  'school'
) || '-' || left(id::text, 8)
where slug is null or btrim(slug) = '';

create unique index if not exists schools_slug_unique on public.schools (slug);
alter table public.schools alter column slug set not null;

alter table public.profiles
  add column if not exists first_name varchar(100),
  add column if not exists middle_name varchar(100),
  add column if not exists last_name varchar(100),
  add column if not exists avatar_url text,
  add column if not exists gender varchar(20),
  add column if not exists date_of_birth date,
  add column if not exists address text,
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

update public.profiles
set first_name = coalesce(first_name, nullif(split_part(full_name, ' ', 1), '')),
    last_name = coalesce(last_name, nullif(regexp_replace(full_name, '^\S+\s*', ''), ''))
where first_name is null or last_name is null;

create table if not exists public.school_memberships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role varchar(50) not null,
  status varchar(30) not null default 'active',
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (school_id, user_id)
);

insert into public.school_memberships (school_id, user_id, role, status)
select school_id, id,
  case role
    when 'admin' then 'school_admin'
    when 'teacher' then 'teacher'
    when 'student' then 'student'
    else 'parent'
  end,
  case when status = 'Active' then 'active' else 'suspended' end
from public.profiles
on conflict (school_id, user_id) do nothing;

create table if not exists public.school_settings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null unique references public.schools(id) on delete cascade,
  timezone varchar(100) not null default 'Africa/Lagos',
  currency varchar(10) not null default 'NGN',
  academic_year_start date,
  academic_year_end date,
  grading_system jsonb not null default '{}'::jsonb,
  attendance_settings jsonb not null default '{}'::jsonb,
  notification_settings jsonb not null default '{}'::jsonb,
  allow_parent_registration boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title varchar(255) not null,
  document_type varchar(100),
  file_url text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  name varchar(100) not null,
  slug varchar(100) not null unique,
  description text,
  is_system_role boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.roles (name, slug, description, is_system_role) values
  ('Super Admin', 'super_admin', 'Platform-wide administrator.', true),
  ('School Administrator', 'school_administrator', 'Administrator for one school.', true),
  ('Class Teacher', 'class_teacher', 'Teacher assigned to a class.', true),
  ('Subject Teacher', 'subject_teacher', 'Teacher assigned to subjects.', true),
  ('Student', 'student', 'Student member of a school.', true),
  ('Parent', 'parent', 'Parent or guardian member of a school.', true)
on conflict (slug) do nothing;

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  name varchar(150) not null,
  slug varchar(150) not null unique,
  module varchar(100) not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (role_id, permission_id)
);

create table if not exists public.user_role_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete restrict,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, user_id, role_id)
);

insert into public.user_role_assignments (school_id, user_id, role_id)
select membership.school_id, membership.user_id, role.id
from public.school_memberships membership
join public.roles role
  on role.slug = case lower(membership.role)
    when 'admin' then 'school_administrator'
    when 'school_admin' then 'school_administrator'
    when 'school administrator' then 'school_administrator'
    when 'teacher' then 'class_teacher'
    when 'class_teacher' then 'class_teacher'
    when 'subject_teacher' then 'subject_teacher'
    when 'student' then 'student'
    else 'parent'
  end
on conflict (school_id, user_id, role_id) do nothing;

create table if not exists public.academic_years (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(50) not null,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  unique (school_id, name)
);

create table if not exists public.terms (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  name varchar(50) not null,
  term_number integer,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  unique (academic_year_id, term_number)
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(100) not null,
  level varchar(50),
  description text,
  capacity integer,
  created_at timestamptz not null default now()
);

create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  name varchar(100) not null,
  capacity integer,
  created_at timestamptz not null default now(),
  unique (class_id, name)
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(150) not null,
  subject_code varchar(50),
  description text,
  category varchar(100),
  created_at timestamptz not null default now(),
  unique (school_id, subject_code)
);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  admission_number varchar(100) not null,
  first_name varchar(100) not null,
  middle_name varchar(100),
  last_name varchar(100),
  gender varchar(20),
  date_of_birth date,
  email varchar(255),
  phone varchar(30),
  address text,
  photo_url text,
  admission_date date,
  admission_status varchar(30) not null default 'admitted',
  student_status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, admission_number)
);

create table if not exists public.student_guardians (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  guardian_user_id uuid references public.profiles(id) on delete set null,
  relationship varchar(50),
  is_primary boolean not null default false,
  can_receive_notifications boolean not null default true,
  can_view_results boolean not null default true,
  can_manage_fees boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.guardians (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  occupation varchar(150),
  workplace varchar(255),
  emergency_phone varchar(30),
  address text,
  created_at timestamptz not null default now(),
  unique (school_id, user_id)
);

create table if not exists public.student_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  document_name varchar(255) not null,
  document_type varchar(100),
  file_url text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  section_id uuid references public.sections(id) on delete set null,
  roll_number varchar(50),
  enrollment_date date not null default current_date,
  status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  unique (student_id, academic_year_id)
);

create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  staff_id varchar(100),
  first_name varchar(100) not null,
  last_name varchar(100),
  email varchar(255),
  phone varchar(30),
  gender varchar(20),
  date_of_birth date,
  qualification varchar(255),
  specialization varchar(255),
  employment_date date,
  employment_type varchar(50),
  address text,
  photo_url text,
  status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  unique (school_id, staff_id)
);

create table if not exists public.teacher_class_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  is_class_teacher boolean not null default false,
  assigned_at timestamptz not null default now()
);

create table if not exists public.teacher_subject_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.teacher_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  document_type varchar(100),
  file_url text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  is_compulsory boolean not null default true,
  created_at timestamptz not null default now(),
  unique (class_id, subject_id, academic_year_id)
);

create table if not exists public.grading_systems (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(100) not null,
  description text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.grading_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  grading_system_id uuid not null references public.grading_systems(id) on delete cascade,
  grade varchar(10) not null,
  minimum_score numeric(5,2) not null,
  maximum_score numeric(5,2) not null,
  remark varchar(100),
  created_at timestamptz not null default now(),
  check (minimum_score <= maximum_score),
  unique (grading_system_id, grade)
);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_id uuid references public.terms(id) on delete set null,
  attendance_date date not null,
  session_type varchar(50),
  taken_by uuid references public.profiles(id) on delete set null,
  status varchar(30) not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  attendance_session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status varchar(30) not null,
  arrival_time time,
  remarks text,
  marked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attendance_session_id, student_id)
);

create table if not exists public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  attendance_record_id uuid not null references public.attendance_records(id) on delete cascade,
  old_status varchar(30) not null,
  new_status varchar(30) not null,
  reason text not null,
  corrected_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.assessment_types (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(100) not null,
  weight numeric(5,2),
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_id uuid references public.terms(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  assessment_type_id uuid references public.assessment_types(id) on delete set null,
  title varchar(255) not null,
  total_marks numeric(7,2),
  assessment_date date,
  created_by uuid references public.profiles(id) on delete set null,
  status varchar(30) not null default 'draft',
  created_at timestamptz not null default now()
);

create table if not exists public.student_scores (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  score numeric(7,2),
  remarks text,
  entered_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assessment_id, student_id)
);

create table if not exists public.report_cards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_id uuid references public.terms(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete restrict,
  total_score numeric(10,2),
  average_score numeric(5,2),
  position integer,
  attendance_summary jsonb not null default '{}'::jsonb,
  teacher_comment text,
  principal_comment text,
  conduct varchar(100),
  teacher_id uuid references public.teachers(id) on delete set null,
  published_at timestamptz,
  status varchar(30) not null default 'draft',
  created_at timestamptz not null default now()
);

create table if not exists public.report_card_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  report_card_id uuid not null references public.report_cards(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  continuous_assessment numeric(7,2),
  examination_score numeric(7,2),
  total_score numeric(7,2),
  grade varchar(10),
  remark text,
  created_at timestamptz not null default now(),
  unique (report_card_id, subject_id)
);

create table if not exists public.student_promotions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  previous_class_id uuid references public.classes(id) on delete set null,
  new_class_id uuid references public.classes(id) on delete set null,
  previous_academic_year_id uuid references public.academic_years(id) on delete set null,
  new_academic_year_id uuid references public.academic_years(id) on delete set null,
  promotion_status varchar(30) not null default 'pending',
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.fee_categories (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name varchar(150) not null,
  description text,
  is_recurring boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.fee_structures (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  fee_category_id uuid not null references public.fee_categories(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_id uuid references public.terms(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete cascade,
  amount numeric(12,2) not null,
  due_date date,
  is_mandatory boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.student_invoices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  term_id uuid references public.terms(id) on delete set null,
  invoice_number varchar(100) not null,
  total_amount numeric(12,2) not null default 0,
  discount_amount numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) not null default 0,
  issue_date date not null default current_date,
  due_date date,
  status varchar(30) not null default 'unpaid',
  created_at timestamptz not null default now(),
  unique (school_id, invoice_number)
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  invoice_id uuid not null references public.student_invoices(id) on delete cascade,
  fee_category_id uuid references public.fee_categories(id) on delete set null,
  description text not null,
  quantity integer not null default 1,
  unit_price numeric(12,2) not null default 0,
  amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  check (quantity > 0)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid references public.students(id) on delete set null,
  invoice_id uuid references public.student_invoices(id) on delete set null,
  payment_reference varchar(150),
  amount numeric(12,2) not null,
  payment_method varchar(50),
  payment_provider varchar(50),
  transaction_id varchar(150),
  payment_status varchar(30) not null default 'pending',
  paid_at timestamptz,
  received_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  invoice_id uuid not null references public.student_invoices(id) on delete cascade,
  amount_allocated numeric(12,2) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.fee_discounts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  fee_structure_id uuid references public.fee_structures(id) on delete set null,
  discount_type varchar(30) not null,
  discount_value numeric(12,2) not null,
  reason text,
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.timetables (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  term_id uuid references public.terms(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  name varchar(150) not null,
  status varchar(30) not null default 'draft',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  timetable_id uuid not null references public.timetables(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  teacher_id uuid references public.teachers(id) on delete set null,
  day_of_week smallint not null,
  start_time time not null,
  end_time time not null,
  room varchar(100),
  created_at timestamptz not null default now(),
  check (day_of_week between 0 and 6),
  check (start_time < end_time)
);

create table if not exists public.school_calendar_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title varchar(255) not null,
  description text,
  event_type varchar(100),
  start_date timestamptz not null,
  end_date timestamptz,
  target_audience jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete cascade,
  section_id uuid references public.sections(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  academic_year_id uuid references public.academic_years(id) on delete set null,
  term_id uuid references public.terms(id) on delete set null,
  title varchar(255) not null,
  description text,
  attachment_url text,
  due_date timestamptz,
  total_marks numeric(7,2),
  status varchar(30) not null default 'draft',
  created_at timestamptz not null default now()
);

create table if not exists public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  submission_text text,
  attachment_url text,
  submitted_at timestamptz,
  score numeric(7,2),
  teacher_feedback text,
  graded_by uuid references public.profiles(id) on delete set null,
  graded_at timestamptz,
  status varchar(30) not null default 'submitted',
  unique (assignment_id, student_id)
);

create table if not exists public.learning_resources (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid references public.teachers(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  class_id uuid references public.classes(id) on delete set null,
  title varchar(255) not null,
  description text,
  resource_type varchar(50),
  file_url text,
  visibility varchar(30) not null default 'class',
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title varchar(255) not null,
  message text not null,
  audience varchar(50) not null default 'whole_school',
  attachment_url text,
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  status varchar(30) not null default 'published'
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  subject varchar(255),
  message_body text not null,
  attachment_url text,
  is_read boolean not null default false,
  sent_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title varchar(255),
  conversation_type varchar(50) not null default 'direct',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_participants (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  unique (conversation_id, user_id)
);

create table if not exists public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  message_body text not null,
  attachment_url text,
  message_type varchar(30) not null default 'text',
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title varchar(255) not null,
  message text not null,
  notification_type varchar(100),
  reference_type varchar(100),
  reference_id uuid,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  email_enabled boolean not null default true,
  push_enabled boolean not null default true,
  sms_enabled boolean not null default false,
  announcement_enabled boolean not null default true,
  academic_enabled boolean not null default true,
  payment_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, user_id)
);

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_name varchar(150),
  device_type varchar(30),
  push_token text,
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  name varchar(100) not null,
  slug varchar(100) not null unique,
  description text,
  price numeric(12,2) not null default 0,
  billing_cycle varchar(30) not null,
  max_students integer,
  max_teachers integer,
  max_admins integer,
  features jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.school_subscriptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  plan_id uuid references public.subscription_plans(id) on delete set null,
  status varchar(30) not null default 'trial',
  start_date timestamptz,
  end_date timestamptz,
  trial_ends_at timestamptz,
  auto_renew boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  subscription_id uuid references public.school_subscriptions(id) on delete set null,
  amount numeric(12,2) not null,
  currency varchar(10) not null default 'NGN',
  payment_provider varchar(50),
  transaction_reference varchar(150),
  payment_status varchar(30) not null default 'pending',
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  subscription_id uuid references public.school_subscriptions(id) on delete set null,
  invoice_number varchar(100) not null,
  amount numeric(12,2) not null,
  currency varchar(10) not null default 'NGN',
  due_date date,
  status varchar(30) not null default 'unpaid',
  created_at timestamptz not null default now(),
  unique (school_id, invoice_number)
);

create table if not exists public.school_usage (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid references public.academic_years(id) on delete set null,
  total_students integer not null default 0,
  total_teachers integer not null default 0,
  total_admins integer not null default 0,
  storage_used_bytes bigint not null default 0,
  last_calculated_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  id uuid primary key default gen_random_uuid(),
  setting_key varchar(150) not null unique,
  setting_value jsonb not null default '{}'::jsonb,
  description text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  action varchar(100) not null,
  table_name varchar(100) not null,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  ip_address inet,
  created_at timestamptz not null default now()
);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  submitted_by uuid references public.profiles(id) on delete set null,
  subject varchar(255) not null,
  description text not null,
  priority varchar(30) not null default 'normal',
  status varchar(30) not null default 'open',
  assigned_to uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  message text not null,
  attachment_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.school_invitations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  email varchar(255) not null,
  role varchar(50) not null,
  invitation_token_hash text not null,
  invited_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  status varchar(30) not null default 'pending',
  created_at timestamptz not null default now(),
  unique (school_id, email)
);

create table if not exists public.sync_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  device_identifier varchar(255) not null,
  device_type varchar(50),
  last_sync_at timestamptz,
  sync_status varchar(30) not null default 'active',
  created_at timestamptz not null default now(),
  unique (user_id, school_id, device_identifier)
);

create table if not exists public.sync_logs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  device_id uuid references public.sync_devices(id) on delete set null,
  operation varchar(50) not null,
  table_name varchar(100) not null,
  record_id uuid,
  sync_status varchar(30) not null,
  error_message text,
  created_at timestamptz not null default now()
);

create table if not exists public.file_uploads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  uploaded_by uuid references public.profiles(id) on delete set null,
  file_name varchar(255) not null,
  file_path text not null,
  bucket_name varchar(100) not null,
  file_type varchar(100),
  file_size bigint,
  created_at timestamptz not null default now()
);

create index if not exists school_memberships_user_status_idx on public.school_memberships (user_id, status);
create index if not exists user_role_assignments_school_user_idx on public.user_role_assignments (school_id, user_id);
create index if not exists students_school_name_idx on public.students (school_id, last_name, first_name);
create index if not exists student_enrollments_school_class_idx on public.student_enrollments (school_id, class_id, academic_year_id);
create index if not exists teachers_school_name_idx on public.teachers (school_id, last_name, first_name);
create index if not exists attendance_sessions_school_date_idx on public.attendance_sessions (school_id, attendance_date);
create index if not exists attendance_records_student_idx on public.attendance_records (school_id, student_id);
create index if not exists assessments_school_class_date_idx on public.assessments (school_id, class_id, assessment_date);
create index if not exists student_scores_school_student_idx on public.student_scores (school_id, student_id);
create index if not exists student_invoices_school_student_idx on public.student_invoices (school_id, student_id);
create index if not exists payments_school_student_idx on public.payments (school_id, student_id);
create index if not exists announcements_school_published_idx on public.announcements (school_id, published_at desc);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, is_read, created_at desc);
create index if not exists messages_school_receiver_idx on public.messages (school_id, receiver_id, sent_at desc);
create index if not exists audit_logs_school_created_idx on public.audit_logs (school_id, created_at desc);

create or replace function public.user_belongs_to_school(target_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.school_memberships membership
    where membership.school_id = target_school_id
      and membership.user_id = auth.uid()
      and lower(membership.status) = 'active'
  )
$$;

create or replace function public.school_has_active_member(target_school_id uuid, target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.school_memberships membership
    where membership.school_id = target_school_id
      and membership.user_id = target_user_id
      and lower(membership.status) = 'active'
  )
$$;

create or replace function public.user_is_school_admin(target_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.school_memberships membership
    where membership.school_id = target_school_id
      and membership.user_id = auth.uid()
      and lower(membership.status) = 'active'
      and lower(membership.role) in ('admin', 'school_admin', 'school administrator', 'school admin')
  )
$$;

create or replace function public.user_is_school_staff(target_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.school_memberships membership
    where membership.school_id = target_school_id
      and membership.user_id = auth.uid()
      and lower(membership.status) = 'active'
      and lower(membership.role) in (
        'admin', 'school_admin', 'school administrator', 'school admin',
        'teacher', 'class_teacher', 'subject_teacher'
      )
  )
$$;

create or replace function public.user_can_view_student(target_school_id uuid, target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.user_is_school_admin(target_school_id)
    or exists (
      select 1
      from public.students student
      where student.id = target_student_id
        and student.school_id = target_school_id
        and student.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.student_guardians guardian_link
      where guardian_link.school_id = target_school_id
        and guardian_link.student_id = target_student_id
        and guardian_link.guardian_user_id = auth.uid()
    )
    or exists (
      select 1
      from public.students student
      join public.student_enrollments enrollment
        on enrollment.student_id = student.id
       and enrollment.school_id = student.school_id
       and enrollment.status = 'active'
      join public.teachers teacher
        on teacher.school_id = enrollment.school_id
       and teacher.user_id = auth.uid()
      where student.id = target_student_id
        and student.school_id = target_school_id
        and (
          exists (
            select 1
            from public.teacher_class_assignments assignment
            where assignment.school_id = enrollment.school_id
              and assignment.teacher_id = teacher.id
              and assignment.class_id = enrollment.class_id
              and assignment.academic_year_id = enrollment.academic_year_id
              and (assignment.section_id is null or assignment.section_id = enrollment.section_id)
          )
          or exists (
            select 1
            from public.teacher_subject_assignments assignment
            where assignment.school_id = enrollment.school_id
              and assignment.teacher_id = teacher.id
              and assignment.class_id = enrollment.class_id
              and assignment.academic_year_id = enrollment.academic_year_id
              and (assignment.section_id is null or assignment.section_id = enrollment.section_id)
          )
        )
    )
$$;

create or replace function public.user_is_conversation_participant(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.conversation_participants participant
    where participant.conversation_id = target_conversation_id
      and participant.user_id = auth.uid()
  )
$$;

create or replace function public.create_school_for_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  new_school_id uuid;
  owner_name text;
  school_name text;
  school_slug text;
begin
  if coalesce(new.raw_user_meta_data->>'signup_type', '') <> 'school_owner' then
    return new;
  end if;

  owner_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 'School owner');
  school_name := coalesce(nullif(trim(new.raw_user_meta_data->>'school_name'), ''), 'Your school');
  school_slug := coalesce(nullif(btrim(regexp_replace(lower(school_name), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'school')
    || '-' || left(new.id::text, 8);

  insert into public.schools (name, slug, created_by)
  values (school_name, school_slug, new.id)
  returning id into new_school_id;

  insert into public.profiles (id, school_id, role, full_name, first_name, email)
  values (
    new.id,
    new_school_id,
    'admin',
    owner_name,
    nullif(split_part(owner_name, ' ', 1), ''),
    lower(new.email)
  );

  insert into public.school_memberships (school_id, user_id, role)
  values (new_school_id, new.id, 'school_admin');

  insert into public.user_role_assignments (school_id, user_id, role_id)
  select new_school_id, new.id, id
  from public.roles
  where slug = 'school_administrator';

  return new;
end;
$$;

drop policy if exists "School members can read their school" on public.schools;
create policy "School members can read their school"
  on public.schools for select to authenticated
  using (public.user_belongs_to_school(id));

drop policy if exists "School admins can update their school" on public.schools;
create policy "School admins can update their school"
  on public.schools for update to authenticated
  using (public.user_is_school_admin(id))
  with check (public.user_is_school_admin(id));

alter table public.school_memberships enable row level security;
drop policy if exists "Members can read school memberships" on public.school_memberships;
create policy "Members can read school memberships"
  on public.school_memberships for select to authenticated
  using (user_id = auth.uid() or public.user_is_school_admin(school_id));
drop policy if exists "School admins manage memberships" on public.school_memberships;
create policy "School admins manage memberships"
  on public.school_memberships for all to authenticated
  using (public.user_is_school_admin(school_id))
  with check (public.user_is_school_admin(school_id));

do $$
declare
  table_name text;
  school_tables text[] := array[
    'school_settings', 'school_documents', 'user_role_assignments', 'students',
    'student_guardians', 'guardians', 'student_documents', 'student_enrollments',
    'teachers', 'teacher_class_assignments', 'teacher_subject_assignments',
    'teacher_documents', 'academic_years', 'terms', 'classes', 'sections',
    'subjects', 'class_subjects', 'grading_systems', 'grading_scales',
    'attendance_sessions', 'attendance_records', 'attendance_corrections',
    'assessment_types', 'assessments', 'student_scores', 'report_cards',
    'report_card_subjects', 'student_promotions', 'fee_categories', 'fee_structures',
    'student_invoices', 'invoice_items', 'payments', 'payment_allocations',
    'fee_discounts', 'timetables', 'timetable_entries', 'school_calendar_events',
    'assignments', 'assignment_submissions', 'learning_resources', 'announcements',
    'messages', 'conversations', 'conversation_participants', 'conversation_messages',
    'notifications', 'notification_preferences', 'school_subscriptions',
    'subscription_payments', 'subscription_invoices', 'school_usage', 'audit_logs',
    'support_tickets', 'school_invitations', 'sync_devices', 'sync_logs', 'file_uploads'
  ];
begin
  foreach table_name in array school_tables loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists "School members read rows" on public.%I', table_name);
    execute format(
      'create policy "School members read rows" on public.%I for select to authenticated using (public.user_belongs_to_school(school_id))',
      table_name
    );
    execute format('drop policy if exists "School admins insert rows" on public.%I', table_name);
    execute format(
      'create policy "School admins insert rows" on public.%I for insert to authenticated with check (public.user_is_school_admin(school_id))',
      table_name
    );
    execute format('drop policy if exists "School admins update rows" on public.%I', table_name);
    execute format(
      'create policy "School admins update rows" on public.%I for update to authenticated using (public.user_is_school_admin(school_id)) with check (public.user_is_school_admin(school_id))',
      table_name
    );
    execute format('drop policy if exists "School admins delete rows" on public.%I', table_name);
    execute format(
      'create policy "School admins delete rows" on public.%I for delete to authenticated using (public.user_is_school_admin(school_id))',
      table_name
    );
  end loop;
end
$$;

drop policy if exists "School members read rows" on public.students;
create policy "Authorized users read student records" on public.students
  for select to authenticated
  using (public.user_can_view_student(school_id, id));

drop policy if exists "School members read rows" on public.student_guardians;
create policy "Authorized users read student guardians" on public.student_guardians
  for select to authenticated
  using (
    public.user_can_view_student(school_id, student_id)
    or guardian_user_id = auth.uid()
  );

drop policy if exists "School members read rows" on public.guardians;
create policy "Authorized users read guardian records" on public.guardians
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.student_guardians guardian_link
      where guardian_link.school_id = guardians.school_id
        and guardian_link.guardian_user_id = guardians.user_id
        and public.user_can_view_student(guardian_link.school_id, guardian_link.student_id)
    )
  );

drop policy if exists "School members read rows" on public.student_documents;
create policy "School staff read student documents" on public.student_documents
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.student_enrollments;
create policy "Authorized users read student enrollments" on public.student_enrollments
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.attendance_sessions;
create policy "School staff read attendance sessions" on public.attendance_sessions
  for select to authenticated
  using (public.user_is_school_staff(school_id));

drop policy if exists "School members read rows" on public.attendance_records;
create policy "Authorized users read attendance records" on public.attendance_records
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.student_scores;
create policy "Authorized users read student scores" on public.student_scores
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.report_cards;
create policy "Authorized users read report cards" on public.report_cards
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.report_card_subjects;
create policy "Authorized users read report card subjects" on public.report_card_subjects
  for select to authenticated
  using (
    exists (
      select 1
      from public.report_cards report_card
      where report_card.id = report_card_id
        and public.user_can_view_student(report_card.school_id, report_card.student_id)
    )
  );

drop policy if exists "School members read rows" on public.student_invoices;
create policy "Authorized users read student invoices" on public.student_invoices
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.payments;
create policy "Authorized users read payments" on public.payments
  for select to authenticated
  using (student_id is not null and public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.messages;
drop policy if exists "School admins insert rows" on public.messages;
drop policy if exists "School admins update rows" on public.messages;
drop policy if exists "School admins delete rows" on public.messages;
create policy "Message participants read messages" on public.messages
  for select to authenticated using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy "Users send messages as themselves" on public.messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.user_belongs_to_school(school_id)
    and public.school_has_active_member(school_id, receiver_id)
  );
create policy "Message recipients update messages" on public.messages
  for update to authenticated
  using (receiver_id = auth.uid()) with check (receiver_id = auth.uid());
revoke update on public.messages from authenticated;
grant update (is_read) on public.messages to authenticated;

drop policy if exists "School members read rows" on public.conversations;
drop policy if exists "School admins insert rows" on public.conversations;
drop policy if exists "School admins update rows" on public.conversations;
drop policy if exists "School admins delete rows" on public.conversations;
create policy "Conversation participants read conversations" on public.conversations
  for select to authenticated
  using (created_by = auth.uid() or public.user_is_conversation_participant(id));
create policy "School members create conversations" on public.conversations
  for insert to authenticated
  with check (created_by = auth.uid() and public.user_belongs_to_school(school_id));

drop policy if exists "School members read rows" on public.conversation_participants;
drop policy if exists "School admins insert rows" on public.conversation_participants;
drop policy if exists "School admins update rows" on public.conversation_participants;
drop policy if exists "School admins delete rows" on public.conversation_participants;
create policy "Conversation participants read participant list" on public.conversation_participants
  for select to authenticated
  using (user_id = auth.uid() or public.user_is_conversation_participant(conversation_id));
create policy "Conversation creators add participants" on public.conversation_participants
  for insert to authenticated
  with check (
    exists (
      select 1 from public.conversations conversation
      where conversation.id = conversation_id
        and conversation.created_by = auth.uid()
        and conversation.school_id = conversation_participants.school_id
        and public.school_has_active_member(conversation.school_id, user_id)
    )
  );

drop policy if exists "School members read rows" on public.conversation_messages;
drop policy if exists "School admins insert rows" on public.conversation_messages;
drop policy if exists "School admins update rows" on public.conversation_messages;
drop policy if exists "School admins delete rows" on public.conversation_messages;
create policy "Conversation participants read messages" on public.conversation_messages
  for select to authenticated
  using (public.user_is_conversation_participant(conversation_id));
create policy "Participants send conversation messages" on public.conversation_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.user_is_conversation_participant(conversation_id)
    and exists (
      select 1 from public.conversations conversation
      where conversation.id = conversation_id
        and conversation.school_id = conversation_messages.school_id
    )
  );

drop policy if exists "School members read rows" on public.notifications;
drop policy if exists "School admins insert rows" on public.notifications;
drop policy if exists "School admins update rows" on public.notifications;
drop policy if exists "School admins delete rows" on public.notifications;
create policy "Users read their notifications" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "Users update their notifications" on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.user_belongs_to_school(school_id));
revoke update on public.notifications from authenticated;
grant update (is_read, read_at) on public.notifications to authenticated;

drop policy if exists "School members read rows" on public.notification_preferences;
drop policy if exists "School admins insert rows" on public.notification_preferences;
drop policy if exists "School admins update rows" on public.notification_preferences;
drop policy if exists "School admins delete rows" on public.notification_preferences;
create policy "Users manage their notification preferences" on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.user_belongs_to_school(school_id));

drop policy if exists "School members read rows" on public.user_role_assignments;
create policy "Users read their role assignments" on public.user_role_assignments
  for select to authenticated
  using (user_id = auth.uid() or public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.school_subscriptions;
create policy "School admins read subscriptions" on public.school_subscriptions
  for select to authenticated using (public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.subscription_payments;
create policy "School admins read subscription payments" on public.subscription_payments
  for select to authenticated using (public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.subscription_invoices;
create policy "School admins read subscription invoices" on public.subscription_invoices
  for select to authenticated using (public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.school_usage;
create policy "School admins read usage" on public.school_usage
  for select to authenticated using (public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.audit_logs;
create policy "School admins read audit logs" on public.audit_logs
  for select to authenticated using (
    school_id is not null and public.user_is_school_admin(school_id)
  );

drop policy if exists "School members read rows" on public.school_invitations;
create policy "School admins read invitations" on public.school_invitations
  for select to authenticated using (public.user_is_school_admin(school_id));

drop policy if exists "School members read rows" on public.sync_devices;
create policy "Users read their sync devices" on public.sync_devices
  for select to authenticated using (user_id = auth.uid());
drop policy if exists "School admins insert rows" on public.sync_devices;
drop policy if exists "School admins update rows" on public.sync_devices;
drop policy if exists "School admins delete rows" on public.sync_devices;
create policy "Users manage their sync devices" on public.sync_devices
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.user_belongs_to_school(school_id));

drop policy if exists "School members read rows" on public.sync_logs;
create policy "Users read their sync logs" on public.sync_logs
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "School members read rows" on public.invoice_items;
create policy "Authorized users read invoice items" on public.invoice_items
  for select to authenticated using (
    exists (
      select 1 from public.student_invoices invoice
      where invoice.id = invoice_id
        and public.user_can_view_student(invoice.school_id, invoice.student_id)
    )
  );

drop policy if exists "School members read rows" on public.payment_allocations;
create policy "Authorized users read payment allocations" on public.payment_allocations
  for select to authenticated using (
    exists (
      select 1
      from public.payments payment
      where payment.id = payment_id
        and payment.student_id is not null
        and public.user_can_view_student(payment.school_id, payment.student_id)
    )
  );

drop policy if exists "School members read rows" on public.fee_discounts;
create policy "School staff read fee discounts" on public.fee_discounts
  for select to authenticated
  using (public.user_can_view_student(school_id, student_id));

drop policy if exists "School members read rows" on public.assignment_submissions;
create policy "Authorized users read assignment submissions" on public.assignment_submissions
  for select to authenticated using (
    exists (
      select 1 from public.students student
      where student.id = student_id
        and public.user_can_view_student(school_id, student.id)
    )
  );

drop policy if exists "School members read rows" on public.support_tickets;
create policy "Ticket submitters and school admins read tickets" on public.support_tickets
  for select to authenticated using (
    submitted_by = auth.uid() or public.user_is_school_admin(school_id)
  );
drop policy if exists "School admins insert rows" on public.support_tickets;
create policy "School members create their own support tickets" on public.support_tickets
  for insert to authenticated
  with check (
    submitted_by = auth.uid()
    and public.user_belongs_to_school(school_id)
  );

drop policy if exists "School members read ticket messages" on public.support_ticket_messages;
drop policy if exists "Ticket submitters add messages" on public.support_ticket_messages;
create policy "Ticket members read messages" on public.support_ticket_messages
  for select to authenticated using (
    exists (
      select 1 from public.support_tickets ticket
      where ticket.id = ticket_id
        and (ticket.submitted_by = auth.uid() or public.user_is_school_admin(ticket.school_id))
    )
  );
create policy "Ticket submitters add messages" on public.support_ticket_messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.support_tickets ticket
      where ticket.id = ticket_id
        and (ticket.submitted_by = auth.uid() or public.user_is_school_admin(ticket.school_id))
    )
  );

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.system_settings enable row level security;
alter table public.user_devices enable row level security;
alter table public.support_ticket_messages enable row level security;

drop policy if exists "Authenticated users read roles" on public.roles;
create policy "Authenticated users read roles" on public.roles
  for select to authenticated using (true);
drop policy if exists "Authenticated users read permissions" on public.permissions;
create policy "Authenticated users read permissions" on public.permissions
  for select to authenticated using (true);
drop policy if exists "Authenticated users read role permissions" on public.role_permissions;
create policy "Authenticated users read role permissions" on public.role_permissions
  for select to authenticated using (true);
drop policy if exists "Authenticated users read active plans" on public.subscription_plans;
create policy "Authenticated users read active plans" on public.subscription_plans
  for select to authenticated using (is_active);
drop policy if exists "Users manage their own devices" on public.user_devices;
create policy "Users manage their own devices" on public.user_devices
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on
  public.school_memberships, public.school_settings, public.school_documents,
  public.user_role_assignments, public.students, public.student_guardians, public.guardians,
  public.student_documents, public.student_enrollments, public.teachers,
  public.teacher_class_assignments, public.teacher_subject_assignments, public.teacher_documents,
  public.academic_years, public.terms, public.classes, public.sections, public.subjects,
  public.class_subjects, public.grading_systems, public.grading_scales,
  public.attendance_sessions, public.attendance_records, public.attendance_corrections,
  public.assessment_types, public.assessments, public.student_scores, public.report_cards,
  public.report_card_subjects, public.student_promotions, public.fee_categories,
  public.fee_structures, public.student_invoices, public.invoice_items, public.payments,
  public.payment_allocations, public.fee_discounts, public.timetables, public.timetable_entries,
  public.school_calendar_events, public.assignments, public.assignment_submissions,
  public.learning_resources, public.announcements, public.messages, public.conversations,
  public.conversation_participants, public.conversation_messages, public.notifications,
  public.notification_preferences, public.school_subscriptions, public.subscription_payments,
  public.subscription_invoices, public.school_usage, public.support_tickets,
  public.support_ticket_messages, public.school_invitations, public.sync_devices,
  public.sync_logs, public.file_uploads
to authenticated;

grant select on public.roles, public.permissions, public.role_permissions, public.subscription_plans to authenticated;
grant execute on function public.user_belongs_to_school(uuid) to authenticated;
grant execute on function public.school_has_active_member(uuid, uuid) to authenticated;
grant execute on function public.user_is_school_admin(uuid) to authenticated;
grant execute on function public.user_is_school_staff(uuid) to authenticated;
grant execute on function public.user_can_view_student(uuid, uuid) to authenticated;
grant execute on function public.user_is_conversation_participant(uuid) to authenticated;
grant update (name, slug, email, phone, address, city, state, country, logo_url, website, school_type, motto, established_year, status, updated_at)
  on public.schools to authenticated;
