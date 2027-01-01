import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWeeklyTerminations, calculateUnbillableOvertime, defaultConfig, upgradeConfig, validateEntry, overtimeSources } from '../public/domain.js';
import { getTerminationDefaults, terminationCacheKey } from '../server/axiscare.mjs';
import { createHandler } from '../server/api-core.mjs';
const start = '2024-04-07';
const env = { APP_ACCESS_CODE: 'short', SESSION_SECRET: 'session-secret-with-at-least-32-characters', AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'fixture-not-live-token' };
const caregiver = (id, terminationDate, extra = {}) => ({ id, terminationDate, status: { label: 'Inactive' }, ...extra });
const response = (rows, nextPage = null) => new Response(JSON.stringify({ success: true, errors: [], results: { caregivers: rows, nextPage } }));
function memoryStore() {
  const records = new Map(); let sequence = 0;
  return { records, async getWithMetadata(key) { return records.get(key) ?? null; }, async setJSON(key, data, options = {}) { const old = records.get(key); if (options.onlyIfNew && old || options.onlyIfMatch && old?.etag !== options.onlyIfMatch) return { modified: false }; const etag = String(++sequence); records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag }; } };
}
const report = (inputs = { payrollHours: 35.5, billableHours: 8 }) => ({ roleId: 'scheduling', cadence: 'weekly', start, values: { terminations: { value: 2 }, overtime: { value: 27.5 } }, notes: '', overtimeInputs: inputs });
test('weekly terminations use inclusive formal dates and unique IDs, independent of status, DNR, hire dates and schedules', () => {
  const rows = [caregiver(1, start, { classCodes: ['DNR'], hireDate: null }), caregiver(2, '2024-04-13', { status: { label: 'Active' } }), caregiver(2, '2024-04-13', { status: { label: 'Terminated' } }), caregiver(3, '2024-04-06'), caregiver(4, '2024-04-14'), caregiver(5, null), caregiver(6, '', { classCodes: ['DNR'] })];
  const r = calculateWeeklyTerminations(rows, start);
  assert.equal(r.metrics.terminations.value, 2); assert.equal(r.metrics.terminations.blocked, false); assert.equal(r.issues.duplicateRows, 1);
  assert.equal(calculateWeeklyTerminations([], start).metrics.terminations.value, 0);
  assert.equal(calculateWeeklyTerminations([caregiver(1, '2023-12-31'), caregiver(2, '2024-01-06')], '2023-12-31').metrics.terminations.value, 2);
});
test('unverifiable termination dates block defaults rather than returning an apparently complete count', () => {
  for (const rows of [[caregiver(1, '2024-02-30')], [caregiver(1, null, { status: { label: 'Terminated' } })], [caregiver('', start)], [caregiver(1, start), caregiver(1, '2024-04-08')]]) {
    const r = calculateWeeklyTerminations(rows, start); assert.equal(r.metrics.terminations.blocked, true); assert.ok(r.metrics.terminations.reasons.length);
  }
});
test('termination defaults read every unfiltered caregiver page and cache aggregates without names, IDs or credentials', async () => {
  const store = memoryStore(), calls = [];
  const args = { store, env, start, fetchImpl: async (url, options) => { calls.push({ url, options }); return calls.length % 2 ? response([caregiver(1, start, { firstName: 'PRIVATE_NAME' })], '/api/caregivers?limit=100&startAfterId=1') : response([caregiver(2, '2024-04-13', { classes: [{ code: 'DNR' }] })]); } };
  const result = await getTerminationDefaults(args); assert.equal(result.metrics.terminations.value, 2); assert.equal(result.cached, false);
  assert.equal((await getTerminationDefaults(args)).cached, true); assert.equal(calls.length, 2);
  await getTerminationDefaults({ ...args, refresh: true }); assert.equal(calls.length, 4);
  for (const c of calls) { assert.equal(new URL(c.url).pathname, '/api/caregivers'); assert.ok(!new URL(c.url).searchParams.has('statuses')); assert.equal(c.options.headers['X-AxisCare-Api-Version'], '2026-02-06'); }
  const saved = JSON.stringify([...store.records]);
  for (const privateValue of ['PRIVATE_NAME', 'terminationDate', 'classCodes', '"id":', env.AXISCARE_API_TOKEN]) assert.ok(!saved.includes(privateValue));
  const key = terminationCacheKey(env, start); store.records.get(key).data.calculatedAt = '2000-01-01T00:00:00Z';
  await getTerminationDefaults(args); assert.equal(calls.length, 6);
});
test('termination defaults reject incomplete pagination and invalid periods, with optional credentials', async () => {
  const store = memoryStore(); let calls = 0;
  await assert.rejects(getTerminationDefaults({ store, env, start, fetchImpl: async () => { calls++; return calls === 1 ? response([caregiver(1, start)], '/api/caregivers?startAfterId=1') : new Response('{}', { status: 502 }); } }), /complete result/);
  assert.equal(store.records.size, 0);
  for (const invalid of ['2024-04-08', '2024-02-30', '2099-01-04']) await assert.rejects(getTerminationDefaults({ store, env, start: invalid }), /completed Sunday/);
  assert.equal((await getTerminationDefaults({ store, env: {}, start })).configured, false);
});
test('overtime subtracts billable from payroll, floors at zero, and never accepts invalid report totals', () => {
  assert.equal(calculateUnbillableOvertime(35.5, 8), 27.5); assert.equal(calculateUnbillableOvertime(8, 35.5), 0);
  assert.equal(calculateUnbillableOvertime(0, 0), 0); assert.equal(calculateUnbillableOvertime(0.3, 0.1), 0.2);
  for (const invalid of [-1, NaN, Infinity, '10', null, 10000001]) assert.throws(() => calculateUnbillableOvertime(invalid, 0), /Overtime/);
});
test('server validation confines optional overtime inputs to weekly Scheduler reports and labels entered totals honestly', () => {
  const config = defaultConfig(); assert.doesNotThrow(() => validateEntry(report(), config, '2024-05-01'));
  for (const inputs of [{ payrollHours: 4 }, { payrollHours: 4, billableHours: 1, secret: 'x' }, [], 'x', { payrollHours: '4', billableHours: 1 }]) assert.throws(() => validateEntry(report(inputs), config, '2024-05-01'), /overtime|Overtime/);
  assert.throws(() => validateEntry({ ...report(), roleId: 'recruiting' }, config, '2024-05-01'), /overtime/);
  assert.throws(() => validateEntry({ ...report(), cadence: 'monthly', start: '2024-04-01' }, config, '2024-05-01'), /overtime/);
  assert.equal(overtimeSources(report().values, report().overtimeInputs).overtime.source, 'Entered overtime report totals');
  assert.equal(overtimeSources({ overtime: { value: 30 } }, report().overtimeInputs).overtime.source, 'Manual entry');
  assert.equal(overtimeSources(report().values).overtime.source, 'Manual entry');
});
test('authenticated termination endpoint and report saves preserve manual overrides, overtime components and goal snapshots', async () => {
  const store = memoryStore(); let calls = 0;
  const handler = createHandler({ getStore: () => store, env, fetchImpl: async url => { calls++; assert.equal(new URL(url).pathname, '/api/caregivers'); return response([caregiver(1, start), caregiver(2, '2024-04-13')]); } });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await handler(req('terminations?start=' + start))).status, 401); assert.equal(calls, 0);
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  assert.equal((await handler(req('terminations?start=' + start, 'GET', undefined, cookie))).status, 200);
  assert.equal((await handler(req('terminations', 'POST', { start }, cookie))).status, 200); assert.equal(calls, 2);
  const entry = { ...report(), goals: { overtime: { min: 999 } }, retentionSources: { overtime: { source: 'AxisCare' } } };
  const firstResponse = await handler(req('entry', 'PUT', { entry }, cookie)); assert.equal(firstResponse.status, 200);
  const first = (await firstResponse.json()).entry;
  assert.equal(first.retentionSources.terminations.source, 'AxisCare'); assert.equal(first.retentionSources.overtime.source, 'Entered overtime report totals'); assert.equal(first.goals.overtime.max, 40);
  assert.deepEqual(first.overtimeInputs, entry.overtimeInputs);
  const second = (await (await handler(req('entry', 'PUT', { entry: { ...entry, values: { terminations: { value: 0 }, overtime: { value: 30 } } }, revision: first.revision }, cookie))).json()).entry;
  assert.equal(second.retentionSources.terminations.source, 'Manual entry'); assert.equal(second.retentionSources.overtime.source, 'Manual entry'); assert.equal(second.goals.overtime.max, 40);
  const bad = await handler(req('entry', 'PUT', { entry: { ...report(), overtimeInputs: { payrollHours: -2, billableHours: 0 } }, revision: second.revision }, cookie)); assert.equal(bad.status, 400);
});
test('configuration upgrades preserve custom goals and descriptions while explaining new defaults', () => {
  const config = defaultConfig(); config.metrics.find(m => m.id === 'terminations').description = ''; config.metrics.find(m => m.id === 'overtime').goal.max = 25;
  const upgraded = upgradeConfig(config); assert.match(upgraded.metrics.find(m => m.id === 'terminations').description, /formal termination/); assert.equal(upgraded.metrics.find(m => m.id === 'overtime').goal.max, 25);
  config.metrics.find(m => m.id === 'terminations').description = 'Custom local notes'; assert.equal(upgradeConfig(config).metrics.find(m => m.id === 'terminations').description, 'Custom local notes');
});
