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
async function fixture(fetchImpl, { terminations = false } = {}) {
  const nodes = new Map(), fields = new Map(), listeners = new Map();
  const input = initial => { let value = String(initial); return { get value() { return value; }, set value(next) { value = String(next); } }; };
  for (const id of D.RETENTION_IDS) for (const suffix of ['numerator', 'denominator']) fields.set(id + '__' + suffix, input(''));
  for (const id of ['time-to-hire', 'time-to-hire-weekly']) for (const suffix of ['numerator', 'denominator']) fields.set(id + '__' + suffix, input(''));
  for (const id of [...D.SCHEDULING_IDS, 'terminations', 'overtime']) fields.set(id + '__value', input(''));
  for (const id of D.MARKETING_IDS) fields.set(id + '__value', input(''));
  fields.set('overtime__payrollHours', input('')); fields.set('overtime__billableHours', input(''));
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
  const whSelections = { communityIds: [], interactionTypeIds: [], assessmentTypeIds: [] };
  node('#welcomehome-settings').elements = { saleDateColumn: input('') };
  node('#welcomehome-settings').querySelector = node;
  const document = { querySelector: node, querySelectorAll: selector => {
    if (/^\.source-rows\[data-metric="sources(?:-weekly)?"\] \.source-row$/.test(selector)) return sourceRows;
    const key = selector.match(/^input\[name="(communityIds|interactionTypeIds|assessmentTypeIds)"\]:checked$/)?.[1];
    return key ? whSelections[key].map(value => ({ value: String(value) })) : [];
  }, addEventListener: (type, fn) => listeners.set(type, fn), body: node('body'), activeElement: node('active') };
  node('#welcomehome-settings').querySelectorAll = document.querySelectorAll;
  const context = vm.createContext({ D, BRAND_LOGO: '/amada-logo-placeholder.svg', document, localStorage: { getItem: () => null, setItem() {} }, URLSearchParams, location: { search: '?demo=1' }, crypto: webcrypto, structuredClone, console, fetch: fetchImpl, setTimeout: () => 0, clearTimeout() {}, window: { addEventListener() {} } });
  const app = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  vm.runInContext(app + '\nglobalThis.ui = { state, entryView, loadRetentionDefaults, getEntryDraft, currentSourceRows, dashboard, loadDashboardSources, sourcesChart, loadSchedulingDefaults, loadMarketingDefaults, welcomeHomeSettingsForm, loadWelcomeHomeChoices, saveWelcomeHome, updateDynamicGoals, entryWeeklyAverages, loadTerminationDefaults, updateOvertimePreview, saveEntry, applyOvertimeEstimate, metricModal };', context);
  const ui = context.ui;
  Object.assign(ui.state, { demo: false, tab: 'entry', entryRole: 'recruiting', cadence: 'monthly', entryStart: '2024-04-01', dirty: false });
  if (!terminations) ui.state.data.config.metrics.find(m => m.id === 'terminations').active = false;
  return { ui, node, fields, listeners, setSourceRows, whSelections };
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
const marketingDefaults = (start = '2024-04-07') => ({ ...D.demoMarketingDefaults(start, { communityIds: [1], interactionTypeIds: [], assessmentTypeIds: [2], saleDateColumn: '' }), configured: true, source: 'WelcomeHome', calculatedAt: new Date().toISOString() });
test('marketing prefills completed counts, preserves zero and manual values, and leaves undated Sale totals alone', async () => {
  const result = marketingDefaults(), f = await fixture(async () => new Response(JSON.stringify(result)));
  Object.assign(f.ui.state, { entryRole: 'marketing', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('marketing-interactions__value').value = '0'; f.fields.get('marketing-agreements__value').value = '7';
  f.ui.entryView(); await settle();
  assert.equal(f.fields.get('marketing-interactions__value').value, '0'); assert.equal(f.fields.get('marketing-new-leads__value').value, '6');
  assert.equal(f.fields.get('marketing-assessments__value').value, '4'); assert.equal(f.fields.get('marketing-agreements__value').value, '7');
  assert.match(f.node('#calculated-info-marketing-interactions').innerHTML, /WelcomeHome: 54 records/);
  assert.match(f.node('#calculated-info-marketing-agreements').innerHTML, /no documented Sale-entry date/);
  assert.match(f.node('#marketing-status').innerHTML, /WelcomeHome calculated/);
  const button = { dataset: { action: 'use-calculated', value: 'marketing-interactions' }, disabled: false };
  await f.listeners.get('click')({ target: { closest: () => button } }); assert.equal(f.fields.get('marketing-interactions__value').value, '54');
});
test('in-flight marketing results preserve edits and deliberately cleared fields', async () => {
  let resolve; const f = await fixture(() => new Promise(done => { resolve = done; }));
  Object.assign(f.ui.state, { entryRole: 'marketing', cadence: 'weekly', entryStart: '2024-04-07' }); f.ui.entryView();
  const field = { dataset: { kpi: 'marketing-assessments' } }, target = { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : field };
  f.listeners.get('input')({ target });
  resolve(new Response(JSON.stringify(marketingDefaults()))); await settle();
  assert.equal(f.fields.get('marketing-assessments__value').value, ''); assert.equal(f.fields.get('marketing-new-leads__value').value, '6');
});
test('late marketing results cannot fill another week, changed community settings, or fields during a save', async () => {
  for (const action of ['week', 'scope', 'save']) {
    let resolve; const f = await fixture(() => new Promise(done => { resolve = done; }));
    Object.assign(f.ui.state, { entryRole: 'marketing', cadence: 'weekly', entryStart: '2024-04-07' }); f.ui.entryView();
    if (action === 'week') f.ui.state.entryStart = '2024-04-14';
    if (action === 'scope') f.ui.state.data.config.welcomeHome.communityIds = [999];
    if (action === 'save') f.ui.state.busy = true;
    resolve(new Response(JSON.stringify(marketingDefaults()))); await settle();
    assert.equal(f.fields.get('marketing-new-leads__value').value, '');
    if (action === 'save') assert.equal(f.ui.state.busy, true);
  }
});
test('marketing failures preserve the draft and administration clearly separates Sale dates from generic timestamps', async () => {
  const f = await fixture(async () => { throw Error('WelcomeHome unavailable'); });
  Object.assign(f.ui.state, { entryRole: 'marketing', cadence: 'weekly', entryStart: '2024-04-07' });
  f.fields.get('marketing-new-leads__value').value = '12'; f.ui.entryView(); await settle();
  assert.equal(f.fields.get('marketing-new-leads__value').value, '12'); assert.equal(f.ui.state.dirty, false);
  assert.match(f.node('#marketing-status').textContent, /manual entry remains available/);
  const html = f.ui.welcomeHomeSettingsForm({ communityIds: [1], interactionTypeIds: [], assessmentTypeIds: [], saleDateColumn: 'sale_date' });
  assert.match(html, /Agency communities/); assert.match(html, /type="checkbox" name="communityIds" value="1" checked/);
  assert.match(html, /generic stage_changed_at cannot establish weekly sales/);
});
test('WelcomeHome choices escape labels and preserve the current scope and Sale-date draft', async () => {
  const f = await fixture(async () => new Response(JSON.stringify({ configured: true, communities: [{ id: 1, name: '<script>bad</script>' }], activityTypes: [{ id: 2, name: 'Assessment' }] })));
  f.ui.state.tab = 'admin'; f.whSelections.communityIds = [1];
  f.node('#welcomehome-settings').elements.saleDateColumn.value = 'sale_date';
  const button = { disabled: false, isConnected: true }; await f.ui.loadWelcomeHomeChoices(button);
  const html = f.node('#welcomehome-settings-body').innerHTML;
  assert.match(html, /&lt;script&gt;bad&lt;\/script&gt;/); assert.doesNotMatch(html, /<script>/);
  assert.match(html, /name="communityIds" value="1" checked/); assert.match(html, /value="sale_date"/); assert.equal(button.disabled, false);
});
test('WelcomeHome settings save only IDs and a verified date mapping; generic timestamps fail before a write', async () => {
  let writes = 0;
  const f = await fixture(async (url, options) => {
    assert.equal(url, '/api/config'); assert.equal(options.method, 'PUT'); writes++;
    const body = JSON.parse(options.body); assert.deepEqual(body.config.welcomeHome, { communityIds: [1], interactionTypeIds: [3], assessmentTypeIds: [2], saleDateColumn: 'sale_date' });
    return new Response(JSON.stringify({ config: body.config, revision: 'new-revision' }));
  });
  f.ui.state.tab = 'admin'; Object.assign(f.whSelections, { communityIds: [1], interactionTypeIds: [3], assessmentTypeIds: [2] });
  const form = f.node('#welcomehome-settings'); form.elements.saleDateColumn.value = 'updated_at'; await f.ui.saveWelcomeHome(form);
  assert.equal(writes, 0); assert.match(f.node('#welcomehome-error').textContent, /retained Sale milestone/);
  form.elements.saleDateColumn.value = 'sale_date'; await f.ui.saveWelcomeHome(form);
  assert.equal(writes, 1); assert.equal(f.ui.state.data.configRevision, 'new-revision'); assert.equal(f.ui.state.busy, false);
});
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

const terminationDefaults = (start, value = 2, blocked = false) => ({ configured: true, source: 'AxisCare', ...D.calculateWeeklyTerminations([], start), calculatedAt: new Date().toISOString(), metrics: { terminations: { value, blocked, reasons: blocked ? ['Formal date needs review.'] : [], method: D.TERMINATION_METHOD } } });
const schedulerState = f => Object.assign(f.ui.state, { entryRole: 'scheduling', cadence: 'weekly', entryStart: '2024-04-07' });
test('weekly formal terminations prefill zero, preserve manual values, and remain independent of schedule failures', async () => {
  const f = await fixture(async url => { if (url.includes('/terminations')) return new Response(JSON.stringify(terminationDefaults('2024-04-07', 0))); throw Error('Schedule data unavailable'); }, { terminations: true });
  schedulerState(f); f.ui.entryView(); await settle();
  assert.equal(f.fields.get('terminations__value').value, '0'); assert.equal(f.ui.state.dirty, true);
  assert.match(f.node('#scheduling-status').textContent, /Schedule data unavailable/);
  f.fields.get('terminations__value').value = '3'; f.ui.state.dirty = false; await f.ui.loadTerminationDefaults({ refresh: true });
  assert.equal(f.fields.get('terminations__value').value, '3'); assert.equal(f.ui.state.dirty, false);
  assert.match(f.node('#calculated-info-terminations').innerHTML, /Use calculated value/);
  await f.listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'use-calculated', value: 'terminations' } }) } });
  assert.equal(f.fields.get('terminations__value').value, '0');
});
test('late termination responses preserve touched blanks and cannot cross weeks or override a newer refresh', async () => {
  const pending = [];
  const f = await fixture(url => url.includes('/terminations') ? new Promise(resolve => pending.push(resolve)) : Promise.resolve(new Response(JSON.stringify({ configured: false, message: 'No schedule' }))), { terminations: true });
  schedulerState(f); f.ui.entryView();
  f.listeners.get('input')({ target: { closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'terminations' } } } });
  pending.shift()(new Response(JSON.stringify(terminationDefaults('2024-04-07')))); await settle();
  assert.equal(f.fields.get('terminations__value').value, '');
  f.ui.state.entryStart = '2024-04-14'; f.ui.entryView();
  const older = f.ui.loadTerminationDefaults({ refresh: true }), newer = f.ui.loadTerminationDefaults({ refresh: true });
  pending[2](new Response(JSON.stringify(terminationDefaults('2024-04-14', 4)))); await newer;
  pending[1](new Response(JSON.stringify(terminationDefaults('2024-04-14', 8)))); await older;
  pending[0](new Response(JSON.stringify(terminationDefaults('2024-04-14', 9)))); await settle();
  assert.equal(f.fields.get('terminations__value').value, '4');
  const oldPeriod = f.ui.loadTerminationDefaults({ refresh: true });
  f.fields.get('terminations__value').value = ''; f.ui.state.entryStart = '2024-04-21'; f.ui.entryView();
  pending[3](new Response(JSON.stringify(terminationDefaults('2024-04-14', 7)))); await oldPeriod;
  assert.equal(f.fields.get('terminations__value').value, '');
  pending[4](new Response(JSON.stringify(terminationDefaults('2024-04-21', 1)))); await settle();
  assert.equal(f.fields.get('terminations__value').value, '1');
});
test('blocked termination data, provider errors and an in-flight save do not change entered values or release the save lock', async () => {
  let result = terminationDefaults('2024-04-07', 7, true), failure = false, resolveFetch;
  const f = await fixture(async () => { if (failure) throw Error('Caregivers unavailable'); if (resolveFetch === null) return new Promise(resolve => { resolveFetch = resolve; }); return new Response(JSON.stringify(result)); }, { terminations: true });
  schedulerState(f); f.fields.get('terminations__value').value = '5'; await f.ui.loadTerminationDefaults();
  assert.equal(f.fields.get('terminations__value').value, '5'); assert.match(f.node('#termination-status').textContent, /Formal date needs review/);
  failure = true; await f.ui.loadTerminationDefaults({ refresh: true }); assert.equal(f.fields.get('terminations__value').value, '5'); assert.equal(f.ui.state.dirty, false);
  failure = false; resolveFetch = null;
  const pending = f.ui.loadTerminationDefaults({ refresh: true }); f.ui.state.busy = true; f.fields.get('terminations__value').value = '';
  resolveFetch(new Response(JSON.stringify(terminationDefaults('2024-04-07', 6)))); await pending;
  assert.equal(f.fields.get('terminations__value').value, ''); assert.equal(f.ui.state.busy, true);
});
test('overtime preview requires both verified totals, applies only by choice, persists inputs and preserves a manual override', async () => {
  const f = await fixture(async () => new Response(JSON.stringify({ configured: false, message: 'No schedule' })));
  schedulerState(f); f.ui.entryView();
  assert.match(f.node('#main').innerHTML, /public API does not expose final overtime report totals/);
  f.fields.get('overtime__value').value = '12'; f.fields.get('overtime__payrollHours').value = '35.5'; f.ui.updateOvertimePreview();
  assert.equal(f.node('#use-overtime').disabled, true); assert.throws(() => f.ui.getEntryDraft(), /both overtime totals/);
  f.fields.get('overtime__billableHours').value = '8'; f.ui.updateOvertimePreview();
  assert.match(f.node('#overtime-preview').textContent, /27.5 hours/); assert.equal(f.fields.get('overtime__value').value, '12');
  await f.listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'use-overtime' } }) } });
  assert.equal(f.fields.get('overtime__value').value, '27.5');
  const draft = f.ui.getEntryDraft(); assert.equal(draft.overtimeInputs.payrollHours, 35.5); assert.equal(draft.overtimeInputs.billableHours, 8);
  f.fields.get('overtime__value').value = '29'; assert.equal(f.ui.getEntryDraft().values.overtime.value, 29);
  f.fields.get('overtime__payrollHours').value = '0'; f.fields.get('overtime__billableHours').value = '4'; f.ui.updateOvertimePreview(); assert.match(f.node('#overtime-preview').textContent, /^0 hours/);
  f.fields.get('overtime__payrollHours').value = ''; f.fields.get('overtime__billableHours').value = ''; assert.equal(f.ui.getEntryDraft().overtimeInputs, undefined); assert.equal(f.ui.getEntryDraft().values.overtime.value, 29);
});
test('saved overtime components render on reload and survive an archived KPI without hidden controls', async () => {
  const f = await fixture(async () => new Response(JSON.stringify({ configured: false, message: 'No schedule' })));
  schedulerState(f); const key = D.entryKey('scheduling', 'weekly', '2024-04-07');
  f.ui.state.data.entries[key] = { values: { overtime: { value: 6 } }, overtimeInputs: { payrollHours: 10, billableHours: 4 }, notes: '' };
  f.ui.entryView(); assert.match(f.node('#main').innerHTML, /name="overtime__payrollHours"[^>]*value="10"/);
  f.ui.state.data.config.metrics.find(m => m.id === 'overtime').active = false;
  f.fields.delete('overtime__payrollHours'); f.fields.delete('overtime__billableHours');
  assert.equal(f.ui.getEntryDraft().overtimeInputs.payrollHours, 10); assert.equal(f.ui.getEntryDraft().values.overtime.value, 6);
});

