import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../server/api-core.mjs';
import { defaultConfig } from '../public/domain.js';
function memoryStore() {
  const records = new Map(); let revision = 0;
  return { records,
    async getWithMetadata(key) { return records.has(key) ? structuredClone(records.get(key)) : null; },
    async setJSON(key, data, opts) {
      if ((opts.onlyIfNew && records.has(key)) || (opts.onlyIfMatch && records.get(key)?.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = '"' + (++revision) + '"'; records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag };
    },
    async *list() { yield { blobs: [...records.keys()].filter(k => k.startsWith('entries/')).map(key => ({ key })) }; }
  };
}
const env = { APP_ACCESS_CODE: 'a-long-test-team-code', SESSION_SECRET: 'a-long-test-secret-at-least-32-characters' };
async function fixture() {
  const store = memoryStore(), handler = createHandler({ getStore: () => store, env });
  const request = (path, method = 'GET', body, cookie = '', origin = 'https://care.example') => new Request('https://care.example/api/' + path, { method, headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const login = await handler(request('session', 'POST', { code: env.APP_ACCESS_CODE }));
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return { store, handler, request, cookie };
}
test('shared API requires server setup and authenticated access', async () => {
  const noSetup = createHandler({ env: {}, getStore: () => { throw Error('should not run'); } });
  assert.equal((await noSetup(new Request('https://care.example/api/state'))).status, 503);
  const { handler, request } = await fixture();
  assert.equal((await handler(request('state'))).status, 401);
  assert.equal((await handler(request('session', 'POST', { code: 'wrong' }))).status, 401);
});
test('a short shared access code authenticates without changing the session-secret requirement', async () => {
  for (const code of ['x', 'care']) {
    const shortEnv = { APP_ACCESS_CODE: code, SESSION_SECRET: env.SESSION_SECRET };
    const handler = createHandler({ getStore: memoryStore, env: shortEnv });
    const request = new Request('https://care.example/api/session', { method: 'POST', headers: { Origin: 'https://care.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const response = await handler(request);
    assert.equal(response.status, 200); assert.ok(response.headers.get('set-cookie').includes('HttpOnly'));
  }
});
test('setup failures identify only missing or invalid settings and never echo credential values', async () => {
  const cases = [
    { config: { SESSION_SECRET: env.SESSION_SECRET }, expected: [{ key: 'APP_ACCESS_CODE', reason: 'missing or blank' }] },
    { config: { APP_ACCESS_CODE: '   ', SESSION_SECRET: env.SESSION_SECRET }, expected: [{ key: 'APP_ACCESS_CODE', reason: 'missing or blank' }] },
    { config: { APP_ACCESS_CODE: 'care' }, expected: [{ key: 'SESSION_SECRET', reason: 'missing or blank' }] },
    { config: { APP_ACCESS_CODE: 'care', SESSION_SECRET: 's'.repeat(31) }, expected: [{ key: 'SESSION_SECRET', reason: 'must contain at least 32 characters' }] }
  ];
  for (const { config, expected } of cases) {
    const handler = createHandler({ getStore: () => { throw Error('Storage must not be accessed during setup failure.'); }, env: config });
    const response = await handler(new Request('https://care.example/api/state'));
    assert.equal(response.status, 503);
    const body = await response.json(); assert.equal(body.setup, true); assert.deepEqual(body.configurationIssues, expected);
    const serialized = JSON.stringify(body);
    if (config.SESSION_SECRET) assert.ok(!serialized.includes(config.SESSION_SECRET));
    assert.ok(!body.error.includes('12+'));
  }
});
test('session cookie is protected; cross-origin mutations and forged cookies fail', async () => {
  const { handler, request, cookie } = await fixture();
  const login = await handler(request('session', 'POST', { code: env.APP_ACCESS_CODE }));
  const header = login.headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(header.includes(flag));
  assert.equal((await handler(request('config', 'PUT', {}, cookie, 'https://other.example'))).status, 403);
  assert.equal((await handler(request('state', 'GET', undefined, cookie + 'forged'))).status, 401);
});
test('new workspace starts with the four roles and no sample records', async () => {
  const { handler, request, cookie } = await fixture();
  const res = await handler(request('state', 'GET', undefined, cookie)), state = await res.json();
  assert.equal(res.status, 200); assert.equal(state.config.roles.length, 4); assert.deepEqual(state.entries, {});
});
test('configuration writes reject stale revisions', async () => {
  const { handler, request, cookie } = await fixture(), config = defaultConfig();
  const first = await handler(request('config', 'PUT', { config, revision: null }, cookie)); assert.equal(first.status, 200);
  const second = await handler(request('config', 'PUT', { config, revision: null }, cookie)); assert.equal(second.status, 409);
});
test('same-report collisions return 409; different roles save independently', async () => {
  const { handler, request, cookie } = await fixture();
  const entry = { roleId: 'marketing', cadence: 'weekly', start: '2024-01-07', values: { referrals: { value: 4 } }, notes: 'Team-level note' };
  const results = await Promise.all([handler(request('entry', 'PUT', { entry, revision: null }, cookie)), handler(request('entry', 'PUT', { entry, revision: null }, cookie))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const scheduling = { ...entry, roleId: 'scheduling', values: { billable: { value: 1000 } } };
  assert.equal((await handler(request('entry', 'PUT', { entry: scheduling, revision: null }, cookie))).status, 200);
  const loaded = await (await handler(request('state', 'GET', undefined, cookie))).json(); assert.equal(Object.keys(loaded.entries).length, 2);
});
test('editing an old report preserves its goal snapshot and ignores supplied goals', async () => {
  const { handler, request, cookie } = await fixture();
  const entry = { roleId: 'marketing', cadence: 'weekly', start: '2024-01-07', values: { referrals: { value: 4 } }, notes: '', goals: { referrals: { min: 999, max: null } } };
  const saved = await (await handler(request('entry', 'PUT', { entry }, cookie))).json(); assert.equal(saved.entry.goals.referrals.min, 4);
  const config = defaultConfig(); config.metrics.find(m => m.id === 'referrals').goal.min = 7;
  const cfg = await (await handler(request('config', 'PUT', { config }, cookie))).json();
  const updated = await (await handler(request('entry', 'PUT', { entry: { ...entry, values: { referrals: { value: 6 } } }, revision: saved.entry.revision, configRevision: cfg.revision }, cookie))).json();
  assert.equal(updated.entry.goals.referrals.min, 4); assert.equal(updated.entry.values.referrals.value, 6);
});
test('API independently rejects invalid values and source mismatches', async () => {
  const { handler, request, cookie } = await fixture();
  const entry = { roleId: 'scheduling', cadence: 'weekly', start: '2024-01-07', values: { billable: { value: -2 } }, notes: '' };
  assert.equal((await handler(request('entry', 'PUT', { entry }, cookie))).status, 400);
  const recruiting = { roleId: 'recruiting', cadence: 'monthly', start: '2024-01-01', values: { hired: { value: 16 }, sources: { sources: [{ name: 'Indeed', count: 4 }] } }, notes: '' };
  assert.equal((await handler(request('entry', 'PUT', { entry: recruiting }, cookie))).status, 400);
});
