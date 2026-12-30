// What a user can do through the real API: auth, grants and policies together.
// Needs a running stack. Run with `pnpm test:supabase`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, test } from 'node:test';

const { API_URL, PUBLISHABLE_KEY, SECRET_KEY } = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }),
);

const api = async (path, { key = PUBLISHABLE_KEY, token, method = 'GET', body } = {}) => {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      apikey: key,
      prefer: 'return=representation',
      // Storage refuses this header on a request without a body.
      ...(body && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

// Only the secret key can make and delete users directly.
const users = [];
after(async () => {
  for (const id of users) {
    await api(`/auth/v1/admin/users/${id}`, { key: SECRET_KEY, method: 'DELETE' });
  }
});
const signedInUser = async () => {
  const login = { email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() };
  const created = await api('/auth/v1/admin/users', {
    key: SECRET_KEY,
    method: 'POST',
    body: { ...login, email_confirm: true },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  users.push(created.body.id);
  const session = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: login });
  assert.equal(session.status, 200, JSON.stringify(session.body));
  return { id: created.body.id, token: session.body.access_token };
};

test('a user reads their own notes, and nobody else does', async () => {
  const a = await signedInUser();
  const b = await signedInUser();
  const added = await api('/rest/v1/notes', { ...a, method: 'POST', body: { body: 'from A' } });
  assert.equal(added.status, 201, JSON.stringify(added.body));

  const read = '/rest/v1/notes?select=body';
  assert.deepEqual((await api(read, a)).body, [{ body: 'from A' }]);
  assert.deepEqual((await api(read, b)).body, []);

  const visitor = await api(read);
  assert.equal(visitor.status, 401);
  assert.equal(visitor.body.code, '42501');
});

test('a user adds and reads files only in their own folder', async () => {
  const a = await signedInUser();
  const b = await signedInUser();
  const file = `/storage/v1/object/attachments/${a.id}/note.json`;
  const content = { text: 'from A' };

  // Storage answers 400 for every refusal, so check the reason.
  const refused = await api(file, { ...b, method: 'POST', body: content });
  assert.equal(refused.body.code, 'AccessDenied');
  assert.equal((await api(file, { ...a, method: 'POST', body: content })).status, 200);
  assert.deepEqual((await api(file, a)).body, content);
  assert.equal((await api(file, b)).body.code, 'NoSuchKey');
  assert.equal((await api(file, { ...a, method: 'DELETE' })).status, 200);
});
