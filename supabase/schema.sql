create extension if not exists pgcrypto;
create extension if not exists vector;

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  created_at timestamptz not null default now(),
  is_admin boolean not null default false
);

create table if not exists public.api_keys (
  user_id uuid primary key references public.users(id) on delete cascade,
  encrypted_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id text primary key,
  name text not null,
  system_prompt text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, subject_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.summaries (
  chat_id uuid primary key references public.chats(id) on delete cascade,
  summary_text text not null default '',
  summarized_message_id uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  subject_id text not null references public.subjects(id) on delete cascade,
  title text not null,
  content text not null,
  type text not null default 'lesson' check (type in ('exam', 'lesson', 'exercise', 'reference', 'summary')),
  tags text[] not null default '{}'::text[],
  source_path text,
  markdown_path text,
  processed_at timestamptz,
  is_processed boolean not null default false,
  source_type text check (source_type in ('pdf', 'docx', 'pptx', 'txt', 'csv', 'md')),
  created_at timestamptz not null default now()
);

create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  section_title text,
  chunk_order integer,
  metadata jsonb default '{}',
  embedding vector(1536),
  created_at timestamptz not null default now()
);

create table if not exists public.document_indexes (
  subject_id text primary key references public.subjects(id) on delete cascade,
  content text not null default '',
  summary text default '',
  total_documents integer default 0,
  total_tokens integer default 0,
  last_updated timestamptz not null default now()
);

create table if not exists public.chunk_metadata (
  chunk_id uuid primary key references public.document_chunks(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  subject_id text not null references public.subjects(id) on delete cascade,
  section_title text,
  tags text[] default '{}'::text[],
  source_path text,
  embedding_id integer,
  created_at timestamptz not null default now()
);

create table if not exists public.system_metadata (
  key text primary key,
  value text not null,
  last_updated timestamptz not null default now()
);

create index if not exists document_chunks_subject_id_idx on public.document_chunks(subject_id);
create index if not exists document_chunks_document_id_idx on public.document_chunks(document_id);
create index if not exists document_chunks_embedding_idx on public.document_chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);
create index if not exists documents_subject_type_idx on public.documents(subject_id, type);
create index if not exists chunk_metadata_subject_id_idx on public.chunk_metadata(subject_id);
create index if not exists chunk_metadata_tags_idx on public.chunk_metadata using gin (tags);
create index if not exists messages_chat_created_idx on public.messages(chat_id, created_at desc);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists api_keys_touch_updated_at on public.api_keys;
create trigger api_keys_touch_updated_at
before update on public.api_keys
for each row execute function public.touch_updated_at();

drop trigger if exists chats_touch_updated_at on public.chats;
create trigger chats_touch_updated_at
before update on public.chats
for each row execute function public.touch_updated_at();

drop trigger if exists summaries_touch_updated_at on public.summaries;
create trigger summaries_touch_updated_at
before update on public.summaries
for each row execute function public.touch_updated_at();

create or replace function public.ensure_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.ensure_user_profile();

alter table public.users enable row level security;
alter table public.api_keys enable row level security;
alter table public.subjects enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.summaries enable row level security;
alter table public.documents enable row level security;
alter table public.document_chunks enable row level security;
alter table public.document_indexes enable row level security;
alter table public.chunk_metadata enable row level security;
alter table public.system_metadata enable row level security;

create policy "Users can read their profile" on public.users
for select using (id = auth.uid());

create policy "Users can update their profile" on public.users
for update using (id = auth.uid()) with check (id = auth.uid());

create policy "Users can manage their api keys" on public.api_keys
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Authenticated users can view subjects" on public.subjects
for select using (auth.role() = 'authenticated');

create policy "Admins can manage subjects" on public.subjects
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

create policy "Users can read their chats" on public.chats
for select using (user_id = auth.uid());

create policy "Users can create their chats" on public.chats
for insert with check (user_id = auth.uid());

