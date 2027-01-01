import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchedulingDefaults } from '../server/axiscare-scheduling.mjs';
import { readStandaloneVisitSettings } from '../server/axiscare-visit-settings.mjs';
const env = { AXISCARE_SITE_NUMBER: '12345', AXISCARE_API_TOKEN: 'mock-read-only-token' };
const visit = (n, extra = {}) => ({ id: 'v=' + n + ':s=0:d=2024-04-08', client: { id: 10, firstName: 'PRIVATE_NAME' }, caregiver: { id: 20 }, scheduledStartDate: '2024-04-08T09:00:00-04:00', scheduledEndDate: '2024-04-08T17:00:00-04:00', type: 'Hourly', removed: false, ...extra });
const json = body => new Response(JSON.stringify(body));
const collection = (key, rows) => json({ success: true, results: { [key]: rows, nextPage: null }, errors: [] });
function memoryStore() { const records = new Map(); return { records, async getWithMetadata(key) { return records.get(key) || null; }, async setJSON(key, data) { records.set(key, { data: structuredClone(data) }); } }; }
async function defaults(rows, readDetail, store = memoryStore()) {
  return getSchedulingDefaults({ store, env, start: '2024-04-07', fetchImpl: async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://12345.axiscare.com');
    assert.equal(options.redirect, 'error'); assert.equal(options.headers.Authorization, 'Bearer ' + env.AXISCARE_API_TOKEN);
    if (parsed.pathname === '/api/visits') return collection('visits', rows);
    if (parsed.pathname === '/api/caregivers') return collection('caregivers', []);
    if (parsed.pathname === '/api/schedules') {
      assert.equal(parsed.searchParams.get('scheduleIds'), '8');
      return collection('schedules', [{ scheduleId: 8, type: 'Hourly', doNotBill: false, doNotPay: false }]);
    }
    assert.ok(parsed.pathname.startsWith('/api/visits/')); assert.equal(options.method, 'GET');
    assert.equal(options.headers['X-AxisCare-Api-Version'], '2023-10-01');
    const id = decodeURIComponent(parsed.pathname.slice('/api/visits/'.length));
    return readDetail(rows.find(row => row.id === id), options);
  } });
}
test('standalone visit detail flags combine with regular parent flags and cache aggregates only', async () => {
  const rows = [visit(1), visit(2), visit(3), visit(4, { id: 's=8:d=2024-04-08' })], store = memoryStore(); let calls = 0;
  const result = await defaults(rows, row => { calls++; const n = Number(row.id.match(/^v=(\d+)/)[1]); return json({ results: { ...row, doNotBill: n === 2, doNotPay: n === 3, chargeRate: 36, careNote: 'PRIVATE_NOTE' }, errors: [] }); }, store);
  assert.equal(calls, 3); assert.equal(result.scheduleLookup.requested, 1); assert.equal(result.scheduleLookup.found, 1);
  assert.equal(result.metrics.billable.value, 24); assert.equal(result.metrics.payroll.value, 24);
  assert.ok(Object.values(result.metrics).every(metric => !metric.blocked));
  assert.deepEqual(result.standaloneEligibility, { visits: 3, billingFlagsAvailable: 3, assignedVisits: 3, payrollFlagsAvailable: 3 });
  assert.equal(result.visitSettingsLookup.returned, 3); assert.equal(result.visitSettingsLookup.unavailable, 0);
  const serialized = JSON.stringify([result, [...store.records]]);
  for (const value of ['PRIVATE_', rows[0].id, '"clientId"', '"caregiverId"', 'chargeRate', env.AXISCARE_API_TOKEN]) assert.ok(!serialized.includes(value));
});
test('explicit flags in the list need no parent or detail reads, even for zero references', async () => {
  const rows = [visit(1, { doNotBill: false, doNotPay: false }), visit(2, { id: 's=9:d=2024-04-08', doNotBill: true, doNotPay: false })];
  const result = await defaults(rows, () => { throw Error('No detail read is needed.'); });
  assert.equal(result.scheduleLookup.requested, 0); assert.equal(result.visitSettingsLookup.requested, 0);
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 16); assert.equal(result.metrics.billable.blocked, false);
});
test('a missing payroll flag withholds payroll only; complete billing remains usable', async () => {
  const result = await defaults([visit(1)], row => json({ results: { ...row, doNotBill: false }, errors: [] }));
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.billable.blocked, false);
  assert.equal(result.metrics.payroll.blocked, true); assert.match(result.metrics.payroll.reasons.join(' '), /explicit do-not-pay flag/);
});
test('nonboolean or absent read flags are never inferred from rates or duration', async () => {
  for (const flag of [undefined, null, 0, 'false']) {
    const result = await defaults([visit(1)], row => json({ results: { ...row, doNotBill: flag, doNotPay: flag, billableRateMode: 'Hourly', chargeRate: 0 }, errors: [] }));
    assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
    assert.equal(result.standaloneEligibility.billingFlagsAvailable, 0); assert.equal(result.metrics.census.blocked, false);
  }
});
test('an individual visit must match its ID, people, scheduled times, type and removal state', async () => {
  const changes = [{ id: 'v=999:s=0:d=2024-04-08' }, { client: { id: 999 } }, { caregiver: null }, { scheduledStartDate: '2024-04-08T10:00:00-04:00' }, { scheduledStartDate: '2024-04-08T09:00:00' }, { scheduledStartDate: '2024-02-30T09:00:00-04:00' }, { type: 'Daily' }, { removed: true }, { removed: 'false' }];
  for (const change of changes) {
    const result = await defaults([visit(1)], row => json({ results: { ...row, ...change, doNotBill: false, doNotPay: false }, errors: [] }));
    assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
    assert.equal(result.visitSettingsLookup.returned, 0); assert.equal(result.metrics.census.value, 1);
  }
});
test('equivalent UTC timestamps match, and links inside a detail response are never followed', async () => {
  let calls = 0;
  const result = await defaults([visit(1)], row => {
    calls++;
    return json({ results: { ...row, scheduledStartDate: '2024-04-08T13:00:00Z', scheduledEndDate: '2024-04-08T21:00:00Z', doNotBill: false, doNotPay: false, nextPage: 'https://other.example/PRIVATE_URL' }, errors: [] });
  });
  assert.equal(calls, 1); assert.equal(result.metrics.billable.blocked, false); assert.equal(result.metrics.billable.value, 8);
  assert.ok(!JSON.stringify(result).includes('other.example'));
});
test('permission and rate-limit errors stop queued detail reads while complete people counts survive', async () => {
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const result = await defaults(Array.from({ length: 18 }, (_, n) => visit(n + 1)), () => { calls++; return new Response('PRIVATE_RESPONSE', { status }); });
    assert.ok(calls <= 3); assert.equal(result.visitSettingsLookup.returned, 0); assert.equal(result.visitSettingsLookup.unavailable, 18);
    assert.equal(result.metrics.billable.blocked, true); assert.match(result.metrics.billable.reasons.join(' '), new RegExp('HTTP ' + status));
    assert.equal(result.metrics.census.blocked, false); assert.equal(result.metrics['active-caregivers'].blocked, false);
    assert.ok(!JSON.stringify(result).includes('PRIVATE_RESPONSE'));
  }
});
test('failed, partial, malformed and unreadable details cannot produce defaults or expose upstream messages', async () => {
  for (const response of [new Response('PRIVATE_RESPONSE', { status: 500 }), json({ results: {}, errors: ['PRIVATE_PARTIAL'] }), json({ results: { visits: [visit(1)] }, errors: [] }), new Response('PRIVATE_NOT_JSON')]) {
    const result = await defaults([visit(1)], () => response);
    assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
    assert.equal(result.metrics.census.blocked, false); assert.ok(!JSON.stringify(result).includes('PRIVATE_'));
  }
});
test('individual reads are capped at 32 and never turn the remaining visits into a complete total', async () => {
  let calls = 0;
  const result = await defaults(Array.from({ length: 35 }, (_, n) => visit(n + 1)), row => { calls++; return json({ results: { ...row, doNotBill: false, doNotPay: false }, errors: [] }); });
  assert.equal(calls, 32); assert.equal(result.visitSettingsLookup.limited, 3); assert.equal(result.visitSettingsLookup.unavailable, 3);
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.billable.reviewVisitCount, 3);
  assert.equal(result.standaloneEligibility.billingFlagsAvailable, 32); assert.equal(result.metrics.census.blocked, false);
});
test('an expired shared deadline starts no individual requests', async () => {
  const row = { id: 'v=1:s=0:d=2024-04-08', scheduledStartDate: '2024-04-08T09:00:00-04:00', scheduledEndDate: '2024-04-08T17:00:00-04:00', clientId: 10, caregiverId: 20, type: 'Hourly' };
  const result = await readStandaloneVisitSettings({ visits: [row], start: '2024-04-07', env, deadline: Date.now() - 1, fetchImpl: () => { throw Error('No fetch expected.'); } });
  assert.equal(result.lookup.requests, 0); assert.equal(result.lookup.unavailable, 1); assert.match(result.errors[row.id], /time limit/);
});
