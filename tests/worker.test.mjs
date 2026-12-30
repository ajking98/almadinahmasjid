import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import worker from '../auth/worker.mjs';
const data = JSON.parse(await readFile(new URL('../data/site.json', import.meta.url)));
const code = 'functional-test-code-'.repeat(3);
const env = {
  ADMIN_CODE_SHA256: createHash('sha256').update(code).digest('hex'), SESSION_SECRET: 'test-session-key-that-is-at-least-32-characters',
  GITHUB_TOKEN: 'test-fixture-only', GITHUB_REPOSITORY: 'ajking98/almadinahmasjid', GITHUB_BRANCH: 'master', ALLOWED_ORIGIN: 'https://almadinahmasjid.org',
  LOGIN_LIMITER: { limit: async () => ({ success: true }) }, GLOBAL_LOGIN_LIMITER: { limit: async () => ({ success: true }) }
};
function request(path, { method = 'GET', body, token, origin = env.ALLOWED_ORIGIN } = {}) {
  return new Request('https://admin.example' + path, { method, headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
async function login() { const response = await worker.fetch(request('/login', { method: 'POST', body: { code } }), env); assert.equal(response.status, 200); return (await response.json()).token; }

test('unconfigured services and foreign origins refuse access', async () => {
  assert.equal((await worker.fetch(request('/content'), {})).status, 403);
  assert.equal((await worker.fetch(request('/content'), { ALLOWED_ORIGIN: env.ALLOWED_ORIGIN })).status, 503);
  const response = await worker.fetch(request('/login', { method: 'POST', body: { code }, origin: 'https://other.example' }), env);
  assert.equal(response.status, 403); assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});
test('preflight only allows the configured origin and bearer headers', async () => {
  const response = await worker.fetch(request('/content', { method: 'OPTIONS' }), env);
  assert.equal(response.status, 204); assert.equal(response.headers.get('Access-Control-Allow-Origin'), env.ALLOWED_ORIGIN);
});
test('the shared code creates an expiring session without leaking the GitHub token', async () => {
  const token = await login(); assert.equal(token.includes(env.GITHUB_TOKEN), false);
  assert.equal((await worker.fetch(request('/content'), env)).status, 401);
  const response = await worker.fetch(request('/login', { method: 'POST', body: { code: 'wrong-code-that-is-at-least-24-characters' } }), env);
  assert.equal(response.status, 401);
});
test('rate limiting stops login before processing the code', async () => {
  const response = await worker.fetch(request('/login', { method: 'POST', body: { code } }), { ...env, LOGIN_LIMITER: { limit: async () => ({ success: false }) } });
  assert.equal(response.status, 429); assert.equal(response.headers.get('Retry-After'), '60');
});
test('code rotation and session expiry require another login', async () => {
  const token = await login();
  assert.equal((await worker.fetch(request('/content', { token }), { ...env, ADMIN_CODE_SHA256: 'a'.repeat(64) })).status, 401);
  const now = Date.now; Date.now = () => now() + 1801000;
  try { assert.equal((await worker.fetch(request('/content', { token }), env)).status, 401); } finally { Date.now = now; }
});
test('publishing writes only the configured content file and handles conflicts', async () => {
  const token = await login(), realFetch = globalThis.fetch; let captured;
  try {
    globalThis.fetch = async (url, options) => {
      captured = { url, options };
      if (options.method === 'GET') return Response.json({ content: Buffer.from(JSON.stringify(data)).toString('base64'), sha: 'a'.repeat(40) });
      return Response.json({ content: { sha: 'b'.repeat(40) }, commit: { html_url: 'https://github.com/example/commit' } });
    };
    const latest = await worker.fetch(request('/content', { token }), env);
    assert.equal((await latest.json()).content.title, data.title);
    assert.equal(latest.headers.get('Cache-Control'), 'no-store');
    const updated = structuredClone(data); updated.intro = 'Community update — أهلاً';
    const response = await worker.fetch(request('/content', { method: 'PUT', token, body: { content: updated, sha: 'a'.repeat(40), repository: 'other/repo' } }), env);
    assert.equal(response.status, 200);
    assert.equal(captured.url, 'https://api.github.com/repos/ajking98/almadinahmasjid/contents/data/site.json');
    const sent = JSON.parse(captured.options.body);
    assert.equal(sent.branch, 'master'); assert.equal(sent.sha, 'a'.repeat(40));
    assert.equal(JSON.parse(Buffer.from(sent.content, 'base64').toString('utf8')).intro, updated.intro);
    globalThis.fetch = async () => Response.json({}, { status: 409 });
    assert.equal((await worker.fetch(request('/content', { method: 'PUT', token, body: { content: updated, sha: 'a'.repeat(40) } }), env)).status, 409);
    const invalid = structuredClone(data); invalid.friday.iqamah = 'bad';
    assert.equal((await worker.fetch(request('/content', { method: 'PUT', token, body: { content: invalid, sha: 'a'.repeat(40) } }), env)).status, 400);
  } finally { globalThis.fetch = realFetch; }
});