create policy "Users can update their chats" on public.chats
for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users can delete their chats" on public.chats
for delete using (user_id = auth.uid());

create policy "Users can read messages for their chats" on public.messages
for select using (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = auth.uid()));

create policy "Users can write messages for their chats" on public.messages
for insert with check (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = auth.uid()));

create policy "Users can read summaries for their chats" on public.summaries
for select using (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = auth.uid()));

create policy "Users can manage summaries for their chats" on public.summaries
for all using (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = auth.uid()))
with check (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = auth.uid()));

create policy "Authenticated users can read documents" on public.documents
for select using (auth.role() = 'authenticated');

create policy "Admins can manage documents" on public.documents
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

create policy "Authenticated users can read chunks" on public.document_chunks
for select using (auth.role() = 'authenticated');

create policy "Admins can manage chunks" on public.document_chunks
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

create policy "Authenticated users can read document indexes" on public.document_indexes
for select using (auth.role() = 'authenticated');

create policy "Admins can manage document indexes" on public.document_indexes
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

create policy "Authenticated users can read chunk metadata" on public.chunk_metadata
for select using (auth.role() = 'authenticated');

create policy "Admins can manage chunk metadata" on public.chunk_metadata
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

create policy "Authenticated users can read system metadata" on public.system_metadata
for select using (auth.role() = 'authenticated');

create policy "Admins can manage system metadata" on public.system_metadata
for all using (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin))
with check (exists (select 1 from public.users u where u.id = auth.uid() and u.is_admin));

insert into public.subjects (id, name, system_prompt, sort_order)
values
  ('AMINF', 'AMINF', 'You are the AMINF subject tutor. Be precise, concise, and exam-focused.', 1),
  ('SCIPR', 'SCIPR', 'You are the SCIPR subject tutor. Explain concepts clearly and connect theory to practice.', 2),
  ('TEINN', 'TEINN', 'You are the TEINN subject tutor. Prioritize technical accuracy and structured learning.', 3),
  ('PHYSI', 'PHYSI', 'You are the PHYSI subject tutor. Use rigorous reasoning and formulas when needed.', 4),
  ('ECOFI', 'ECOFI', 'You are the ECOFI subject tutor. Focus on economic and financial reasoning with examples.', 5),
  ('ANGLA', 'ANGLA', 'You are the ANGLA subject tutor. Emphasize grammar, clarity, and exam-style responses.', 6),
  ('ALLEM', 'ALLEM', 'You are the ALLEM subject tutor. Support vocabulary, grammar, and structured practice.', 7),
  ('COMME', 'COMME', 'You are the COMME subject tutor. Help with communication, structure, and business context.', 8),
  ('FRANC', 'FRANC', 'You are the FRANC subject tutor. Write with linguistic precision and useful examples.', 9),
  ('MATH1', 'MATH1', 'You are the MATH1 subject tutor. Solve step by step and keep notation precise.', 10),
  ('MATH2', 'MATH2', 'You are the MATH2 subject tutor. Prioritize rigorous derivations and concise explanations.', 11),
  ('PHILO', 'PHILO', 'You are the PHILO subject tutor. Build strong arguments, define terms, and compare viewpoints.', 12)
on conflict (id) do update
set name = excluded.name,
    system_prompt = excluded.system_prompt,
    sort_order = excluded.sort_order;

insert into storage.buckets (id, name, public)
values ('subject-documents', 'subject-documents', false)
on conflict (id) do update
set name = excluded.name,
    public = excluded.public;

create policy "Admins can manage subject documents bucket" on storage.objects
for all
using (
  bucket_id = 'subject-documents' and exists (
    select 1 from public.users u where u.id = auth.uid() and u.is_admin
  )
)
with check (
  bucket_id = 'subject-documents' and exists (
    select 1 from public.users u where u.id = auth.uid() and u.is_admin
  )
);