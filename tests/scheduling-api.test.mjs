import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchedulingDefaults, schedulingCacheKey } from '../server/axiscare-scheduling.mjs';
import { createHandler } from '../server/api-core.mjs';
const env = { APP_ACCESS_CODE: 'short', SESSION_SECRET: 'session-signing-secret-more-than-32-characters', AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'mock-api-token-not-live' };
const visit = { id: 's=1:d=2024-04-08', client: { id: 10, firstName: 'PRIVATE_CLIENT' }, caregiver: { id: 20, firstName: 'PRIVATE_CAREGIVER' }, scheduledStartDate: '2024-04-08T09:00:00-04:00', scheduledEndDate: '2024-04-08T17:00:00-04:00', startDate: '2024-04-08T09:01:00-04:00', endDate: '2024-04-08T18:00:00-04:00', type: 'Hourly', removed: false, clockIn: { coordinates: { latitude: 1, longitude: 2 } }, memo: { text: 'PRIVATE_MEMO' } };
const schedule = { scheduleId: 1, type: 'Hourly', doNotBill: false, doNotPay: false, client: { firstName: 'PRIVATE_CLIENT' }, planName: 'PRIVATE_PLAN' };
const response = (collection, rows, nextPage = null, errors = null) => new Response(JSON.stringify({ results: { [collection]: rows, nextPage }, errors }));
function memoryStore() {
  const records = new Map(); let sequence = 0;
  return { records, async getWithMetadata(key) { return records.get(key) ?? null; }, async setJSON(key, data, options = {}) { const old = records.get(key); if (options.onlyIfNew && old || options.onlyIfMatch && old?.etag !== options.onlyIfMatch) return { modified: false }; const etag = String(++sequence); records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag }; }, async *list() { yield { blobs: [...records.keys()].filter(key => key.startsWith('entries/')).map(key => ({ key })) }; } };
}
test('scheduler defaults page every visit, use scheduled times, and store only aggregates', async () => {
  const store = memoryStore(), calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    if (url.includes('/visits')) return calls.length === 1 ? response('visits', [visit], '/api/visits?pageToken=next') : response('visits', [{ ...visit, id: 's=1:d=2024-04-09' }]);
    return response('schedules', [schedule], null, [null]);
  };
  const args = { store, env, start: '2024-04-07', fetchImpl };
  const result = await getSchedulingDefaults(args);
  assert.equal(result.metrics.billable.value, 16); assert.equal(result.metrics.payroll.value, 16); assert.equal(result.metrics.census.value, 1); assert.equal(result.metrics['active-caregivers'].value, 1);
  assert.equal(calls[0].url.searchParams.get('startDate'), '2024-04-06'); assert.equal(calls[0].url.searchParams.get('endDate'), '2024-04-14');
  for (const call of calls) { assert.equal(call.options.headers['X-AxisCare-Api-Version'], '2023-10-01'); assert.equal(call.options.redirect, 'error'); assert.equal(call.options.headers.Authorization, 'Bearer ' + env.AXISCARE_API_TOKEN); }
  assert.equal((await getSchedulingDefaults(args)).cached, true); assert.equal(calls.length, 3);
  await getSchedulingDefaults({ ...args, refresh: true }); assert.equal(calls.length, 5);
  const serialized = JSON.stringify([...store.records]);
  for (const value of ['PRIVATE_', env.AXISCARE_API_TOKEN, '"clientId"', '"caregiverId"', '"scheduledStartDate"', '"visits":[']) assert.ok(!serialized.includes(value));
});
test('missing Schedules permission preserves census defaults but withholds both hour defaults', async () => {
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => url.includes('/visits') ? response('visits', [visit]) : new Response('{}', { status: 403 }) });
  assert.equal(result.metrics.census.value, 1); assert.equal(result.metrics.census.blocked, false);
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
  assert.match(result.metrics.billable.reasons[0], /Schedules Read/);
});
test('unsafe, repeating, narrowed and partial visit pagination never produces defaults', async () => {
  for (const nextPage of ['https://other.example/api/visits?pageToken=next', '/api/visits?clientIds=1', '/api/visits?startDate=2024-04-10', '/api/visits?startDate=2024-04-06&endDate=2024-04-14']) {
    const store = memoryStore(); let calls = 0;
    await assert.rejects(getSchedulingDefaults({ store, env, start: '2024-04-07', fetchImpl: async () => { calls++; return response('visits', [visit], nextPage); } }), /pagination|window/);
    assert.equal(calls, 1); assert.equal(store.records.size, 0);
  }
  await assert.rejects(getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async () => new Response('{}', { status: 207 }) }), /complete visits/);
  await assert.rejects(getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async () => response('visits', [visit], null, ['partial']) }), /incomplete/);
});
test('scheduling endpoints require the shared session; saves preserve goals and provenance', async () => {
  const store = memoryStore(); let calls = 0;
  const handler = createHandler({ getStore: () => store, env, fetchImpl: async url => { calls++; return url.includes('/visits') ? response('visits', [visit]) : response('schedules', [schedule]); } });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await handler(req('scheduling?start=2024-04-07'))).status, 401); assert.equal(calls, 0);
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  assert.equal((await handler(req('scheduling?start=2024-04-07', 'GET', undefined, cookie))).status, 200);
  assert.ok(store.records.has(schedulingCacheKey(env, '2024-04-07')));
  const entry = { roleId: 'scheduling', cadence: 'weekly', start: '2024-04-07', notes: '', values: { billable: { value: 8 }, payroll: { value: 7 }, census: { value: 1 }, 'active-caregivers': { value: 1 } }, goals: { 'active-caregivers': { min: 99, max: 99 } } };
  const saved = await (await handler(req('entry', 'PUT', { entry }, cookie))).json();
  assert.equal(saved.entry.goals['active-caregivers'].dynamic, 'census'); assert.equal(saved.entry.retentionSources.billable.source, 'AxisCare'); assert.equal(saved.entry.retentionSources.payroll.source, 'Manual entry');
  assert.equal(saved.entry.retentionSources['active-caregivers'].source, 'AxisCare');
  const refresh = await handler(req('scheduling', 'POST', { start: '2024-04-07' }, cookie)); assert.equal(refresh.status, 200); assert.equal(calls, 4);
});
test('scheduling dates must be completed Sunday–Saturday weeks and credentials remain optional', async () => {
  assert.equal((await getSchedulingDefaults({ store: memoryStore(), env: {}, start: '2024-04-07' })).configured, false);
  for (const start of ['2024-04-08', '2024-02-30', '2099-01-04']) await assert.rejects(getSchedulingDefaults({ store: memoryStore(), env, start }), /completed Sunday/);
});
