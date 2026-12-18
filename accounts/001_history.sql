-- Apply once in the project's Supabase SQL editor.
create table public.branchline_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  repo text not null check (char_length(repo) between 1 and 160),
  question text not null check (char_length(question) between 1 and 1000),
  answer text not null check (char_length(answer) between 1 and 65536),
  provider text not null check (provider in ('graph','groq','ollama'))
);
create index branchline_chats_history on public.branchline_chats(user_id, created_at desc, id desc);
alter table public.branchline_chats enable row level security;
revoke all on public.branchline_chats from public, anon, authenticated;
grant select, delete on public.branchline_chats to authenticated;
grant insert (repo,question,answer,provider) on public.branchline_chats to authenticated;

create policy "Read own history" on public.branchline_chats
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Save own answers" on public.branchline_chats
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Remove own answers" on public.branchline_chats
  for delete to authenticated using ((select auth.uid()) = user_id);
