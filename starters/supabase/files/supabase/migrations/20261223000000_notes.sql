-- Example table: each user reads and changes only their own rows.
create table public.notes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index notes_user_id_idx on public.notes (user_id);

-- The grant opens the table to signed-in users. The policy selects the rows.
-- A new table needs both.
alter table public.notes enable row level security;
grant select, insert, update, delete on public.notes to authenticated;

create policy "Users manage their own notes" on public.notes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The bucket is in config.toml. Each user has one folder, named with their id.
create policy "Users manage their own attachments" on storage.objects
  for all to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
