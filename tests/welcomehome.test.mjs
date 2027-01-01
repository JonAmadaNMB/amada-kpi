import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
import { getMarketingDefaults, getWelcomeHomeOptions, parseWelcomeHomeCSV, welcomeHomeCacheKey } from '../server/welcomehome.mjs';
import { createHandler } from '../server/api-core.mjs';
const env = { APP_ACCESS_CODE: 'short', SESSION_SECRET: 'session-secret-at-least-32-characters-long', WELCOMEHOME_API_TOKEN: 'mock-welcomehome-token-not-live' };
const settings = { communityIds: [1], interactionTypeIds: [], assessmentTypeIds: [2], saleDateColumn: 'sale_entered_at' };
const start = '2024-04-07';
const [interactions, leads, assessments, agreements] = D.MARKETING_IDS;
const activity = (id, completedAt, typeId = 1, extra = {}) => ({ id, communityId: 1, completedAt, typeId, discarded: false, ...extra });
const prospect = (id, createdAt, extra = {}) => ({ id, communityId: 1, createdAt, saleDate: '', status: 'open', discarded: false, merged: false, ...extra });
const calculate = (extra = {}) => D.calculateMarketingDefaults({ start, settings, ...extra });
const csv = rows => rows.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n';
const activityCSV = (rows = []) => csv([['id', 'community_id', 'completed_at', 'activity_type_id', 'discarded_at', 'notes'], ...rows.map(row => [row.id, row.communityId, row.completedAt, row.typeId, row.discarded ? '2024-04-20T00:00:00Z' : '', 'PRIVATE, "NOTES"\nSECOND LINE'])]);
const prospectCSV = (rows = [], saleHeader = 'sale_entered_at') => csv([['id', 'community_id', 'created_at', 'status', 'discarded_at', 'merged_into_prospect_id', saleHeader, 'first_name'], ...rows.map(row => [row.id, row.communityId, row.createdAt, row.status, row.discarded ? '2024-05-01T00:00:00Z' : '', row.merged ? 999 : '', row.saleDate, 'PRIVATE_NAME'])]);
const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
function memoryStore() {
  const records = new Map(); let sequence = 0;
  return { records, async getWithMetadata(key) { return records.get(key) || null; }, async setJSON(key, data, options = {}) { const old = records.get(key); if (options.onlyIfNew && old || options.onlyIfMatch && old?.etag !== options.onlyIfMatch) return { modified: false }; const etag = String(++sequence); records.set(key, { data: structuredClone(data), etag }); return { modified: true, etag }; }, async *list() { yield { blobs: [...records.keys()].filter(key => key.startsWith('entries/')).map(key => ({ key })) }; } };
}
function provider({ activities = [], prospects = [], types = [{ id: 2, name: 'Assessment' }], calls = [], custom } = {}) {
  return async (url, options) => {
    const parsed = new URL(url); calls.push({ url: parsed, options });
    assert.equal(parsed.origin, 'https://crm.welcomehomesoftware.com'); assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Token token=' + env.WELCOMEHOME_API_TOKEN);
    const override = custom?.(parsed, options); if (override) return override;
    if (parsed.pathname === '/api/activity_types') return json(types);
    if (parsed.pathname === '/api/communities') return json([{ id: 1, name: 'North Myrtle Beach', personalEmail: 'PRIVATE_EMAIL' }]);
    if (parsed.pathname.endsWith('/Activities')) { assert.ok(!parsed.searchParams.has('filters[created_at_after]')); return new Response(activityCSV(activities)); }
    if (parsed.pathname.endsWith('/Prospects')) return new Response(prospectCSV(prospects));
    throw Error('Unexpected provider path: ' + parsed.pathname);
  };
}
test('weekly marketing counts use completion and creation dates with Eastern inclusive/exclusive boundaries', () => {
  const result = calculate({ activities: [activity(1, '2024-04-07T04:00:00Z'), activity(2, '2024-04-14T03:59:59.999Z', 2), activity(3, '2024-04-14T04:00:00Z', 2), activity(4, null, 2), activity(5, '2024-04-08T12:00:00Z', 2, { discarded: true })], prospects: [prospect(1, '2024-04-07T04:00:00Z', { saleDate: '2024-04-13' }), prospect(2, '2024-04-14T03:59:59Z', { status: 'closed' }), prospect(3, '2024-04-14T04:00:00Z')] });
  assert.equal(result.metrics[interactions].value, 2); assert.equal(result.metrics[assessments].value, 1);
  assert.equal(result.metrics[leads].value, 2); assert.equal(result.metrics[agreements].value, 1);
  assert.ok(Object.values(result.metrics).every(metric => !metric.blocked));
});
test('Sale stage alone never becomes a weekly sale count; generic timestamps cannot be mapped', () => {
  const result = calculate({ settings: { ...settings, saleDateColumn: '' }, prospects: [prospect(1, '2024-04-08T12:00:00Z', { stageId: 99, updatedAt: '2024-04-09T12:00:00Z', statusChangedAt: '2024-04-09T12:00:00Z' })] });
  assert.equal(result.metrics[agreements].blocked, true); assert.match(result.metrics[agreements].reasons.join(' '), /no documented Sale-entry date/);
  assert.equal(result.metrics[leads].blocked, false);
  for (const saleDateColumn of ['updated_at', 'created_at', 'Stage Changed At', 'statusChangedAt']) assert.throws(() => D.validateWelcomeHomeSettings({ ...settings, saleDateColumn }), /retained Sale milestone/);
});
test('a retained Sale date includes older leads even after a later stage or status change', () => {
  const result = calculate({ prospects: [prospect(1, '2023-01-01T00:00:00Z', { saleDate: '2024-04-08', status: 'moved_in', stageId: 999 }), prospect(2, '2024-04-09T12:00:00Z', { saleDate: '2024-04-06' })] });
  assert.equal(result.metrics[agreements].value, 1); assert.equal(result.metrics[leads].value, 1);
});
test('drafts, merged and discarded records are excluded; identical IDs count once and conflicts withhold affected fields', () => {
  const a = activity(1, '2024-04-08T12:00:00Z', 2), p = prospect(1, '2024-04-08T12:00:00Z');
  const result = calculate({ activities: [a, a], prospects: [p, p, prospect(2, p.createdAt, { status: 'draft' }), prospect(3, p.createdAt, { merged: true }), prospect(4, p.createdAt, { discarded: true }), prospect(5, p.createdAt, { communityId: 2 })] });
  assert.equal(result.metrics[interactions].value, 1); assert.equal(result.metrics[leads].value, 1);
  const conflict = calculate({ activities: [a, { ...a, typeId: 1 }], prospects: [p] });
  assert.equal(conflict.metrics[interactions].blocked, true); assert.equal(conflict.metrics[assessments].blocked, true); assert.equal(conflict.metrics[leads].blocked, false);
});
test('selected interaction types, missing assessment mappings and malformed source dates affect only relevant KPIs', () => {
  const result = calculate({ settings: { ...settings, interactionTypeIds: [1] }, assessmentTypeIds: [], activities: [activity(1, '2024-04-08T12:00:00Z', 2), activity(2, '2024-04-08T12:00:00Z', 1)] });
  assert.equal(result.metrics[interactions].value, 1); assert.equal(result.metrics[assessments].blocked, true);
  const bad = calculate({ activities: [activity(1, 'bad timestamp', undefined)], prospects: [prospect(1, 'bad timestamp', { saleDate: '2024-04-09' })] });
  assert.equal(bad.metrics[interactions].blocked, true); assert.equal(bad.metrics[leads].blocked, true); assert.equal(bad.metrics[agreements].blocked, false);
});
test('UTC export timestamps, explicit offsets, subsecond precision and DST week boundaries remain stable', () => {
  for (const raw of ['2024-04-08 12:00:00 UTC', '2024-04-08T12:00:00 UTC', '2024-04-08 12:00:00 +0000', '2024-04-08T12:00:00.000000Z', '2024-04-08 12:00:00']) assert.equal(D.welcomeHomeTimestamp(raw), Date.parse('2024-04-08T12:00:00Z'));
  assert.ok(Number.isNaN(D.welcomeHomeTimestamp('2024-02-30 12:00:00 UTC')));
  const result = calculate({ start: '2024-03-10', activities: [activity(1, '2024-03-10T05:00:00Z'), activity(2, '2024-03-17T03:59:59Z'), activity(3, '2024-03-17T04:00:00Z')] });
  assert.equal(result.metrics[interactions].value, 2);
});
test('CSV handles BOM, embedded commas, quotes and newlines, and rejects incomplete or ambiguous rows', () => {
  const parsed = parseWelcomeHomeCSV('\ufeff' + csv([['ID', 'Created At', 'Notes'], [1, '2024-04-08', 'comma, quote "hello"\nand newline']]));
  assert.deepEqual(parsed.headers, ['id', 'created_at', 'notes']); assert.equal(parsed.rows[0][2], 'comma, quote "hello"\nand newline');
  for (const raw of ['', 'id,ID\n1,2', 'id,name\n1', 'id,name\n1,"unterminated', 'id,name\n1,"bad"text']) assert.throws(() => parseWelcomeHomeCSV(raw), /CSV|columns/);
});
test('provider exports are scoped and paginated, retain early-created completed activities, and cache no personal records', async () => {
  const calls = [], store = memoryStore(), a = activity(1, '2024-04-08T12:00:00Z', 2), p = prospect(1, '2024-04-09T12:00:00Z', { saleDate: '2024-04-10' });
  const fetchImpl = provider({ activities: [a], prospects: [p], calls, custom: url => url.pathname.endsWith('/Activities') && !url.searchParams.has('cursor') ? new Response(activityCSV([a]), { headers: { Link: '</api/exports/community/1/table/Activities?cursor=next>; rel="next"' } }) : null });
  const args = { store, env, start, settings, fetchImpl }, result = await getMarketingDefaults(args);
  assert.equal(result.metrics[assessments].value, 1); assert.equal(result.metrics[leads].value, 1); assert.equal(result.metrics[agreements].value, 1);
  assert.equal(calls.length, 3); assert.equal((await getMarketingDefaults(args)).cached, true); assert.equal(calls.length, 3);
  await getMarketingDefaults({ ...args, refresh: true }); assert.equal(calls.length, 6);
  const serialized = JSON.stringify([result, [...store.records]]);
  for (const value of ['PRIVATE_', env.WELCOMEHOME_API_TOKEN, 'completedAt', 'createdAt', 'saleDate', 'communityId', '"prospects"', '"activities"']) assert.ok(!serialized.includes(value));
});
test('new lead requests pad creation boundaries only when no Sale milestone needs the full prospect history', async () => {
  const calls = [], result = await getMarketingDefaults({ store: memoryStore(), env, start, settings: { ...settings, saleDateColumn: '' }, fetchImpl: provider({ calls }) });
  const query = calls.find(call => call.url.pathname.endsWith('/Prospects')).url.searchParams;
  assert.equal(query.get('filters[created_at_after]'), '2024-04-07T03:59:59.000Z'); assert.equal(query.get('filters[created_at_before]'), '2024-04-14T04:00:01.000Z');
  assert.equal(result.metrics[agreements].blocked, true); assert.equal(result.metrics[leads].value, 0); assert.equal(result.metrics[leads].blocked, false);
});
test('exact unique Assessment type detection works, while missing or duplicate type names do not imply zero assessments', async () => {
  for (const types of [[{ id: 2, name: 'Assessment' }], [], [{ id: 2, name: 'Assessment' }, { id: 3, name: 'Assessment' }]]) {
    const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings: { ...settings, assessmentTypeIds: [] }, fetchImpl: provider({ types, activities: [activity(1, '2024-04-08T12:00:00Z', 2)] }) });
    assert.equal(result.metrics[assessments].blocked, types.length !== 1); assert.equal(result.metrics[interactions].blocked, false);
    if (types.length === 1) assert.equal(result.metrics[assessments].value, 1);
  }
});
test('unsafe, repeating and narrowed pagination cannot leak tokens or become partial complete counts', async () => {
  const path = '/api/exports/community/1/table/Activities';
  for (const link of ['https://other.example' + path + '?cursor=x', 'http://crm.welcomehomesoftware.com' + path, '/api/exports/community/2/table/Activities?cursor=x', path + '?limit=1000', path + '?cursor=x&filters[activity_type_id]=1']) {
    let activityCalls = 0;
    const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings, fetchImpl: provider({ custom: url => {
      if (url.pathname !== path) return null;
      activityCalls++; return new Response(activityCSV([activity(1, '2024-04-08T12:00:00Z')]), { headers: { Link: '<' + link + '>; rel="next"' } });
    } }) });
    assert.equal(activityCalls, 1); assert.equal(result.metrics[interactions].blocked, true); assert.equal(result.metrics[assessments].blocked, true); assert.equal(result.metrics[leads].blocked, false);
  }
});
test('failed or malformed exports preserve independent source defaults and never cache provider error bodies', async () => {
  for (const response of [new Response('PRIVATE_BODY', { status: 403 }), new Response('id,completed_at\n1,bad'), new Response(activityCSV([activity(1, '2024-04-08T12:00:00Z', 2, { communityId: 2 })]))]) {
    const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings, fetchImpl: provider({ custom: url => url.pathname.endsWith('/Activities') ? response : null }) });
    assert.equal(result.metrics[interactions].blocked, true); assert.equal(result.metrics[leads].blocked, false); assert.ok(!JSON.stringify(result).includes('PRIVATE_BODY'));
  }
});
test('a missing verified Sale column blocks Sale only; current stage and created dates cannot replace it', async () => {
  const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings, fetchImpl: provider({ prospects: [prospect(1, '2024-04-08T12:00:00Z')], custom: url => url.pathname.endsWith('/Prospects') ? new Response(prospectCSV([prospect(1, '2024-04-08T12:00:00Z')], 'different_column')) : null }) });
  assert.equal(result.metrics[agreements].blocked, true); assert.match(result.metrics[agreements].reasons.join(' '), /column is absent/); assert.equal(result.metrics[leads].blocked, false);
});
test('unknown discard or merge values and missing disposition columns cannot silently shrink counts to zero', async () => {
  const p = prospect(1, '2024-04-08T12:00:00Z');
  const bodies = [csv([['id', 'community_id', 'created_at', 'status'], [1, 1, p.createdAt, 'open']]), csv([['id', 'created_at', 'status', 'discarded_at', 'merged_into_prospect_id'], [1, p.createdAt, 'open', 'null', '']]), csv([['id', 'created_at', 'status', 'discarded_at', 'merged_into_prospect_id'], [1, p.createdAt, 'open', '', 'null']])];
  for (const body of bodies) {
    const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings, fetchImpl: provider({ custom: url => url.pathname.endsWith('/Prospects') ? new Response(body) : null }) });
    assert.equal(result.metrics[leads].blocked, true); assert.equal(result.metrics[agreements].blocked, true); assert.equal(result.metrics[interactions].blocked, false);
  }
});
test('scope, mapping and token changes isolate caches, while optional credentials and empty scope remain safe', async () => {
  assert.notEqual(welcomeHomeCacheKey(env, start, settings), welcomeHomeCacheKey({ ...env, WELCOMEHOME_API_TOKEN: 'different-token' }, start, settings));
  assert.notEqual(welcomeHomeCacheKey(env, start, settings), welcomeHomeCacheKey(env, start, { ...settings, assessmentTypeIds: [3] }));
  assert.equal((await getMarketingDefaults({ store: memoryStore(), env: {}, start, settings })).configured, false);
  let calls = 0;
  const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings: D.welcomeHomeSettings(), fetchImpl: async () => { calls++; throw Error('No unscoped request allowed.'); } });
  assert.equal(calls, 0); assert.ok(Object.values(result.metrics).every(metric => metric.blocked));
  for (const bad of ['2024-04-08', '2024-02-30', '2099-01-04']) await assert.rejects(getMarketingDefaults({ store: memoryStore(), env, start: bad, settings }), /completed/);
});
test('account choices expose only business labels and IDs', async () => {
  const result = await getWelcomeHomeOptions({ env, fetchImpl: provider() });
  assert.deepEqual(result.communities, [{ id: 1, name: 'North Myrtle Beach' }]); assert.deepEqual(result.activityTypes, [{ id: 2, name: 'Assessment' }]);
  assert.ok(!JSON.stringify(result).includes('PRIVATE_EMAIL')); assert.equal((await getWelcomeHomeOptions({ env: {} })).configured, false);
});
test('a failed second community cannot turn the first community into an apparently complete agency total', async () => {
  const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings: { ...settings, communityIds: [1, 2] }, fetchImpl: provider({ activities: [activity(1, '2024-04-08T12:00:00Z')], custom: url => url.pathname === '/api/exports/community/2/table/Activities' ? new Response('PRIVATE_FAILURE', { status: 500 }) : null }) });
  assert.equal(result.metrics[interactions].blocked, true); assert.equal(result.metrics[interactions].value, 0);
  assert.equal(result.metrics[leads].blocked, false); assert.ok(!JSON.stringify(result).includes('PRIVATE_FAILURE'));
});
test('a bounded page limit never treats a truncated activity history as a complete report', async () => {
  let pages = 0;
  const result = await getMarketingDefaults({ store: memoryStore(), env, start, settings, fetchImpl: provider({ custom: url => {
    if (!url.pathname.endsWith('/Activities')) return null;
    pages++; return new Response(activityCSV([activity(pages, '2024-04-08T12:00:00Z')]), { headers: { Link: '<' + url.pathname + '?cursor=' + pages + '>; rel="next"' } });
  } }) });
  assert.equal(pages, 100); assert.equal(result.metrics[interactions].blocked, true); assert.match(result.metrics[interactions].reasons.join(' '), /refresh limit/);
  assert.equal(result.metrics[leads].blocked, false);
});
test('marketing routes require shared access, and saved sources and historical goals reflect verified defaults', async () => {
  const store = memoryStore(), config = D.defaultConfig(); config.welcomeHome = settings;
  await store.setJSON('configuration', config);
  let calls = 0; const fetchProvider = provider({ activities: [activity(1, '2024-04-08T12:00:00Z', 2)], prospects: [prospect(1, '2024-04-08T12:00:00Z', { saleDate: '2024-04-09' })] });
  const handler = createHandler({ getStore: () => store, env, fetchImpl: (...args) => { calls++; return fetchProvider(...args); } });
  const request = (path, method = 'GET', body, cookie = '') => new Request('https://care.example/api/' + path, { method, headers: { Origin: 'https://care.example', 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await handler(request('marketing?start=' + start))).status, 401); assert.equal(calls, 0);
  const cookie = (await handler(request('session', 'POST', { code: env.APP_ACCESS_CODE }))).headers.get('set-cookie').split(';')[0];
  const state = await (await handler(request('state', 'GET', undefined, cookie))).json(); assert.equal(state.integrations.welcomeHome, true); assert.ok(!JSON.stringify(state).includes(env.WELCOMEHOME_API_TOKEN));
  const defaults = await (await handler(request('marketing?start=' + start, 'GET', undefined, cookie))).json(); assert.equal(defaults.metrics[assessments].value, 1);
  const entry = { roleId: 'marketing', cadence: 'weekly', start, values: { [interactions]: { value: 1 }, [leads]: { value: 0 }, [assessments]: { value: 1 } }, notes: '', goals: { [interactions]: { min: 999 } } };
  const saved = await (await handler(request('entry', 'PUT', { entry, configRevision: state.configRevision }, cookie))).json();
  assert.equal(saved.entry.retentionSources[interactions].source, 'WelcomeHome'); assert.equal(saved.entry.retentionSources[leads].source, 'Manual entry');
  assert.equal(saved.entry.retentionSources[assessments].method, 'welcomehome-assessments-completed-v1'); assert.equal(saved.entry.goals[interactions].min, null);
  const stale = await handler(request('entry', 'PUT', { entry, configRevision: state.configRevision }, cookie)); assert.equal(stale.status, 409);
});
test('configuration upgrade adds four marketing counts once and preserves existing goals, archives and report values', () => {
  const old = D.defaultConfig(); old.metrics = old.metrics.filter(metric => !D.MARKETING_IDS.includes(metric.id)); delete old.welcomeHome;
  old.metrics.find(metric => metric.id === 'referrals').goal.min = 7;
  const upgraded = D.upgradeConfig(old); upgraded.metrics.find(metric => metric.id === interactions).active = false;
  assert.equal(upgraded.metrics.find(metric => metric.id === 'referrals').goal.min, 7); assert.deepEqual(D.upgradeConfig(upgraded), upgraded);
  assert.doesNotThrow(() => D.validateConfig(upgraded, old));
  assert.throws(() => D.validateWelcomeHomeSettings({ ...settings, API_TOKEN: 'not-allowed' }), /token only/);
});
