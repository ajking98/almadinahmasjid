// Cloudflare Worker: shared-code login and a narrowly scoped GitHub publishing API.
// Secrets stay in Worker bindings. The public site never receives the GitHub token.
import model from '../cms-model.js';

const encoder = new TextEncoder();
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/json' };
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function decode(value) { return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0)); }
async function key(env) { return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
async function session(env) {
  const payload = base64url(encoder.encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 1800, nonce: crypto.randomUUID() })));
  const signature = await crypto.subtle.sign('HMAC', await key(env), encoder.encode(payload + '.' + env.ADMIN_CODE_SHA256));
  return payload + '.' + base64url(signature);
}
async function authorized(request, env) {
  try {
    const token = request.headers.get('Authorization') || '';
    if (!token.startsWith('Bearer ') || token.length > 2048) return false;
    const parts = token.slice(7).split('.'); if (parts.length !== 2) return false;
    if (!await crypto.subtle.verify('HMAC', await key(env), decode(parts[1]), encoder.encode(parts[0] + '.' + env.ADMIN_CODE_SHA256))) return false;
    const payload = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const now = Math.floor(Date.now() / 1000);
    return Number.isInteger(payload.exp) && payload.exp > now && payload.exp <= now + 1800;
  } catch { return false; }
}
async function readJSON(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw Error('Use a JSON request.');
  if (Number(request.headers.get('Content-Length')) > 200000) throw Error('This update is too large. Keep images as links.');
  // Bound streaming input as well; Content-Length is optional and not trusted.
  const reader = request.body?.getReader(); if (!reader) throw Error('Missing request body.');
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length;
    if (size > 200000) { await reader.cancel(); throw Error('This update is too large. Keep images as links.'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  chunks.forEach(chunk => { bytes.set(chunk, offset); offset += chunk.length; });
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw Error('Invalid JSON request.'); }
}
function configured(env) {
  return /^[a-f0-9]{64}$/.test(env.ADMIN_CODE_SHA256 || '') && env.SESSION_SECRET?.length >= 32 && env.GITHUB_TOKEN && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || '') && env.GITHUB_BRANCH && env.ALLOWED_ORIGIN && env.LOGIN_LIMITER && env.GLOBAL_LOGIN_LIMITER;
}
async function github(env, method = 'GET', body) {
  const url = 'https://api.github.com/repos/' + env.GITHUB_REPOSITORY + '/contents/data/site.json' + (method === 'GET' ? '?ref=' + encodeURIComponent(env.GITHUB_BRANCH) : '');
  return fetch(url, { method, headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Al-Madinah-Website-Manager', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = origin && origin === env.ALLOWED_ORIGIN;
    const reply = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...headers, ...(allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}), ...extra } });
    if (!allowed) return reply({ error: 'This origin is not allowed.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600' } });
    if (!configured(env)) return reply({ error: 'Admin sign-in is not configured yet. Ask the website maintainer to finish the setup guide.' }, 503);
    const path = new URL(request.url).pathname;
    try {
      if (path === '/login' && request.method === 'POST') {
        const ip = request.headers.get('CF-Connecting-IP');
        if (!ip) return reply({ error: 'The sign-in service must run behind Cloudflare.' }, 503);
        const limits = await Promise.all([env.LOGIN_LIMITER.limit({ key: ip }), env.GLOBAL_LOGIN_LIMITER.limit({ key: 'all-admin-logins' })]);
        if (limits.some(limit => !limit.success)) return reply({ error: 'Too many sign-in attempts. Please wait a minute before trying again.' }, 429, { 'Retry-After': '60' });
        const { code } = await readJSON(request);
        if (typeof code !== 'string' || code.length < 24 || code.length > 256) return reply({ error: 'The access code was not recognized.' }, 401);
        const actual = hex(await crypto.subtle.digest('SHA-256', encoder.encode(code)));
        // Both strings have a fixed length; compare every position.
        let difference = 0;
        for (let i = 0; i < 64; i++) difference |= actual.charCodeAt(i) ^ env.ADMIN_CODE_SHA256.charCodeAt(i);
        if (difference) return reply({ error: 'The access code was not recognized.' }, 401);
        return reply({ token: await session(env), expiresIn: 1800 });
      }
      if (path !== '/content' || !['GET', 'PUT'].includes(request.method)) return reply({ error: 'Not found.' }, 404);
      if (!await authorized(request, env)) return reply({ error: 'Enter the admin access code to continue.' }, 401);
      if (request.method === 'GET') {
        const response = await github(env);
        if (!response.ok) return reply({ error: 'Could not load the website from GitHub. Check the repository, branch, and token permissions in the setup.' }, 502);
        const file = await response.json();
        const content = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), char => char.charCodeAt(0))));
        return reply({ content: model.validate(content), sha: file.sha });
      }
      const body = await readJSON(request);
      if (!/^[a-f0-9]{40}$/.test(body.sha || '')) return reply({ error: 'Reload the editor before publishing.' }, 400);
      try { model.validate(body.content); } catch (error) { return reply({ error: error.message }, 400); }
      const json = encoder.encode(JSON.stringify(body.content, null, 2) + '\n');
      // Encode in chunks so large content does not exhaust the function argument stack.
      let binary = ''; for (let i = 0; i < json.length; i += 8192) binary += String.fromCharCode(...json.subarray(i, i + 8192));
      const response = await github(env, 'PUT', { message: 'Update website content and prayer times', content: btoa(binary), sha: body.sha, branch: env.GITHUB_BRANCH });
      if ([409, 422].includes(response.status)) return reply({ error: 'The website changed since you opened the editor. Download your backup, reload, and apply your changes to the latest version.' }, 409);
      if (!response.ok) return reply({ error: 'GitHub did not accept the update. Check that the service token can write to the publishing branch. Your edits are still in this tab.' }, 502);
      const result = await response.json();
      return reply({ sha: result.content.sha, commitUrl: result.commit.html_url });
    } catch {
      // Never return upstream bodies or exception details that might contain secrets.
      return reply({ error: 'The request could not be completed. Check the fields and try again. Your edits are still in this tab.' }, 400);
    }
  }
};