const scheduledOvertimeDefaults = (start = '2024-04-07', payroll = 10, billable = 5) => ({ ...scheduleDefaults(start), overtimeEstimate: { method: D.OVERTIME_METHOD, basis: 'scheduled-shift-start-week', thresholdHours: 40, payroll: { value: payroll, blocked: false, reasons: [] }, billable: { value: billable, blocked: false, reasons: [] }, blocked: false, value: Math.max(0, payroll - billable) } });
const overtimeInputEvent = (f, name = 'overtime__value') => f.listeners.get('input')({ target: { name, closest: selector => selector === '#entry-form' ? f.node('#entry-form') : { dataset: { kpi: 'overtime' } } } });
test('scheduled overtime fills a blank untouched KPI and components with estimate provenance', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(scheduledOvertimeDefaults()))); schedulerState(f);
  f.ui.entryView(); await settle();
  assert.equal(f.fields.get('overtime__value').value, '5'); assert.equal(f.fields.get('overtime__payrollHours').value, '10'); assert.equal(f.fields.get('overtime__billableHours').value, '5');
  assert.equal(f.ui.getEntryDraft().overtimeBasis, 'scheduled-estimate'); assert.match(f.node('#overtime-estimate-status').innerHTML, /AxisCare scheduled estimate/);
  assert.match(f.node('#overtime-estimate-status').innerHTML, /caregiver–client pair/); assert.match(f.node('#overtime-preview').textContent, /5 hours/);
  f.fields.get('overtime__payrollHours').value = '12'; overtimeInputEvent(f, 'overtime__payrollHours');
  assert.equal(f.ui.getEntryDraft().overtimeBasis, 'entered-report-totals');
});
test('schedule refresh preserves entered zeroes, partial components and touched blanks; explicit apply can replace them', async () => {
  for (const mode of ['zero', 'partial', 'touched']) {
    let resolve; const f = await fixture(() => new Promise(r => { resolve = r; })); schedulerState(f);
    if (mode === 'zero') f.fields.get('overtime__value').value = '0';
    if (mode === 'partial') f.fields.get('overtime__payrollHours').value = '3';
    f.ui.entryView(); if (mode === 'touched') overtimeInputEvent(f);
    resolve(new Response(JSON.stringify(scheduledOvertimeDefaults()))); await settle();
    assert.equal(f.fields.get('overtime__value').value, mode === 'zero' ? '0' : '');
    assert.equal(f.fields.get('overtime__payrollHours').value, mode === 'partial' ? '3' : '');
    await f.listeners.get('click')({ target: { closest: () => ({ dataset: { action: 'use-scheduled-overtime' } }) } });
    assert.equal(f.fields.get('overtime__value').value, '5'); assert.equal(f.fields.get('overtime__payrollHours').value, '10');
    assert.equal(f.ui.getEntryDraft().overtimeBasis, 'scheduled-estimate');
  }
});
test('incomplete overtime only shows complete components, escapes review text and preserves entered values', async () => {
  const defaults = scheduledOvertimeDefaults(); defaults.overtimeEstimate.payroll.blocked = true; defaults.overtimeEstimate.payroll.reasons = ['<script>Private data not returned</script>']; defaults.overtimeEstimate.blocked = true; defaults.overtimeEstimate.value = null;
  const f = await fixture(async () => new Response(JSON.stringify(defaults))); schedulerState(f); f.fields.get('overtime__value').value = '7'; f.ui.entryView(); await settle();
  assert.equal(f.fields.get('overtime__value').value, '7'); assert.equal(f.fields.get('overtime__payrollHours').value, '');
  const html = f.node('#overtime-estimate-status').innerHTML; assert.match(html, /Needs review/); assert.match(html, /&lt;script&gt;/); assert.doesNotMatch(html, /<script>|use-scheduled-overtime|Payroll overtime: 10/);
  assert.equal(f.fields.get('billable__value').value, '8');
});
test('overtime results cannot cross weeks, override newer refreshes or change fields during a save', async () => {
  const pending = []; const f = await fixture(() => new Promise(r => pending.push(r))); schedulerState(f);
  f.ui.entryView(); f.ui.state.entryStart = '2024-04-14'; f.ui.entryView();
  pending[0](new Response(JSON.stringify(scheduledOvertimeDefaults()))); await settle(); assert.equal(f.fields.get('overtime__value').value, '');
  const newer = f.ui.loadSchedulingDefaults({ refresh: true }); pending[2](new Response(JSON.stringify(scheduledOvertimeDefaults('2024-04-14', 12, 4)))); await newer;
  pending[1](new Response(JSON.stringify(scheduledOvertimeDefaults('2024-04-14', 10, 0)))); await settle(); assert.equal(f.fields.get('overtime__value').value, '8');
  const savePending = f.ui.loadSchedulingDefaults({ refresh: true }); f.ui.state.busy = true; f.fields.get('overtime__value').value = '';
  pending[3](new Response(JSON.stringify(scheduledOvertimeDefaults('2024-04-14', 20, 1)))); await savePending;
  assert.equal(f.fields.get('overtime__value').value, ''); assert.equal(f.ui.state.busy, true);
});
test('archived overtime retains saved components and basis without applying defaults', async () => {
  const f = await fixture(async () => new Response(JSON.stringify(scheduledOvertimeDefaults()))); schedulerState(f);
  f.ui.state.data.config.metrics.find(m => m.id === 'overtime').active = false;
  f.fields.delete('overtime__value'); f.fields.delete('overtime__payrollHours'); f.fields.delete('overtime__billableHours');
  f.ui.state.data.entries[D.entryKey('scheduling', 'weekly', '2024-04-07')] = { values: { overtime: { value: 3 } }, overtimeInputs: { payrollHours: 5, billableHours: 2 }, overtimeBasis: 'scheduled-estimate', notes: '' };
  f.ui.entryView(); await settle();
  const draft = f.ui.getEntryDraft(); assert.equal(draft.values.overtime.value, 3); assert.equal(draft.overtimeInputs.payrollHours, 5); assert.equal(draft.overtimeBasis, 'scheduled-estimate');
  assert.doesNotMatch(f.node('#main').innerHTML, /id="overtime-estimate-status"/);
});
test('dashboard totals and period details identify scheduled overtime separately from entered report values', async () => {
  const f = await fixture(async () => new Response(JSON.stringify({ configured: false, message: 'No source data' })));
  f.ui.state.range = { start: '2024-04-01', end: '2024-04-30' }; f.ui.state.role = 'scheduling';
  f.ui.state.data.entries = Object.fromEntries([['2024-04-07', D.OVERTIME_METHOD], ['2024-04-14', 'payroll-minus-billable-overtime-v1']].map(([start, method]) => [D.entryKey('scheduling', 'weekly', start), { values: { overtime: { value: 5 } }, retentionSources: { overtime: { method } } }]));
  f.ui.dashboard(); assert.match(f.node('#main').innerHTML, /Includes scheduled estimates · 1 week/);
  f.ui.metricModal('overtime'); assert.match(f.node('#modal-root').innerHTML, /Scheduled estimate/); assert.equal((f.node('#modal-root').innerHTML.match(/class="cell-meta">Scheduled estimate/g) ?? []).length, 1);
});
