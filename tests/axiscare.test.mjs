import test from 'node:test';
import assert from 'node:assert/strict';
import { getRetentionDefaults, fetchCaregivers, retentionCacheKey, getHiringDefaults, hiringCacheKey } from '../server/axiscare.mjs';
import { createHandler } from '../server/api-core.mjs';
const env = { APP_ACCESS_CODE: 'a-long-test-team-code', SESSION_SECRET: 'a-long-test-secret-at-least-32-characters', AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'test-token-not-a-real-secret' };
const row = { id: 1, classes: [], hireDate: '2024-01-16', terminationDate: null, status: { active: false, label: 'Inactive' }, referredBy: { name: 'Indeed', type: 'Recruitment channel' }, firstName: 'DO_NOT_STORE_THIS_NAME' };
const response = (rows, nextPage = null) => new Response(JSON.stringify({ success: true, results: { caregivers: rows, nextPage }, errors: [] }), { status: 200 });
function memoryStore() {
  const records = new Map(); let sequence = 0;
  return { records,
    async getWithMetadata(k) { return records.get(k) ?? null; },
    async setJSON(k, data, options = {}) { const old = records.get(k); if ((options.onlyIfNew && old) || (options.onlyIfMatch && old?.etag !== options.onlyIfMatch)) return { modified: false }; const etag = String(++sequence); records.set(k, { data: structuredClone(data), etag }); return { modified: true, etag }; },
    async *list() { yield { blobs: [...records.keys()].filter(k => k.startsWith('entries/')).map(key => ({ key })) }; }
  };
}
test('AxisCare reads every page without a status filter and immediately strips unrelated fields', async () => {
  const calls = [];
  const rows = await fetchCaregivers(env, async (url, options) => { calls.push({ url, options }); return calls.length === 1 ? response([row], '/api/caregivers?limit=100&startAfterId=1') : response([{ ...row, id: 2 }]); });
  assert.equal(rows.length, 2); assert.equal(calls.length, 2);
  assert.ok(!calls[0].url.includes('statuses')); assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer ' + env.AXISCARE_API_TOKEN);
  assert.equal(rows[0].firstName, undefined); assert.equal(rows[0].status.active, undefined);
  assert.deepEqual(rows[0].referredBy, { name: 'Indeed', type: 'Recruitment channel' });
  assert.deepEqual(rows[0].classCodes, []); assert.equal(rows[0].classes, undefined);
});
test('untrusted pagination can never forward the token to another host', async () => {
  let calls = 0;
  await assert.rejects(fetchCaregivers(env, async () => { calls++; return response([row], 'https://other.example/api/caregivers'); }), /unexpected pagination/);
  assert.equal(calls, 1);
});
test('partial, failed, and repeating responses cannot become apparently complete defaults', async () => {
  await assert.rejects(fetchCaregivers(env, async () => new Response('{}', { status: 207 })), /complete result/);
  await assert.rejects(fetchCaregivers(env, async () => response([row], '/api/caregivers?limit=100')), /repeated/);
  await assert.rejects(fetchCaregivers(env, async () => new Response(JSON.stringify({ success: true, results: { caregivers: [row] } }), { status: 200 })), /pagination was incomplete/);
});
test('aggregate-only cache reuses calculations, force refreshes, and never stores caregiver rows or tokens', async () => {
  const store = memoryStore(); let calls = 0;
  const args = { store, env, month: '2024-04', fetchImpl: async () => { calls++; return response([row]); } };
  const result = await getRetentionDefaults(args); assert.equal(result.metrics['retention-90'].rate, 100); assert.equal(result.cached, false);
  assert.equal((await getRetentionDefaults(args)).cached, true); assert.equal(calls, 1);
  await getRetentionDefaults({ ...args, refresh: true }); assert.equal(calls, 2);
  const serialized = JSON.stringify([...store.records]); assert.ok(!serialized.includes(row.firstName)); assert.ok(!serialized.includes(env.AXISCARE_API_TOKEN)); assert.ok(!serialized.includes('hireDate'));
});
test('API credentials are optional and completed months are enforced', async () => {
  const store = memoryStore();
  const disconnected = await getRetentionDefaults({ store, env: {}, month: '2024-04' }); assert.equal(disconnected.configured, false);
  await assert.rejects(getRetentionDefaults({ store, env, month: '2024-13' }), /completed reporting month/);
  await assert.rejects(getRetentionDefaults({ store, env, month: '2099-01' }), /completed reporting month/);
});
test('monthly referral defaults use the same paginated roster and bypass the old cache format', async () => {
  const store = memoryStore(); let calls = 0;
  await store.setJSON(retentionCacheKey(env, '2024-04'), { method: 'formal-termination-v1', calculatedAt: new Date().toISOString(), metrics: {} });
  const args = { store, env, month: '2024-04', fetchImpl: async () => { calls++; return calls === 1 ? response([{ ...row, hireDate: '2024-04-01' }], '/api/caregivers?startAfterId=1') : response([{ ...row, id: 2, hireDate: '2024-04-30', referredBy: null, status: { label: 'Terminated' }, terminationDate: '2024-05-01' }]); } };
  const result = await getRetentionDefaults(args);
  assert.equal(calls, 2); assert.equal(result.payloadVersion, 3); assert.equal(result.hiring.totalHired, 2);
  assert.deepEqual(result.hiring.sources, [{ name: 'Indeed', count: 1 }, { name: 'Not recorded', count: 1 }]);
  assert.equal((await getRetentionDefaults(args)).cached, true); assert.equal(calls, 2);
});
test('the authenticated monthly endpoint and saved counts preserve calculation provenance', async () => {
  const store = memoryStore(), handler = createHandler({ getStore: () => store, env, fetchImpl: async () => response([row, { ...row, id: 2, hireDate: '2024-04-10' }]) });
  const request = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://care.example', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await handler(request('retention?month=2024-04'))).status, 401);
  const cookie = (await handler(request('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  const defaultsResponse = await handler(request('retention?month=2024-04', 'GET', undefined, cookie)); assert.equal(defaultsResponse.status, 200);
  assert.ok(store.records.has(retentionCacheKey(env, '2024-04')));
  const entry = { roleId: 'recruiting', cadence: 'monthly', start: '2024-04-01', notes: '', values: { 'retention-90': { numerator: 1, denominator: 1 }, 'monthly-retention': { numerator: 0, denominator: 1 }, hired: { value: 1 }, sources: { sources: [{ name: 'Indeed', count: 1 }] } } };
  const saved = await (await handler(request('entry', 'PUT', { entry }, cookie))).json();
  assert.equal(saved.entry.retentionSources['retention-90'].source, 'AxisCare'); assert.equal(saved.entry.retentionSources['monthly-retention'].source, 'Manual entry');
  assert.equal(saved.entry.retentionSources.hired.source, 'AxisCare'); assert.equal(saved.entry.retentionSources.sources.source, 'AxisCare');
  assert.deepEqual(saved.entry.values.sources, { sources: [{ name: 'Indeed', count: 1 }] });
  const state = await (await handler(request('state', 'GET', undefined, cookie))).json(); assert.equal(state.integrations.axisCareRetention, true); assert.equal(Object.keys(state.entries).length, 1); assert.ok(!JSON.stringify(state).includes(env.AXISCARE_API_TOKEN));
});
test('weekly and selected-range hiring use separate aggregate caches and never persist caregiver rows', async () => {
  const store = memoryStore(); let calls = 0;
  const args = { store, env, cadence: 'weekly', start: '2024-04-07', end: '2024-04-13', fetchImpl: async () => { calls++; return response([{ ...row, hireDate: '2024-04-07' }, { ...row, id: 2, hireDate: '2024-04-13', referredBy: null }, { ...row, id: 3, hireDate: '2024-04-14' }]); } };
  const first = await getHiringDefaults(args);
  assert.equal(first.hiring.totalHired, 2); assert.equal(first.hiring.sources.length, 2);
  assert.equal((await getHiringDefaults(args)).cached, true); assert.equal(calls, 1);
  await getHiringDefaults({ ...args, refresh: true }); assert.equal(calls, 2);
  const ranged = await getHiringDefaults({ ...args, cadence: 'range', start: '2024-04-13', end: '2024-04-14' });
  assert.equal(ranged.hiring.totalHired, 2); assert.equal(calls, 3); assert.equal(store.records.size, 2);
  const serialized = JSON.stringify([...store.records]);
  for (const sensitive of [row.firstName, env.AXISCARE_API_TOKEN, 'hireDate', 'interviewDate', 'startDate', '"caregivers":[']) assert.ok(!serialized.includes(sensitive));
  await assert.rejects(getHiringDefaults({ ...args, start: '2024-04-08' }), /Sunday/);
  await assert.rejects(getHiringDefaults({ ...args, end: '2099-01-01' }), /valid hiring date range/);
  await assert.rejects(getHiringDefaults({ ...args, cadence: 'unknown' }), /valid hiring date range/);
});
test('hiring endpoints require shared access and weekly saves retain calculation provenance', async () => {
  const store = memoryStore(); let calls = 0;
  const handler = createHandler({ getStore: () => store, env, fetchImpl: async () => { calls++; return response([{ ...row, hireDate: '2024-04-07' }]); } });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://care.example', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await handler(req('hiring?start=2024-04-07&end=2024-04-13&cadence=weekly'))).status, 401); assert.equal(calls, 0);
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  const apiResponse = await handler(req('hiring?start=2024-04-07&end=2024-04-13&cadence=weekly', 'GET', undefined, cookie));
  assert.equal(apiResponse.status, 200); assert.equal((await apiResponse.json()).hiring.totalHired, 1);
  assert.ok(store.records.has(hiringCacheKey(env, '2024-04-07', '2024-04-13', 'weekly')));
  const entry = { roleId: 'recruiting', cadence: 'weekly', start: '2024-04-07', notes: '', values: { 'hired-weekly': { value: 1 }, 'sources-weekly': { sources: [{ name: 'Indeed', count: 1 }] } } };
  const saved = await (await handler(req('entry', 'PUT', { entry }, cookie))).json();
  assert.equal(saved.entry.retentionSources['hired-weekly'].source, 'AxisCare');
  assert.equal(saved.entry.retentionSources['sources-weekly'].source, 'AxisCare');
  const result = await handler(req('hiring', 'POST', { start: '2024-04-07', end: '2024-04-13', cadence: 'weekly' }, cookie));
  assert.equal(result.status, 200); assert.equal(calls, 2);
});
test('AxisCare interview/start dates reach weekly and monthly time-to-hire defaults and saved provenance', async () => {
  const store = memoryStore();
  const rows = [{ ...row, hireDate: '2024-04-07', interviewDate: '2024-04-01', startDate: '2024-04-09' }, { ...row, id: 2, hireDate: '2024-04-13', interviewDate: '2024-04-03', startDate: '2024-04-15' }];
  const handler = createHandler({ getStore: () => store, env, fetchImpl: async () => response(rows) });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  const weekly = await (await handler(req('hiring?cadence=weekly&start=2024-04-07&end=2024-04-13', 'GET', undefined, cookie))).json();
  assert.equal(weekly.timeToHire.numerator, 20); assert.equal(weekly.timeToHire.denominator, 2); assert.equal(weekly.timeToHire.average, 10); assert.equal(weekly.timeToHire.blocked, false);
  const monthly = await (await handler(req('retention?month=2024-04', 'GET', undefined, cookie))).json();
  assert.equal(monthly.timeToHire.average, 10); assert.equal(monthly.payloadVersion, 3);
  const entry = { roleId: 'recruiting', cadence: 'weekly', start: '2024-04-07', notes: '', values: { 'time-to-hire-weekly': { numerator: 20, denominator: 2 } } };
  const saved = await (await handler(req('entry', 'PUT', { entry }, cookie))).json();
  assert.equal(saved.entry.retentionSources['time-to-hire-weekly'].source, 'AxisCare'); assert.equal(saved.entry.goals['time-to-hire-weekly'].max, 10);
  assert.equal(saved.entry.retentionSources['time-to-hire-weekly'].method, 'interview-to-start-started-exclude-dnr-v2');
  const serialized = JSON.stringify([...store.records]);
  assert.ok(!serialized.includes('"interviewDate"')); assert.ok(!serialized.includes('"startDate"')); assert.ok(!serialized.includes(row.firstName));
});
test('weekly and monthly time-to-hire exclude caregivers without a start date and class DNR without changing hire/source totals', async () => {
  const rows = [
    { ...row, hireDate: '2024-04-08', interviewDate: '2024-04-01', startDate: '2024-04-09', classes: [{ code: 'KEEP', label: 'Exclude from all shift recommendations' }] },
    { ...row, id: 2, hireDate: '2024-04-08', interviewDate: null, startDate: null },
    { ...row, id: 3, hireDate: '2024-04-09', interviewDate: '2024-04-01', startDate: '2024-04-29', classes: [{ code: ' dnr ', label: 'PRIVATE_CLASS_LABEL' }] }
  ];
  const store = memoryStore(), fetchImpl = async () => response(rows);
  const weekly = await getHiringDefaults({ store, env, start: '2024-04-07', end: '2024-04-13', cadence: 'weekly', fetchImpl });
  const monthly = await getRetentionDefaults({ store, env, month: '2024-04', fetchImpl });
  for (const result of [weekly, monthly]) {
    assert.equal(result.timeToHire.numerator, 8); assert.equal(result.timeToHire.denominator, 1); assert.equal(result.timeToHire.average, 8);
    assert.equal(result.timeToHire.excludedWithoutStartDate, 1); assert.equal(result.timeToHire.excludedDnr, 1); assert.equal(result.timeToHire.blocked, false);
    assert.equal(result.hiring.totalHired, 3); assert.equal(result.hiring.sources[0].count, 3);
  }
  const serialized = JSON.stringify([weekly, monthly, [...store.records]]);
  for (const value of ['PRIVATE_CLASS_LABEL', '"classCodes"', '"classes"', row.firstName]) assert.ok(!serialized.includes(value));
});
test('new time-to-hire caches bypass earlier complete-cohort calculations and preserve saved reports', async () => {
  const store = memoryStore();
  const weeklyKey = hiringCacheKey(env, '2024-04-07', '2024-04-13', 'weekly'), monthlyKey = retentionCacheKey(env, '2024-04');
  const stale = { calculatedAt: new Date().toISOString(), timeToHire: { method: 'interview-to-start-hire-cohort-v1', denominator: 20 }, hiring: {} };
  await store.setJSON(weeklyKey.replace('/v3/', '/v2/'), stale);
  await store.setJSON(monthlyKey.replace('/with-dates-v4/', '/with-dates-v3/'), stale);
  const saved = { values: { 'time-to-hire-weekly': { numerator: 20, denominator: 2 } } };
  await store.setJSON('entries/recruiting/weekly/2024-04-07', saved);
  let calls = 0; const fetchImpl = async () => { calls++; return response([{ ...row, hireDate: '2024-04-08', interviewDate: '2024-04-01', startDate: '2024-04-09' }]); };
  const weekly = await getHiringDefaults({ store, env, start: '2024-04-07', end: '2024-04-13', cadence: 'weekly', fetchImpl });
  const monthly = await getRetentionDefaults({ store, env, month: '2024-04', fetchImpl });
  assert.equal(calls, 2); assert.equal(weekly.cached, false); assert.equal(monthly.cached, false);
  assert.equal(weekly.timeToHire.denominator, 1); assert.equal(monthly.timeToHire.denominator, 1);
  assert.deepEqual(store.records.get('entries/recruiting/weekly/2024-04-07').data, saved);
});
