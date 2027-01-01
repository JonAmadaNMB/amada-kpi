import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchedulingDefaults } from '../server/axiscare-scheduling.mjs';
import { createHandler } from '../server/api-core.mjs';
const env = { APP_ACCESS_CODE: 'shared', SESSION_SECRET: 'session-secret-more-than-thirty-two-characters', AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'fixture-token-not-live' };
const visits = [
  { id: 's=1:d=2024-04-08', client: { id: 1 }, caregiver: { id: 20 }, scheduledStartDate: '2024-04-08T09:00:00-04:00', scheduledEndDate: '2024-04-08T17:00:00-04:00', type: 'Hourly' },
  { id: 's=1:d=2024-04-09', client: { id: 1 }, caregiver: { id: 20 }, scheduledStartDate: '2024-04-09T09:00:00-04:00', scheduledEndDate: '2024-04-09T17:00:00-04:00', type: 'Hourly' },
  { id: 's=2:d=2024-04-10', client: { id: 2 }, caregiver: { id: 21 }, scheduledStartDate: '2024-04-10T09:00:00-04:00', scheduledEndDate: '2024-04-10T17:00:00-04:00', type: 'Hourly' }
];
const scheduleRows = [1, 2].map(scheduleId => ({ scheduleId, type: 'Hourly', doNotBill: false, doNotPay: false }));
const reply = (collection, rows, nextPage = null, extra = {}) => new Response(JSON.stringify({ success: true, errors: [], results: { [collection]: rows, nextPage }, ...extra }));
const dnr = (id, label = 'Exclude from all shift recommendations') => ({ id, firstName: 'PRIVATE_PERSON', status: { active: false }, classes: [{ code: 'DNR', label }] });
function store() {
  const records = new Map(); let sequence = 0;
  return { records, async getWithMetadata(key) { return records.get(key) ?? null; }, async setJSON(key, data) { const etag = String(++sequence); records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag }; }, async *list() { yield { blobs: [...records.keys()].filter(key => key.startsWith('entries/')).map(key => ({ key })) }; } };
}
function api(classReply = () => reply('caregivers', [dnr(20)]), calls = [], visitRows = visits) {
  return async (url, options) => {
    const parsed = new URL(url); calls.push({ url: parsed, options });
    assert.equal(parsed.origin, 'https://12345.axiscare.com');
    if (parsed.pathname === '/api/visits') return reply('visits', visitRows);
    if (parsed.pathname === '/api/schedules') return reply('schedules', scheduleRows);
    assert.equal(parsed.pathname, '/api/caregivers');
    return classReply(parsed);
  };
}
test('DNR class exclusion removes unique scheduled caregivers without removing hours or clients', async () => {
  const calls = [], dataStore = store();
  const result = await getSchedulingDefaults({ store: dataStore, env, start: '2024-04-07', fetchImpl: api(undefined, calls) });
  assert.equal(result.metrics['active-caregivers'].value, 1); assert.equal(result.metrics['active-caregivers'].blocked, false);
  assert.equal(result.metrics.billable.value, 24); assert.equal(result.metrics.payroll.value, 24); assert.equal(result.metrics.census.value, 2);
  assert.equal(result.caregiverClassFilter.excluded, 1); assert.equal(result.caregiverClassFilter.verified, true);
  const request = calls.find(call => call.url.pathname === '/api/caregivers');
  assert.equal(request.url.searchParams.get('classCodes'), 'DNR'); assert.equal(request.url.searchParams.has('statuses'), false);
  assert.equal(request.options.headers['X-AxisCare-Api-Version'], '2026-02-06'); assert.equal(request.options.redirect, 'error');
  const cached = JSON.stringify([...dataStore.records]);
  for (const privateField of ['PRIVATE_PERSON', '"classes"', '"caregiverId"', '"caregivers":[']) assert.ok(!cached.includes(privateField));
});
test('DNR membership pages completely and matches code regardless of label or current active status', async () => {
  let pages = 0;
  const result = await getSchedulingDefaults({ store: store(), env, start: '2024-04-07', fetchImpl: api(() => ++pages === 1 ? reply('caregivers', [dnr(20, 'Renamed label')], '/api/caregivers?classCodes=DNR&limit=100&startAfterId=20') : reply('caregivers', [dnr(21), dnr(999)])) });
  assert.equal(pages, 2); assert.equal(result.metrics['active-caregivers'].value, 0);
  assert.equal(result.caregiverClassFilter.excluded, 2); assert.equal(result.metrics.payroll.value, 24);
});
test('failure or incomplete DNR data blocks only the active-caregiver default', async () => {
  const failures = [() => new Response('{}', { status: 403 }), () => reply('caregivers', [], null, { success: false }), () => reply('caregivers', [{ id: 20, classes: [{ code: 'OTHER', label: 'Exclude from all shift recommendations' }] }])];
  for (const failure of failures) {
    const result = await getSchedulingDefaults({ store: store(), env, start: '2024-04-07', fetchImpl: api(failure) });
    assert.equal(result.metrics['active-caregivers'].blocked, true); assert.equal(result.caregiverClassFilter.verified, false);
    assert.equal(result.metrics['active-caregivers'].reviewVisitCount, 3);
    for (const id of ['billable', 'payroll', 'census']) assert.equal(result.metrics[id].blocked, false);
    assert.equal(result.metrics.billable.value, 24); assert.equal(result.metrics.census.value, 2);
  }
});
test('DNR pagination cannot change class/status scope, endpoint or token destination', async () => {
  for (const next of ['/api/caregivers?classCodes=OTHER', '/api/caregivers?classCodes=DNR&statuses=Active', '/api/visits?cursor=next', 'https://other.example/api/caregivers?classCodes=DNR']) {
    let pages = 0;
    const result = await getSchedulingDefaults({ store: store(), env, start: '2024-04-07', fetchImpl: api(() => { pages++; return reply('caregivers', [dnr(20)], next); }) });
    assert.equal(pages, 1); assert.equal(result.metrics['active-caregivers'].blocked, true); assert.equal(result.caregiverClassFilter.verified, false);
    assert.equal(result.metrics.billable.blocked, false);
  }
});
test('a failed later DNR page cannot turn a partial exclusion set into a valid count', async () => {
  let pages = 0;
  const result = await getSchedulingDefaults({ store: store(), env, start: '2024-04-07', fetchImpl: api(() => ++pages === 1 ? reply('caregivers', [dnr(20)], '/api/caregivers?cursor=next') : new Response('{}', { status: 500 })) });
  assert.equal(result.metrics['active-caregivers'].blocked, true); assert.equal(result.caregiverClassFilter.verified, false);
  assert.equal(result.metrics.census.value, 2);
});
test('weeks with no assigned caregivers do not require a DNR lookup', async () => {
  const calls = [];
  const result = await getSchedulingDefaults({ store: store(), env, start: '2024-04-07', fetchImpl: api(() => { throw Error('Unnecessary class lookup'); }, calls, visits.map(visit => ({ ...visit, caregiver: null }))) });
  assert.equal(result.metrics['active-caregivers'].value, 0); assert.equal(result.metrics['active-caregivers'].blocked, false);
  assert.equal(calls.filter(call => call.url.pathname === '/api/caregivers').length, 0);
  assert.equal(result.metrics.billable.value, 24); assert.equal(result.metrics.payroll.value, 0);
});
test('filtered active-caregiver values save with the DNR calculation method and the census-linked goal', async () => {
  const dataStore = store(), handler = createHandler({ getStore: () => dataStore, env, fetchImpl: api() });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  assert.equal((await handler(req('scheduling?start=2024-04-07', 'GET', undefined, cookie))).status, 200);
  const entry = { roleId: 'scheduling', cadence: 'weekly', start: '2024-04-07', notes: '', values: { 'active-caregivers': { value: 1 }, census: { value: 2 } } };
  const saved = await (await handler(req('entry', 'PUT', { entry }, cookie))).json();
  assert.equal(saved.entry.retentionSources['active-caregivers'].source, 'AxisCare');
  assert.equal(saved.entry.retentionSources['active-caregivers'].method, 'scheduled-caregivers-exclude-dnr-v1');
  assert.equal(saved.entry.goals['active-caregivers'].dynamic, 'census');
});
