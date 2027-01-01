-- Row level security. Run with `pnpm supabase test db`. The transaction rolls
-- back, so it does not change development data.
begin;
select plan(9);

-- For every table, also the ones you add later.
select is_empty(
  $$ select relname from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity $$,
  'every table in public has row level security'
);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.invalid'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.invalid');

-- User A
set local role authenticated;
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select lives_ok($$ insert into public.notes (body) values ('from A') $$, 'A adds a note');
select results_eq($$ select body from public.notes $$, array['from A'], 'A sees only their own note');
select lives_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('attachments', '00000000-0000-0000-0000-0000000000a1/a.txt') $$,
  'A adds a file to their own folder'
);

-- User B
set local request.jwt.claims to '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is_empty($$ select 1 from public.notes $$, 'B does not see the note of A');
select is_empty($$ update public.notes set body = 'x' returning 1 $$, 'B does not change the note of A');
select throws_ok(
  $$ insert into public.notes (user_id, body)
     values ('00000000-0000-0000-0000-0000000000a1', 'from B') $$,
  '42501', null, 'B does not add a note for A'
);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name)
     values ('attachments', '00000000-0000-0000-0000-0000000000a1/b.txt') $$,
  '42501', null, 'B does not add a file to the folder of A'
);

-- Not signed in
set local role anon;
select throws_ok($$ select 1 from public.notes $$, '42501', null, 'a visitor has no access');

select * from finish();
rollback;
