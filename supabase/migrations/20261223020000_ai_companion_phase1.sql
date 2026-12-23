create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New learning conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, school_id, student_id)
);

create index if not exists ai_conversations_student_updated_idx
  on public.ai_conversations (school_id, student_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  school_id uuid not null,
  student_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (length(content) between 1 and 8000),
  created_at timestamptz not null default now(),
  foreign key (conversation_id, school_id, student_id)
    references public.ai_conversations (id, school_id, student_id) on delete cascade
);

create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at);

create table if not exists public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  input_characters integer not null default 0 check (input_characters >= 0),
  output_characters integer not null default 0 check (output_characters >= 0),
  status text not null check (status in ('started', 'completed', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_logs_student_created_idx
  on public.ai_usage_logs (school_id, student_id, created_at desc);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage_logs enable row level security;

revoke all on public.ai_conversations, public.ai_messages, public.ai_usage_logs from public, anon, authenticated;
grant select on public.ai_conversations, public.ai_messages to authenticated;

drop policy if exists "Students can read their AI conversations" on public.ai_conversations;
create policy "Students can read their AI conversations"
  on public.ai_conversations for select to authenticated
  using (
    student_id = auth.uid()
    and school_id = public.current_school_id()
    and public.current_school_role() = 'student'
  );

drop policy if exists "Students can read their AI messages" on public.ai_messages;
create policy "Students can read their AI messages"
  on public.ai_messages for select to authenticated
  using (
    student_id = auth.uid()
    and school_id = public.current_school_id()
    and public.current_school_role() = 'student'
    and exists (
      select 1
      from public.ai_conversations conversation
      where conversation.id = ai_messages.conversation_id
        and conversation.school_id = ai_messages.school_id
        and conversation.student_id = auth.uid()
    )
  );
