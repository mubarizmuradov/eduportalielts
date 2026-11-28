import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./api.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
}).outputText;
const load = (suffix) =>
  import('data:text/javascript;base64,' + Buffer.from(compiled + '\n//' + suffix).toString('base64'));
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

test('protected security requests refresh once and retry after access-token expiry', async (context) => {
  const { api } = await load('security');
  const calls = [];
  context.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    if (url === '/api/auth/refresh') return json({ ok: true });
    return calls.filter((value) => value === url).length === 1 ? json({}, 401) : json({ sessions: [] });
  });
  assert.deepEqual(await api('/auth/sessions'), { sessions: [] });
  assert.deepEqual(calls, ['/api/auth/sessions', '/api/auth/refresh', '/api/auth/sessions']);
});

test('invalid login credentials do not trigger refresh or retry', async (context) => {
  const { api, ApiError } = await load('login');
  const calls = [];
  context.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    return json({ error: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }, 401);
  });
  await assert.rejects(
    api('/auth/login', { body: { email: 'test@example.com', password: 'wrong' } }),
    (error) => error instanceof ApiError && error.code === 'INVALID_CREDENTIALS',
  );
  assert.deepEqual(calls, ['/api/auth/login']);
});

test('concurrent requests share the same in-flight refresh', async (context) => {
  const { api } = await load('concurrent');
  const attempts = new Map();
  let refreshes = 0;
  context.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/api/auth/refresh') {
      refreshes++;
      await new Promise((resolve) => setImmediate(resolve));
      return json({ ok: true });
    }
    const count = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, count);
    return count === 1 ? json({}, 401) : json({ ok: true });
  });
  await Promise.all([api('/auth/sessions'), api('/auth/2fa/2fa-status')]);
  assert.equal(refreshes, 1);
  assert.equal(attempts.get('/api/auth/sessions'), 2);
  assert.equal(attempts.get('/api/auth/2fa/2fa-status'), 2);
});
