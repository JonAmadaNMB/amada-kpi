import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchedulingDefaults as calculateWithAxisCare, schedulingCacheKey } from '../server/axiscare-scheduling.mjs';
import { createHandler as createApiHandler } from '../server/api-core.mjs';
// These fixtures focus on Visits/Schedules. Supply a complete empty DNR cohort;
// dnr-api.test.mjs exercises the actual class lookup, pagination and failures.
const withNoDnrCaregivers = fetchImpl => async (url, options) => new URL(url).pathname === '/api/caregivers'
  ? new Response(JSON.stringify({ success: true, errors: [], results: { caregivers: [], nextPage: null } }))
  : (fetchImpl || fetch)(url, options);
const getSchedulingDefaults = options => calculateWithAxisCare({ ...options, fetchImpl: withNoDnrCaregivers(options.fetchImpl) });
const createHandler = options => createApiHandler({ ...options, fetchImpl: withNoDnrCaregivers(options.fetchImpl) });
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
  await assert.rejects(getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async () => new Response('{}', { status: 207 }) }), /visits.*HTTP 207/);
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
test('AxisCare continuation parameter names are opaque and their values and order are preserved', async () => {
  const nextQueries = [
    'limit=100&startAfterId=s%3D1%3Ad%3D2024-04-08&startDate=2024-04-06&endDate=2024-04-14',
    'page=2&pageSize=100&offset=100&startDate=2024-04-06&endDate=2024-04-14',
    'cursor=a%2Bb%2F%3D&perPage=100',
    'continuationState=opaque%3Dnext%26keep&resultsPerPage=100'
  ];
  for (const query of nextQueries) {
    const calls = [], nextPath = '/api/visits?' + query;
    let visitPages = 0;
    const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
      calls.push(url);
      if (url.includes('/schedules')) return response('schedules', [schedule]);
      return ++visitPages === 1 ? response('visits', [visit], nextPath) : response('visits', [{ ...visit, id: 's=1:d=2024-04-09', scheduledStartDate: '2024-04-09T09:00:00-04:00', scheduledEndDate: '2024-04-09T17:00:00-04:00' }]);
    } });
    assert.equal(calls[1], 'https://12345.axiscare.com' + nextPath);
    assert.equal(result.metrics.billable.value, 16); assert.equal(result.metrics.payroll.value, 16);
    assert.ok(Object.values(result.metrics).every(metric => !metric.blocked));
  }
});
test('the authenticated scheduling request succeeds when both visit and schedule lists use extra pagination controls', async () => {
  const store = memoryStore(), pages = { visits: 0, schedules: 0 }, calls = [];
  const handler = createHandler({ getStore: () => store, env, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    const collection = new URL(url).pathname.endsWith('/visits') ? 'visits' : 'schedules';
    const page = ++pages[collection];
    if (collection === 'visits') return page === 1 ? response('visits', [visit], '/api/visits?limit=1&startAfterId=first') : response('visits', [{ ...visit, id: 's=2:d=2024-04-09', client: { id: 11 }, caregiver: { id: 21 } }]);
    return page === 1 ? response('schedules', [schedule], '/api/schedules?limit=1&offset=1') : response('schedules', [{ ...schedule, scheduleId: 2 }]);
  } });
  const req = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const cookie = (await handler(req('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  const apiResponse = await handler(req('scheduling?start=2024-04-07', 'GET', undefined, cookie));
  assert.equal(apiResponse.status, 200);
  const result = await apiResponse.json();
  assert.equal(result.metrics.billable.value, 16); assert.equal(result.metrics.payroll.value, 16);
  assert.equal(result.metrics.census.value, 2); assert.equal(result.metrics['active-caregivers'].value, 2);
  assert.deepEqual(pages, { visits: 2, schedules: 2 });
  for (const call of calls) {
    assert.equal(new URL(call.url).origin, 'https://12345.axiscare.com');
    assert.equal(call.options.redirect, 'error');
    assert.equal(call.options.headers.Authorization, 'Bearer ' + env.AXISCARE_API_TOKEN);
  }
});
test('empty echoed record filters in a continuation URL do not narrow the reporting cohort', async () => {
  const next = '/api/visits?limit=100&startAfterId=next&assigned=&verified=&clientIds=&caregiverIds=&regionIds=';
  const calls = []; let visits = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    calls.push(url);
    if (url.includes('/schedules')) return response('schedules', [schedule]);
    return ++visits === 1 ? response('visits', [visit], next) : response('visits', []);
  } });
  assert.equal(calls[1], 'https://12345.axiscare.com' + next);
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.census.value, 1);
});
test('extra pagination controls cannot hide a changed date, record filter, or token destination', async () => {
  const paths = [
    '/api/visits?offset=100&clientAdminIds=3',
    '/api/visits?limit=100&caregiverClassLabels=Active',
    '/api/visits?cursor=opaque&regionNames=Other',
    '/api/visits?startAfterId=next&verified=false',
    '/api/visits?page=2&assigned=0',
    '/api/visits?cursor=next&clientIds%5B%5D=1',
    '/api/visits?cursor=next&startDate=2024-04-06&startDate=2024-04-10',
    '/api/visits?cursor=next&endDate=2024-04-30',
    '/api/schedules?cursor=next',
    'https://other.example/api/visits?cursor=next',
    'https://user:password@12345.axiscare.com/api/visits?cursor=next',
    'http://12345.axiscare.com/api/visits?cursor=next'
  ];
  for (const nextPage of paths) {
    const store = memoryStore(); let calls = 0;
    await assert.rejects(getSchedulingDefaults({ store, env, start: '2024-04-07', fetchImpl: async () => { calls++; return response('visits', [visit], nextPage); } }), /pagination|window/);
    assert.equal(calls, 1); assert.equal(store.records.size, 0);
  }
});
test('reordered query fields and URL fragments cannot evade repeated-page detection', async () => {
  const paths = ['/api/visits?endDate=2024-04-14&startDate=2024-04-06', '/api/visits?startDate=2024-04-06&endDate=2024-04-14#another-page'];
  for (const nextPage of paths) {
    let calls = 0;
    await assert.rejects(getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async () => { calls++; return response('visits', [visit], nextPage); } }), /repeating/);
    assert.equal(calls, 1);
  }
});
test('the pagination fix bypasses previously cached scheduling warnings without touching saved reports', async () => {
  const store = memoryStore(), newKey = schedulingCacheKey(env, '2024-04-07'), oldKey = newKey.replace('/v6/', '/v5/');
  await store.setJSON(oldKey, { payloadVersion: 1, start: '2024-04-07', method: 'scheduled-visits-v1', calculatedAt: new Date().toISOString(), metrics: { billable: { value: 0, blocked: true, reasons: ['unsupported scheduling pagination parameter'] } } });
  const savedReport = { values: { billable: { value: 42 } }, notes: 'Saved report' };
  await store.setJSON('entries/scheduling/weekly/2024-04-07', savedReport);
  let calls = 0;
  const result = await getSchedulingDefaults({ store, env, start: '2024-04-07', fetchImpl: async url => { calls++; return url.includes('/visits') ? response('visits', [visit]) : response('schedules', [schedule]); } });
  assert.equal(calls, 2); assert.equal(result.cached, false); assert.equal(result.metrics.billable.value, 8);
  assert.ok(store.records.has(newKey)); assert.ok(store.records.has(oldKey));
  assert.deepEqual(store.records.get('entries/scheduling/weekly/2024-04-07').data, savedReport);
});
test('referenced schedules are fetched by ID without a reporting-date filter', async () => {
  const lookups = [];
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', [visit]);
    const query = new URL(url).searchParams; lookups.push(query);
    return response('schedules', query.get('scheduleIds') === '1' && !query.has('startDate') && !query.has('endDate') ? [schedule] : []);
  } });
  assert.equal(lookups.length, 1); assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 8);
  assert.equal(result.metrics.billable.blocked, false);
  assert.deepEqual(result.scheduleLookup, { requested: 1, found: 1, unavailable: 0, requests: 1, fallbackRequests: 0 });
});
test('one unavailable schedule in a batch does not hide the other schedules or complete people counts', async () => {
  const visits = [1, 2, 3].map(id => ({ ...visit, id: 's=' + id + ':d=2024-04-08', client: { id }, caregiver: { id } }));
  const queries = [];
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', visits);
    const ids = new URL(url).searchParams.get('scheduleIds').split(','); queries.push(ids);
    return ids.includes('3') ? new Response('{}', { status: 404 }) : response('schedules', ids.map(id => ({ ...schedule, scheduleId: Number(id) })));
  } });
  assert.ok(queries.some(ids => ids.join(',') === '1,2,3')); assert.ok(queries.some(ids => ids.join(',') === '3'));
  assert.equal(result.scheduleLookup.requested, 3); assert.equal(result.scheduleLookup.found, 2); assert.equal(result.scheduleLookup.unavailable, 1);
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
  assert.equal(result.metrics.billable.reviewVisitCount, 1); assert.equal(result.metrics.payroll.reviewVisitCount, 1);
  assert.equal(result.metrics.census.value, 3); assert.equal(result.metrics['active-caregivers'].value, 3);
  assert.equal(result.metrics.census.blocked, false); assert.equal(result.metrics['active-caregivers'].blocked, false);
});
test('ID lookup pagination can echo the requested set but cannot narrow it or leave the agency endpoint', async () => {
  const visits = [1, 2].map(id => ({ ...visit, id: 's=' + id + ':d=2024-04-08' }));
  for (const next of ['/api/schedules?scheduleIds=2%2C1&cursor=next', '/api/schedules?scheduleIds=2&cursor=next', 'https://other.example/api/schedules?scheduleIds=1%2C2']) {
    let requests = 0;
    const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
      assert.equal(new URL(url).origin, 'https://12345.axiscare.com');
      if (url.includes('/visits')) return response('visits', visits);
      return ++requests === 1 ? response('schedules', [schedule], next) : response('schedules', [{ ...schedule, scheduleId: 2 }]);
    } });
    if (next.includes('2%2C1')) { assert.equal(requests, 2); assert.equal(result.metrics.billable.blocked, false); assert.equal(result.metrics.billable.value, 16); }
    else { assert.equal(requests, 1); assert.equal(result.metrics.billable.blocked, true); assert.equal(result.scheduleLookup.found, 0); }
    assert.equal(result.metrics.census.blocked, false);
  }
});
test('ID lookups ignore unrequested schedule records and preserve unknown eligibility warnings', async () => {
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => url.includes('/visits') ? response('visits', [visit]) : response('schedules', [{ ...schedule, scheduleId: 99 }]) });
  assert.equal(result.scheduleLookup.found, 0); assert.equal(result.scheduleLookup.unavailable, 1);
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
});
test('schedule lookups have a bounded request count while preserving complete census values', async () => {
  const visits = Array.from({ length: 108 }, (_, n) => ({ ...visit, id: 's=' + (n + 1) + ':d=2024-04-08', client: { id: n + 1 }, caregiver: { id: n + 1 } }));
  let lookups = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', visits);
    lookups++; return new Response('{}', { status: 404 });
  } });
  assert.equal(lookups, 32); assert.equal(result.scheduleLookup.requests, 32);
  assert.equal(result.metrics.census.value, 108); assert.equal(result.metrics['active-caregivers'].value, 108);
  assert.equal(result.metrics.billable.blocked, true); assert.match(result.metrics.billable.reasons[0], /per-refresh limit/);
});
test('removed and outside-week visits do not cause unnecessary schedule lookups', async () => {
  let requests = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    requests++; assert.ok(url.includes('/visits'));
    return response('visits', [{ ...visit, removed: true }, { ...visit, id: 's=2:d=2024-04-14', scheduledStartDate: '2024-04-14T09:00:00-04:00', scheduledEndDate: '2024-04-14T17:00:00-04:00' }]);
  } });
  assert.equal(requests, 1); assert.equal(result.scheduleLookup.requested, 0);
  assert.ok(Object.values(result.metrics).every(metric => metric.value === 0 && !metric.blocked));
});
test('rejected schedule-ID batches are split into smaller requests without losing valid schedules', async () => {
  const visits = [1, 2, 3].map(id => ({ ...visit, id: 's=' + id + ':d=2024-04-08', client: { id }, caregiver: { id } }));
  let rejections = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    const query = new URL(url).searchParams;
    if (url.includes('/visits')) return response('visits', visits);
    assert.ok(query.has('scheduleIds'));
    const ids = query.get('scheduleIds').split(',');
    if (ids.length > 1) { rejections++; return new Response('{}', { status: 422 }); }
    return response('schedules', ids.map(id => ({ ...schedule, scheduleId: Number(id) })));
  } });
  assert.equal(rejections, 2); assert.equal(result.scheduleLookup.found, 3); assert.equal(result.scheduleLookup.fallbackRequests, 0);
  assert.equal(result.metrics.billable.blocked, false); assert.equal(result.metrics.billable.value, 24); assert.equal(result.warnings.length, 0);
});
test('a dated-catalog fallback recovers matching references when ID-mode requests are rejected', async () => {
  let fallback = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    const query = new URL(url).searchParams;
    if (url.includes('/visits')) return response('visits', [visit]);
    if (query.has('scheduleIds')) return new Response('{}', { status: 400 });
    fallback++; assert.equal(query.get('startDate'), '2024-04-06'); assert.equal(query.get('endDate'), '2024-04-14');
    return response('schedules', [schedule, { ...schedule, scheduleId: 999 }]);
  } });
  assert.equal(fallback, 1); assert.equal(result.scheduleLookup.fallbackRequests, 1); assert.equal(result.scheduleLookup.found, 1);
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.billable.blocked, false); assert.equal(result.warnings.length, 0);
});
test('unresolved schedule requests report HTTP status and request mode without response-body details', async () => {
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => url.includes('/visits') ? response('visits', [visit]) : new Response('PRIVATE_UPSTREAM_DETAILS', { status: 422 }) });
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
  assert.match(result.metrics.billable.reasons[0], /by schedule ID.*HTTP 422/); assert.match(result.metrics.billable.reasons[0], /by date range.*HTTP 422/);
  assert.ok(!JSON.stringify(result).includes('PRIVATE_UPSTREAM_DETAILS')); assert.equal(result.metrics.census.blocked, false);
});
test('schedule rate-limit responses do not trigger batch splitting or additional catalog requests', async () => {
  let requests = 0;
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', [visit]);
    requests++; return new Response('{}', { status: 429 });
  } });
  assert.equal(requests, 1); assert.equal(result.scheduleLookup.fallbackRequests, 0);
  assert.match(result.metrics.billable.reasons[0], /HTTP 429/);
});
test('a rejected single reference can be recovered with the documented combined ID and date filters', async () => {
  const queries = [];
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', [visit]);
    const query = new URL(url).searchParams; queries.push(query);
    assert.equal(query.get('scheduleIds'), '1');
    if (!query.has('startDate')) return new Response(JSON.stringify({ errors: ['startDate and endDate are required: PRIVATE_VALUE'] }), { status: 422 });
    assert.equal(query.get('startDate'), '2024-04-06'); assert.equal(query.get('endDate'), '2024-04-14');
    return response('schedules', [schedule]);
  } });
  assert.equal(queries.length, 2); assert.equal(result.scheduleLookup.found, 1); assert.equal(result.scheduleLookup.fallbackRequests, 0);
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.billable.blocked, false); assert.equal(result.warnings.length, 0);
});
test('18 zero-reference visits bypass parent lookups and report unavailable read flags without exposing records', async () => {
  const visits = Array.from({ length: 18 }, (_, index) => ({ ...visit, id: 'v=' + (index + 1) + ':s=0:d=2024-04-08' }));
  let detailReads = 0;
  const store = memoryStore();
  const result = await getSchedulingDefaults({ store, env, start: '2024-04-07', fetchImpl: async url => {
    const path = new URL(url).pathname;
    if (path === '/api/visits') return response('visits', visits);
    assert.ok(path.startsWith('/api/visits/')); detailReads++;
    const row = visits.find(visit => visit.id === decodeURIComponent(path.slice('/api/visits/'.length)));
    return new Response(JSON.stringify({ results: { ...row, chargeRate: 0, billableRateMode: 'Hourly', memo: { text: 'PRIVATE_DETAILS' } }, errors: [] }));
  } });
  assert.equal(detailReads, 18); assert.equal(result.scheduleLookup.requested, 0); assert.equal(result.scheduleLookup.unavailable, 0);
  assert.equal(result.visitSettingsLookup.returned, 18); assert.equal(result.standaloneEligibility.visits, 18);
  assert.equal(result.standaloneEligibility.billingFlagsAvailable, 0); assert.equal(result.standaloneEligibility.payrollFlagsAvailable, 0);
  for (const field of ['billable', 'payroll']) {
    assert.equal(result.metrics[field].blocked, true); assert.equal(result.metrics[field].reviewVisitCount, 18);
    assert.match(result.metrics[field].reasons.join(' '), /zero schedule reference.*explicit do-not/);
    assert.doesNotMatch(result.metrics[field].reasons.join(' '), /HTTP 422|scheduleIds/);
  }
  assert.equal(result.metrics.census.value, 1); assert.equal(result.metrics['active-caregivers'].value, 1);
  const serialized = JSON.stringify([result, [...store.records]]);
  for (const value of ['PRIVATE_', '"scheduleId"', '"caregiverId"', visits[0].id, 'chargeRate', 'billableRateMode']) assert.ok(!serialized.includes(value));
});
test('carry-in visits neither request schedules nor block start-week hour defaults', async () => {
  const carry = { ...visit, id: 's=99:d=2024-04-06', scheduledStartDate: '2024-04-06T23:00:00-04:00', scheduledEndDate: '2024-04-07T03:00:00-04:00', client: { id: 99 }, caregiver: { id: 99 } };
  const overnight = { ...visit, scheduledStartDate: '2024-04-13T22:00:00-04:00', scheduledEndDate: '2024-04-14T06:00:00-04:00' };
  const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
    if (url.includes('/visits')) return response('visits', [carry, overnight]);
    assert.equal(new URL(url).searchParams.get('scheduleIds'), '1'); return response('schedules', [schedule]);
  } });
  assert.equal(result.includedVisits, 2); assert.equal(result.hourVisits, 1);
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 8);
  assert.equal(result.metrics.census.value, 2); assert.ok(Object.values(result.metrics).every(metric => !metric.blocked));
});
test('permission and rate-limit failures on a combined-filter retry stop further schedule requests', async () => {
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const result = await getSchedulingDefaults({ store: memoryStore(), env, start: '2024-04-07', fetchImpl: async url => {
      if (url.includes('/visits')) return response('visits', [visit]);
      calls++; return new Response('{}', { status: calls === 1 ? 422 : status });
    } });
    assert.equal(calls, 2); assert.equal(result.scheduleLookup.fallbackRequests, 0);
    assert.equal(result.metrics.billable.blocked, true); assert.match(result.metrics.billable.reasons.join(' '), new RegExp('HTTP ' + status));
  }
});
