// Exercises the actual frontend prefill controller with a small form/DOM stub.
// Layout and pointer interactions still need a browser check after deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import * as D from '../public/domain.js';
const settle = () => new Promise(resolve => setImmediate(resolve));
const defaults = (month, numerator = 3, denominator = 5) => ({ configured: true, source: 'AxisCare', month, method: 'formal-termination-v1', calculatedAt: new Date().toISOString(), issues: {}, metrics: Object.fromEntries(D.RETENTION_IDS.map(id => [id, { numerator, denominator, rate: numerator / denominator * 100, blocked: false }])) });
async function fixture(fetchImpl) {
  const nodes = new Map(), fields = new Map(), listeners = new Map();
  const input = initial => { let value = String(initial); return { get value() { return value; }, set value(next) { value = String(next); } }; };
  for (const id of D.RETENTION_IDS) for (const suffix of ['numerator', 'denominator']) fields.set(id + '__' + suffix, input(''));
  for (const id of ['time-to-hire', 'time-to-hire-weekly']) for (const suffix of ['numerator', 'denominator']) fields.set(id + '__' + suffix, input(''));
  for (const id of D.SCHEDULING_IDS) fields.set(id + '__value', input(''));
  fields.set('hired__value', input('')); fields.set('hired-weekly__value', input('')); fields.set('engagement__value', input('')); fields.set('notes', input(''));
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', value: '', textContent: '', isConnected: true, classList: { add() {}, remove() {} }, focus() {} }); return nodes.get(selector); };
  let sourceRows = [];
  const setSourceRows = rows => { sourceRows = rows.map(row => { const name = input(row.name), count = input(row.count); return { querySelector: selector => selector.includes('"name"') ? name : count }; }); };
  setSourceRows([{ name: '', count: '' }]);

  const decode = value => value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  for (const id of ['sources', 'sources-weekly']) Object.defineProperty(node('.source-rows[data-metric="' + id + '"]'), 'innerHTML', { get: () => '', set: html => {
    const rows = [...html.matchAll(/<div class="source-row">([\s\S]*?)<\/div>/g)].map(match => ({ name: decode(match[1].match(/data-source="name" value="([^"]*)"/)[1]), count: match[1].match(/data-source="count" value="([^"]*)"/)[1] })); setSourceRows(rows);
  } });
  node('#entry-form').elements = { namedItem: key => fields.get(key) ?? null, notes: fields.get('notes') };
  const document = { querySelector: node, querySelectorAll: selector => /^\.source-rows\[data-metric="sources(?:-weekly)?"\] \.source-row$/.test(selector) ? sourceRows : [], addEventListener: (type, fn) => listeners.set(type, fn), body: node('body'), activeElement: node('active') };
  const context = vm.createContext({ D, BRAND_LOGO: '/amada-logo-placeholder.svg', document, localStorage: { getItem: () => null, setItem() {} }, URLSearchParams, location: { search: '?demo=1' }, crypto: webcrypto, structuredClone, console, fetch: fetchImpl, setTimeout: () => 0, clearTimeout() {}, window: { addEventListener() {} } });
  const app = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  vm.runInContext(app + '\nglobalThis.ui = { state, entryView, loadRetentionDefaults, getEntryDraft, currentSourceRows, dashboard, loadDashboardSources, sourcesChart, loadSchedulingDefaults, updateDynamicGoals, entryWeeklyAverages };', context);
  const ui = context.ui;
  Object.assign(ui.state, { demo: false, tab: 'entry', entryRole: 'recruiting', cadence: 'monthly', entryStart: '2024-04-01', dirty: false });
  return { ui, node, fields, listeners, setSourceRows };
}
test('monthly report prefill updates blank fields and preserves saved or partially entered counts', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(defaults('2024-04'))));
  f.fields.get('retention-90__numerator').value = '1'; f.fields.get('retention-90__denominator').value = '5';
  f.fields.get('retention-180__numerator').value = '0';
  f.ui.entryView(); await settle();
  assert.equal(Number(f.fields.get('monthly-retention__numerator').value), 3);
  assert.equal(f.fields.get('retention-90__numerator').value, '1');
  assert.equal(f.fields.get('retention-180__numerator').value, '0'); assert.equal(f.fields.get('retention-180__denominator').value, '');
  assert.equal(f.ui.state.dirty, true); assert.match(f.node('#retention-info-retention-90').innerHTML, /Use calculated value/);
});
test('an in-flight response never fills a field the user edited or deliberately cleared', async () => {
  let resolveFetch;
  const f = await fixture(() => new Promise(resolve => { resolveFetch = resolve; }));
  f.ui.entryView();
  const field = { dataset: { kpi: 'retention-90' } };
  const target = { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : field };
  f.listeners.get('input')({ target });
  resolveFetch(new Response(JSON.stringify(defaults('2024-04')))); await settle();
  assert.equal(f.fields.get('retention-90__numerator').value, ''); assert.equal(f.fields.get('retention-90__denominator').value, '');
  assert.equal(Number(f.fields.get('monthly-retention__numerator').value), 3);
});
test('late calculations for another month cannot overwrite the currently selected report', async () => {
  const pending = [];
  const f = await fixture(() => new Promise(resolve => pending.push(resolve)));
  f.ui.entryView(); f.ui.state.entryStart = '2024-05-01'; f.ui.entryView();
  pending[0](new Response(JSON.stringify(defaults('2024-04', 1, 10)))); await settle();
  assert.equal(f.fields.get('monthly-retention__numerator').value, '');
  pending[1](new Response(JSON.stringify(defaults('2024-05', 8, 10)))); await settle();
  assert.equal(Number(f.fields.get('monthly-retention__numerator').value), 8);
});
test('connection failure leaves manual values and report dirtiness unchanged', async () => {
  const f = await fixture(async () => { throw Error('AxisCare connection unavailable'); });
  f.fields.get('retention-90__numerator').value = '2'; f.fields.get('retention-90__denominator').value = '5';
  f.ui.entryView(); await settle();
  assert.equal(f.fields.get('retention-90__numerator').value, '2'); assert.equal(f.ui.state.dirty, false);
  assert.match(f.node('#retention-status').textContent, /manual entry remains available/);
});
test('a refresh completing during a save cannot release the save lock or alter the submitted form', async () => {
  let resolveFetch;
  const f = await fixture(() => new Promise(resolve => { resolveFetch = resolve; }));
  const button = { dataset: { action: 'refresh-retention' }, disabled: false };
  const pendingClick = f.listeners.get('click')({ target: { closest: () => button } });
  f.ui.state.busy = true;
  resolveFetch(new Response(JSON.stringify(defaults('2024-04')))); await pendingClick;
  assert.equal(f.ui.state.busy, true); assert.equal(f.fields.get('monthly-retention__numerator').value, '');
});
const withHiring = (month, rows = [{ name: 'Indeed', count: 2 }, { name: 'Not recorded', count: 1 }]) => ({ ...defaults(month), hiring: { totalHired: rows.reduce((n, r) => n + r.count, 0), sources: rows, sourceCount: rows.length, blocked: false, reasons: [], issues: { missingReferralSources: rows.find(r => r.name === 'Not recorded')?.count ?? 0, typeOnlySources: 0 } } });
test('blank monthly hire and source fields prefill together and serialize all source counts', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(withHiring('2024-04'))));
  f.ui.entryView(); await settle();
  assert.equal(f.fields.get('hired__value').value, '3');
  assert.equal(JSON.stringify(f.ui.currentSourceRows()), JSON.stringify([{ name: 'Indeed', count: '2' }, { name: 'Not recorded', count: '1' }]));
  const entry = f.ui.getEntryDraft(); assert.equal(entry.values.hired.value, 3); assert.equal(entry.values.sources.sources.length, 2);
  assert.doesNotThrow(() => D.validateEntry(entry, D.defaultConfig(), '2025-01-01'));
});
test('saved referral values and a saved zero-source report remain unchanged', async () => {
  for (const sources of [[{ name: 'Manual channel', count: 9 }], []]) {
    const f = await fixture(async () => new Response(JSON.stringify(withHiring('2024-04'))));
    f.ui.state.data.entries['recruiting/monthly/2024-04-01'] = { values: { hired: { value: 9 }, sources: { sources } }, notes: '' };
    f.fields.get('hired__value').value = '9'; f.setSourceRows(sources);
    f.ui.entryView(); await settle();
    assert.equal(f.fields.get('hired__value').value, '9'); assert.equal(f.ui.currentSourceRows().length, sources.length);
    assert.match(f.node('#hiring-info-sources').innerHTML, /Use calculated value/);
  }
});
test('typing a source during an API request preserves it; explicit reapply replaces only that field', async () => {
  let resolveFetch;
  const f = await fixture(() => new Promise(resolve => { resolveFetch = resolve; }));
  f.ui.entryView(); f.setSourceRows([{ name: 'Manual channel', count: '7' }]);
  f.listeners.get('input')({ target: { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'sources' } } } });
  resolveFetch(new Response(JSON.stringify(withHiring('2024-04')))); await settle();
  assert.equal(f.ui.currentSourceRows()[0].name, 'Manual channel');
  const button = { dataset: { action: 'use-hiring', value: 'sources' } };
  await f.listeners.get('click')({ target: { closest: () => button } });
  assert.equal(f.ui.currentSourceRows()[0].name, 'Indeed'); assert.equal(f.fields.get('hired__value').value, '3');
});
test('a month with no hires saves an explicit empty source list and zero hires', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(withHiring('2024-04', []))));
  f.ui.entryView(); await settle();
  const entry = f.ui.getEntryDraft(); assert.equal(entry.values.hired.value, 0); assert.equal(entry.values.sources.sources.length, 0);
  assert.doesNotThrow(() => D.validateEntry(entry, D.defaultConfig(), '2025-01-01'));
});
const weeklyDefaults = (start = '2024-04-07', count = 3) => ({ ...D.calculateWeeklyHiringDefaults([{ id: 1, hireDate: start, referredBy: { name: 'Indeed' } }], start), configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString(), hiring: { ...withHiring('2024-04').hiring, totalHired: count, sources: count ? [{ name: 'Indeed', count }] : [], sourceCount: count ? 1 : 0 } });
test('weekly hiring fields call the Sunday–Saturday endpoint, prefill, and save coherent source rows', async () => {
  let requested;
  const f = await fixture(async path => { requested = path; return new Response(JSON.stringify(weeklyDefaults())); });
  Object.assign(f.ui.state, { cadence: 'weekly', entryStart: '2024-04-07' });
  f.ui.entryView(); await settle();
  assert.equal(requested, '/api/hiring?cadence=weekly&start=2024-04-07&end=2024-04-13');
  assert.equal(f.fields.get('hired-weekly__value').value, '3'); assert.equal(f.fields.get('hired__value').value, '');
  const entry = f.ui.getEntryDraft();
  assert.equal(entry.values['hired-weekly'].value, 3); assert.equal(entry.values['sources-weekly'].sources[0].count, 3);
  assert.doesNotThrow(() => D.validateEntry(entry, D.defaultConfig(), '2025-01-01'));
});
test('weekly default refresh preserves a saved zero and a source edited while the response is pending', async () => {
  let resolve;
  const f = await fixture(() => new Promise(r => { resolve = r; }));
  Object.assign(f.ui.state, { cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('hired-weekly__value').value = '0';
  f.ui.entryView(); f.setSourceRows([{ name: 'Manual', count: '0' }]);
  f.listeners.get('input')({ target: { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'sources-weekly' } } } });
  resolve(new Response(JSON.stringify(weeklyDefaults()))); await settle();
  assert.equal(f.fields.get('hired-weekly__value').value, '0'); assert.equal(f.ui.currentSourceRows()[0].name, 'Manual');
  assert.match(f.node('#hiring-info-hired-weekly').innerHTML, /Use calculated value/);
});
test('a zero-hire week is serialized as zero hires and an explicit empty source list', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(weeklyDefaults('2024-04-07', 0))));
  Object.assign(f.ui.state, { cadence: 'weekly', entryStart: '2024-04-07' });
  f.ui.entryView(); await settle();
  const entry = f.ui.getEntryDraft(); assert.equal(entry.values['hired-weekly'].value, 0); assert.equal(entry.values['sources-weekly'].sources.length, 0);
});
test('late weekly responses cannot populate a later week or a monthly report', async () => {
  const pending = [];
  const f = await fixture(() => new Promise(resolve => pending.push(resolve)));
  Object.assign(f.ui.state, { cadence: 'weekly', entryStart: '2024-04-07' }); f.ui.entryView();
  f.ui.state.entryStart = '2024-04-14'; f.ui.entryView();
  pending[0](new Response(JSON.stringify(weeklyDefaults()))); await settle();
  assert.equal(f.fields.get('hired-weekly__value').value, '');
  Object.assign(f.ui.state, { cadence: 'monthly', entryStart: '2024-04-01' }); f.ui.entryView();
  pending[1](new Response(JSON.stringify(weeklyDefaults('2024-04-14', 9)))); await settle();
  assert.equal(f.fields.get('hired__value').value, '');
  pending[2](new Response(JSON.stringify(withHiring('2024-04')))); await settle(); assert.equal(f.fields.get('hired__value').value, '3');
});
test('dashboard ignores a stale date-range response and displays every source count with escaped labels', async () => {
  const pending = [], paths = [];
  const f = await fixture(path => { paths.push(path); return new Promise(resolve => pending.push(resolve)); });
  Object.assign(f.ui.state, { tab: 'dashboard', range: { start: '2024-04-01', end: '2024-04-30' } });
  f.ui.dashboard(); f.ui.state.range = { start: '2024-05-10', end: '2024-05-20' }; f.ui.dashboard();
  pending[0](new Response(JSON.stringify(withHiring('2024-04', [{ name: 'STALE', count: 99 }])))); await settle();
  assert.doesNotMatch(f.node('#hiring-source-chart').innerHTML, /STALE/);
  const rows = Array.from({ length: 8 }, (_, i) => ({ name: i === 7 ? '<Channel eight>' : 'Channel ' + i, count: i + 1 }));
  pending[1](new Response(JSON.stringify(withHiring('2024-05', rows)))); await settle();
  const html = f.node('#hiring-source-chart').innerHTML;
  assert.equal((html.match(/class="channel-row"/g) ?? []).length, 8);
  assert.match(html, /&lt;Channel eight&gt;/); assert.match(html, /<strong>36<\/strong>/);
  assert.match(html, /AxisCare · hire dates within the selected range/);
  assert.equal(paths[1], '/api/hiring?start=2024-05-10&end=2024-05-20');
});
test('blocked hiring never renders partial counts as a complete dashboard result', async () => {
  const result = withHiring('2024-04'); result.hiring.blocked = true; result.hiring.reasons = ['Hire dates require review.'];
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { tab: 'dashboard', range: { start: '2024-04-01', end: '2024-04-30' } });
  f.ui.dashboard(); await settle();
  assert.match(f.node('#hiring-source-chart').innerHTML, /Source totals are withheld/);
  assert.doesNotMatch(f.node('#hiring-source-chart').innerHTML, /class="channel-row"/);
});
test('saved-report fallback uses one cadence and never adds overlapping weekly and monthly source totals', async () => {
  const f = await fixture(async () => new Response('{}'));
  f.ui.state.range = { start: '2024-04-01', end: '2024-04-30' };
  f.ui.state.data.entries = {
    'recruiting/monthly/2024-04-01': { values: { sources: { sources: [{ name: 'Indeed', count: 10 }] } } },
    'recruiting/weekly/2024-04-07': { values: { 'sources-weekly': { sources: [{ name: 'Indeed', count: 3 }] } } }
  };
  let html = f.ui.sourcesChart();
  assert.match(html, /<strong>10<\/strong>/); assert.match(html, /Saved monthly reports/); assert.doesNotMatch(html, /<strong>13<\/strong>/);
  f.ui.state.range = { start: '2024-04-07', end: '2024-04-13' };
  html = f.ui.sourcesChart();
  assert.match(html, /<strong>3<\/strong>/); assert.match(html, /Saved weekly reports/);
});
const scheduleDefaults = (start = '2024-04-07') => ({ ...D.calculateSchedulingDefaults([{ id: 's=1:d=2024-04-08', clientId: 10, caregiverId: 20, scheduledStartDate: '2024-04-08T09:00:00-04:00', scheduledEndDate: '2024-04-08T17:00:00-04:00', type: 'Hourly', removed: false }], [{ scheduleId: 1, type: 'Hourly', doNotBill: false, doNotPay: false }], start), configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString() });
test('time-to-hire defaults prefill numerator and denominator without replacing partial manual input', async () => {
  const calculated = D.calculateTimeToHire([{ id: 1, hireDate: '2024-04-07', interviewDate: '2024-04-01', startDate: '2024-04-10', classCodes: [] }, { id: 2, hireDate: '2024-04-08', startDate: null, classCodes: [] }, { id: 3, hireDate: '2024-04-09', interviewDate: '2024-04-01', startDate: '2024-04-20', classCodes: ['DNR'] }], { start: '2024-04-01', end: '2024-04-30' });
  const f = await fixture(async () => new Response(JSON.stringify({ ...withHiring('2024-04'), timeToHire: calculated })));
  f.ui.entryView(); await settle();
  assert.equal(f.fields.get('time-to-hire__numerator').value, '9'); assert.equal(f.fields.get('time-to-hire__denominator').value, '1');
  assert.match(f.node('#calculated-info-time-to-hire').innerHTML, /9 days/);
  assert.match(f.node('#calculated-info-time-to-hire').innerHTML, /Excluded: 1 without a start date; 1 DNR/);
  f.fields.get('time-to-hire__numerator').value = '0'; f.fields.get('time-to-hire__denominator').value = '';
  await f.ui.loadRetentionDefaults({ refresh: true });
  assert.equal(f.fields.get('time-to-hire__numerator').value, '0'); assert.equal(f.fields.get('time-to-hire__denominator').value, '');
});
test('weekly time-to-hire uses its own editable field and keeps incomplete calculations blank', async () => {
  const result = weeklyDefaults(); result.timeToHire = { numerator: 20, denominator: 2, blocked: false, reasons: [] };
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { cadence: 'weekly', entryStart: '2024-04-07' }); f.ui.entryView(); await settle();
  assert.equal(f.fields.get('time-to-hire-weekly__numerator').value, '20'); assert.equal(f.fields.get('time-to-hire__numerator').value, '');
  result.timeToHire = { numerator: 9, denominator: 1, blocked: true, reasons: ['Interview date missing.'] };
  f.fields.get('time-to-hire-weekly__numerator').value = ''; f.fields.get('time-to-hire-weekly__denominator').value = '';
  await f.ui.loadRetentionDefaults({ refresh: true });
  assert.equal(f.fields.get('time-to-hire-weekly__numerator').value, '');
  assert.match(f.node('#calculated-info-time-to-hire-weekly').innerHTML, /Interview date missing/);
});
test('scheduler entry prefills hours and people counts and updates the caregiver goal from same-week census', async () => {
  let path;
  const f = await fixture(async url => { path = url; return new Response(JSON.stringify(scheduleDefaults())); });
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.ui.entryView(); await settle();
  assert.equal(path, '/api/scheduling?start=2024-04-07');
  assert.equal(f.fields.get('billable__value').value, '8'); assert.equal(f.fields.get('payroll__value').value, '8');
  assert.equal(f.fields.get('census__value').value, '1'); assert.equal(f.fields.get('active-caregivers__value').value, '1');
  assert.match(f.node('#field-goal-active-caregivers').textContent, /Equal 1 clients/);
  assert.doesNotThrow(() => D.validateEntry(f.ui.getEntryDraft(), D.defaultConfig(), '2025-01-01'));
  f.fields.get('census__value').value = '25';
  f.listeners.get('input')({ target: { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'census' } } } });
  assert.match(f.node('#field-goal-active-caregivers').textContent, /Equal 25 clients/);
});
test('scheduler prefill preserves zeroes, edits during requests, and fields blocked by missing flags', async () => {
  let resolve;
  const f = await fixture(() => new Promise(r => { resolve = r; }));
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('payroll__value').value = '0';
  f.ui.entryView();
  f.listeners.get('input')({ target: { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'active-caregivers' } } } });
  const calculated = scheduleDefaults(); calculated.metrics.billable.blocked = true; calculated.metrics.billable.reasons = ['Historical flags unavailable.'];
  resolve(new Response(JSON.stringify(calculated))); await settle();
  assert.equal(f.fields.get('payroll__value').value, '0'); assert.equal(f.fields.get('active-caregivers__value').value, '');
  assert.equal(f.fields.get('billable__value').value, ''); assert.equal(f.fields.get('census__value').value, '1');
  assert.match(f.node('#calculated-info-billable').innerHTML, /Historical flags/);
});
test('a scheduler response for a different week cannot overwrite the current report', async () => {
  const pending = [];
  const f = await fixture(() => new Promise(resolve => pending.push(resolve)));
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' }); f.ui.entryView();
  f.ui.state.entryStart = '2024-04-14'; f.ui.entryView();
  pending[0](new Response(JSON.stringify(scheduleDefaults()))); await settle(); assert.equal(f.fields.get('billable__value').value, '');
  pending[1](new Response(JSON.stringify(scheduleDefaults('2024-04-14')))); await settle(); assert.equal(f.fields.get('billable__value').value, '0');
});
test('weekly hiring averages appear on KPI cards and in weekly entry context with fractional precision', async () => {
  const f = await fixture(async () => new Response('{}'));
  f.ui.state.range = { start: '2024-04-01', end: '2024-05-04' };
  f.ui.state.data.entries = Object.fromEntries([['2024-04-07', 6], ['2024-04-14', 0], ['2024-04-28', 2]].map(([start, value]) => ['recruiting/weekly/' + start, { values: { 'hired-weekly': { value } } }]));
  Object.assign(f.ui.state, { tab: 'dashboard', role: 'recruiting' });
  f.ui.dashboard();
  assert.match(f.node('#main').innerHTML, /2.67 avg \/ week · 3 reported/);
  Object.assign(f.ui.state, { tab: 'entry', cadence: 'weekly' });
  assert.match(f.ui.entryWeeklyAverages(), /2.67 avg \/ week · 3 reported/);
});
test('the schedule summary names blocked KPIs, review record counts and available defaults', async () => {
  const result = scheduleDefaults();
  result.hourVisits = 3;
  result.metrics.billable.blocked = true; result.metrics.billable.reasons = ['Billing settings unavailable.']; result.metrics.billable.reviewVisitCount = 3;
  result.metrics.payroll.blocked = true; result.metrics.payroll.reasons = ['Payroll settings unavailable.']; result.metrics.payroll.reviewVisitCount = 2;
  result.scheduleLookup = { requested: 4, found: 3, unavailable: 1, requests: 1 };
  result.standaloneEligibility = { visits: 18, billingFlagsAvailable: 0, assignedVisits: 18, payrollFlagsAvailable: 0 };
  result.visitSettingsLookup = { requested: 18, returned: 18 };
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('billable__value').value = '55'; f.fields.get('payroll__value').value = '44';
  f.ui.entryView(); await settle();
  const html = f.node('#scheduling-status').innerHTML;
  assert.match(html, /Needs review: Billable hours, Payroll hours/);
  assert.match(html, /Billable hours · 3 visit records/); assert.match(html, /Payroll hours · 2 visit records/);
  assert.match(html, /Billing settings unavailable/); assert.match(html, /Found 3 of 4 referenced schedules/);
  assert.match(html, /Available calculated defaults: Active client census, Active caregivers/);
  assert.match(html, /Hour totals use 3 visits starting this week/); assert.match(html, /Each full shift belongs to its start week/);
  assert.match(html, /18 starting visits have no usable parent schedule/);
  assert.match(html, /Explicit billing eligibility: 0 of 18 visits/);
  assert.match(html, /Individual visit details returned: 18 of 18/);
  assert.equal(f.fields.get('billable__value').value, '55'); assert.equal(f.fields.get('payroll__value').value, '44');
});
test('archived scheduling KPIs do not produce a warning for fields that are not shown', async () => {
  const result = scheduleDefaults(); result.metrics.billable.blocked = true; result.metrics.billable.reasons = ['Billing settings unavailable.'];
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  f.ui.state.data.config.metrics.find(metric => metric.id === 'billable').active = false;
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.ui.entryView(); await settle();
  assert.doesNotMatch(f.node('#scheduling-status').innerHTML, /Needs review|Billing settings unavailable/);
});
test('schedule status escapes custom KPI labels and provider warning text', async () => {
  const result = scheduleDefaults(); result.metrics.billable.blocked = true; result.metrics.billable.reasons = ['<script>alert(1)</script>'];
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  f.ui.state.data.config.metrics.find(metric => metric.id === 'billable').name = '<b>Billable</b>';
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.ui.entryView(); await settle();
  const html = f.node('#scheduling-status').innerHTML;
  assert.match(html, /&lt;b&gt;Billable&lt;\/b&gt;/); assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|<b>Billable/);
});
test('the scheduling status explains the DNR exclusion without overwriting a saved caregiver count', async () => {
  const result = scheduleDefaults(); result.metrics['active-caregivers'].value = 0;
  result.caregiverClassFilter = { code: 'DNR', label: 'Exclude from all shift recommendations', verified: true, excluded: 1 };
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('active-caregivers__value').value = '7';
  f.ui.entryView(); await settle();
  assert.match(f.node('#scheduling-status').innerHTML, /DNR class filter: 1 scheduled caregiver/);
  assert.equal(f.fields.get('active-caregivers__value').value, '7');
  assert.match(f.node('#calculated-info-active-caregivers').innerHTML, /Use calculated value/);
});
test('the readout comparison displays distinct visit/hour bases without changing entered KPI values', async () => {
  const result = scheduleDefaults(); result.metrics.billable.blocked = true; result.metrics.billable.reasons = ['Schedule request returned HTTP 422.'];
  result.comparison = { available: true, overlappingVisits: 3, startingVisits: 2, carryInVisits: 1, carryOutVisits: 1, clippedScheduledHours: 11, startingScheduledHours: 12, startingRoundedHours: 10.75, missingRoundedRecords: 0 };
  const f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('billable__value').value = '9.25'; f.fields.get('payroll__value').value = '10.5';
  f.ui.entryView(); await settle();
  const html = f.node('#scheduling-status').innerHTML;
  assert.match(html, /Compare with the AxisCare readout/); assert.match(html, /Visits starting this week/);
  assert.match(html, /12 hrs/); assert.match(html, /10.75 hrs/);
  assert.equal(f.fields.get('billable__value').value, '9.25'); assert.equal(f.fields.get('payroll__value').value, '10.5');
});
