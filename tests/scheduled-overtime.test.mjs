import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
import { getSchedulingDefaults, schedulingCacheKey } from '../server/axiscare-scheduling.mjs';
import { createHandler } from '../server/api-core.mjs';
const start = '2024-04-07';
const schedule = { scheduleId: 1, type: 'Hourly', doNotBill: false, doNotPay: false };
let sequence = 0;
const visit = (hours, caregiverId = 1, clientId = 1, day = '2024-04-08', extra = {}) => ({ id: 's=1:d=' + day + ':fixture=' + (++sequence), caregiverId, clientId, scheduledStartDate: day + 'T08:00:00-04:00', scheduledEndDate: new Date(Date.parse(day + 'T08:00:00-04:00') + hours * 3600000).toISOString(), type: 'Hourly', removed: false, ...extra });
const calc = rows => D.calculateSchedulingDefaults(rows, [schedule], start).overtimeEstimate;
const values = e => [e.payroll.value, e.billable.value, e.value];
const week = (caregiver, client) => Array.from({ length: 5 }, (_, n) => visit(10, caregiver, client, D.addDays(start, n)));
test('payroll overtime groups by caregiver and billable overtime by caregiver–client pair', () => {
  assert.deepEqual(values(calc([visit(20), visit(20)])), [0, 0, 0]);
  assert.deepEqual(values(calc(week(1, 1))), [10, 10, 0]);
  assert.deepEqual(values(calc(week(1, 1).map((v, n) => ({ ...v, clientId: n < 3 ? 1 : 2 })))), [10, 0, 10]);
  assert.deepEqual(values(calc([visit(30, 1, 1), visit(30, 2, 1)])), [0, 0, 0]);
  assert.deepEqual(values(calc([visit(24, 1, 1), visit(21, 1, 1), visit(5, 1, 2)])), [10, 5, 5]);
  assert.deepEqual(values(calc([...week(1, 1), ...week(2, 1).map((v, n) => ({ ...v, clientId: n < 3 ? 1 : 2 }))])), [20, 10, 10]);
});
test('overtime uses payable and billable eligibility independently and ignores open visits', () => {
  const rows = [...week(1, 1), visit(10, 1, 1, '2024-04-12', { doNotBill: true, doNotPay: false }), visit(10, 1, 1, '2024-04-13', { doNotPay: true, doNotBill: false }), visit(50, null, 1)];
  assert.deepEqual(values(calc(rows)), [20, 20, 0]);
  assert.deepEqual(values(calc([...week(1, 1).slice(0, 4), visit(10, 1, 1, '2024-04-12', { doNotBill: true })])), [10, 0, 10]);
  assert.deepEqual(values(calc([...week(1, 1).slice(0, 4), visit(10, 1, 1, '2024-04-12', { doNotPay: true })])), [0, 10, 0]);
  const open = visit(50, null, 1, '2024-04-08', { id: 's=0:d=2024-04-08:open' });
  assert.equal(calc([open]).blocked, false); assert.deepEqual(values(calc([open])), [0, 0, 0]);
});
test('overtime includes DNR work independently of the active-caregiver filter and its failures', () => {
  for (const error of ['', 'Class lookup unavailable']) {
    const r = D.calculateSchedulingDefaults(week(1, 1), [schedule], start, { excludedCaregiverIds: ['1'], caregiverClassError: error });
    assert.equal(r.metrics['active-caregivers'].value, 0); assert.deepEqual(values(r.overtimeEstimate), [10, 10, 0]); assert.equal(r.overtimeEstimate.blocked, false);
  }
});
test('overtime assigns entire Saturday overnight shifts to the start week and omits carry-in and removed visits', () => {
  const rows = [visit(38), visit(4, 1, 1, '2024-04-13', { scheduledStartDate: '2024-04-13T23:00:00-04:00', scheduledEndDate: '2024-04-14T03:00:00-04:00' }), visit(8, 1, 1, '2024-04-06', { scheduledStartDate: '2024-04-06T22:00:00-04:00', scheduledEndDate: '2024-04-07T06:00:00-04:00' }), visit(20, 1, 1, '2024-04-09', { removed: true })];
  assert.deepEqual(values(calc(rows)), [2, 2, 0]);
  assert.deepEqual(values(calc([])), [0, 0, 0]);
  const r = D.calculateSchedulingDefaults([visit(40, 1, 1, '2024-11-03'), visit(3, 1, 2, '2024-11-04', { scheduledStartDate: '2024-11-04T00:00:00-05:00', scheduledEndDate: '2024-11-04T03:00:00-05:00' })], [schedule], '2024-11-03');
  assert.deepEqual(values(r.overtimeEstimate), [3, 0, 3]);
});
test('overtime deduplicates visits and withholds incomplete dates, assignments, pair IDs and eligibility without partial defaults', () => {
  const rows = week(1, 1); assert.deepEqual(values(calc([...rows, rows[0]])), [10, 10, 0]);
  for (const broken of [{ ...rows[0], caregiverId: 2 }, { ...rows[0], scheduledEndDate: 'invalid' }, { ...visit(10), caregiverId: undefined }]) {
    const r = calc([...rows, broken]); assert.equal(r.blocked, true); assert.equal(r.value, null);
  }
  const noClient = calc([...rows, visit(5, 1, undefined, '2024-04-12', { clientId: undefined })]);
  assert.equal(noClient.payroll.blocked, false); assert.equal(noClient.payroll.value, 15); assert.equal(noClient.billable.blocked, true); assert.equal(noClient.value, null);
  const standalone = visit(10, 1, 1, '2024-04-12', { id: 's=0:d=2024-04-12:standalone' });
  assert.equal(calc([...rows, standalone]).blocked, true);
  const partial = D.calculateSchedulingDefaults([...rows, standalone], [schedule], start, { visitSettings: [{ id: standalone.id, doNotBill: false }] }).overtimeEstimate;
  assert.equal(partial.billable.blocked, false); assert.equal(partial.billable.value, 20); assert.equal(partial.payroll.blocked, true); assert.equal(partial.value, null);
  assert.equal(calc([...rows, visit(10, 1, 1, '2024-04-12', { type: 'Daily' })]).blocked, true);
});
test('overtime sums unrounded hours within groups, rounds final totals once and distinguishes estimates from verified inputs', () => {
  const estimate = calc([visit(39.99), visit(0.025, 1, 2), visit(0.025, 1, 2)]);
  assert.deepEqual(values(estimate), [0.04, 0, 0.04]);
  const defaults = { configured: true, source: 'AxisCare', calculatedAt: '2024-04-15T12:00:00Z', overtimeEstimate: estimate };
  const inputs = { payrollHours: .04, billableHours: 0 }, cells = { overtime: { value: .04 } };
  assert.equal(D.overtimeSources(cells, inputs, undefined, defaults, 'scheduled-estimate').overtime.source, 'AxisCare schedule estimate');
  assert.equal(D.overtimeSources(cells, inputs, undefined, defaults).overtime.source, 'Entered overtime report totals');
  assert.equal(D.overtimeSources({ overtime: { value: 4 } }, inputs, undefined, defaults, 'scheduled-estimate').overtime.source, 'Manual entry');
  assert.equal(D.overtimeSources(cells, inputs, undefined, { ...defaults, overtimeEstimate: { ...estimate, blocked: true } }, 'scheduled-estimate').overtime.source, 'Manual entry');
});
const env = { APP_ACCESS_CODE: 'short', SESSION_SECRET: 'fixture-session-secret-at-least-32-characters', AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'fixture-not-a-live-token' };
const response = (collection, rows) => new Response(JSON.stringify({ success: true, errors: [], results: { [collection]: rows, nextPage: null } }));
function memoryStore() {
  const records = new Map(); let sequence = 0;
  return { records, async getWithMetadata(key) { return records.get(key) ?? null; }, async setJSON(key, data, options = {}) { const old = records.get(key); if (options.onlyIfNew && old || options.onlyIfMatch && old?.etag !== options.onlyIfMatch) return { modified: false }; const etag = String(++sequence); records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag }; } };
}
const apiRows = week(123, 456).map((v, n) => ({ id: 's=1:d=' + D.addDays(start, n), caregiver: { id: 123, firstName: 'PRIVATE_NAME' }, client: { id: n < 3 ? 456 : 789 }, scheduledStartDate: v.scheduledStartDate, scheduledEndDate: v.scheduledEndDate, type: 'Hourly', removed: false }));
test('API estimates are cached as aggregates with a new cache generation, and never call a nonexistent report endpoint', async () => {
  const store = memoryStore(); let requests = 0;
  const fetchImpl = async url => { requests++; const path = new URL(url).pathname; if (path === '/api/visits') return response('visits', apiRows); if (path === '/api/schedules') return response('schedules', [schedule]); assert.equal(path, '/api/caregivers'); return response('caregivers', []); };
  const key = schedulingCacheKey(env, start), old = { payloadVersion: 5, source: 'AxisCare', start, method: D.SCHEDULING_METHOD, calculatedAt: new Date().toISOString(), caregiverClassFilter: { code: 'DNR' } };
  await store.setJSON(key.replace('/v7/', '/v6/'), old); await store.setJSON(key, old);
  const args = { store, env, start, fetchImpl }; const result = await getSchedulingDefaults(args);
  assert.equal(result.payloadVersion, 6); assert.deepEqual(values(result.overtimeEstimate), [10, 0, 10]); assert.equal(result.overtimeEstimate.blocked, false);
  const before = requests; assert.equal((await getSchedulingDefaults(args)).cached, true); assert.equal(requests, before);
  const cached = JSON.stringify(store.records.get(key).data);
  for (const secret of ['PRIVATE_NAME', env.AXISCARE_API_TOKEN, '"caregiverId"', '"clientId"', '"123"', 'payrollByCaregiver', 'billableByPair']) assert.ok(!cached.includes(secret));
});
test('API saves estimated and verified overtime with separate provenance and validates the optional basis', async () => {
  const store = memoryStore(); const handler = createHandler({ getStore: () => store, env, fetchImpl: async url => new URL(url).pathname === '/api/visits' ? response('visits', apiRows) : new URL(url).pathname === '/api/schedules' ? response('schedules', [schedule]) : response('caregivers', []) });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  assert.equal((await handler(req('scheduling?start=' + start, 'GET', undefined, cookie))).status, 200);
  const entry = { roleId: 'scheduling', cadence: 'weekly', start, notes: '', values: { overtime: { value: 10 } }, overtimeInputs: { payrollHours: 10, billableHours: 0 }, overtimeBasis: 'scheduled-estimate', retentionSources: { overtime: { source: 'Payroll report' } } };
  const first = (await (await handler(req('entry', 'PUT', { entry }, cookie))).json()).entry;
  assert.equal(first.retentionSources.overtime.source, 'AxisCare schedule estimate'); assert.equal(first.retentionSources.overtime.method, D.OVERTIME_METHOD); assert.equal(first.overtimeBasis, 'scheduled-estimate'); assert.equal(first.goals.overtime.max, 40);
  const verified = (await (await handler(req('entry', 'PUT', { entry: { ...entry, overtimeBasis: 'entered-report-totals' }, revision: first.revision }, cookie))).json()).entry;
  assert.equal(verified.retentionSources.overtime.source, 'Entered overtime report totals');
  for (const invalid of [{ ...entry, overtimeBasis: 'AxisCare finalized report' }, { ...entry, overtimeInputs: null }]) assert.equal((await handler(req('entry', 'PUT', { entry: invalid, revision: verified.revision }, cookie))).status, 400);
});
