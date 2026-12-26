create table if not exists public.branchline_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  repo text not null check (char_length(repo) between 1 and 160),
  question text not null check (char_length(question) between 1 and 1000),
  answer text not null check (char_length(answer) between 1 and 65536),
  provider text not null check (provider in ('graph','groq','ollama'))
);
create index if not exists branchline_chats_history on public.branchline_chats(user_id, created_at desc, id desc);
