-- Local data only: `supabase start` and `supabase db reset` load this file.
-- One user who can sign in: demo@example.com / demo-password
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
) values (
  '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000d3e0',
  'authenticated', 'authenticated', 'demo@example.com',
  extensions.crypt('demo-password', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', ''
);

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
) values (
  gen_random_uuid(), '00000000-0000-0000-0000-00000000d3e0',
  '00000000-0000-0000-0000-00000000d3e0', 'email',
  '{"sub":"00000000-0000-0000-0000-00000000d3e0","email":"demo@example.com"}',
  now(), now(), now()
);

insert into public.notes (user_id, body)
values ('00000000-0000-0000-0000-00000000d3e0', 'A note from supabase/seed.sql');
