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
  fields.set('hired__value', input('')); fields.set('notes', input(''));
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', value: '', textContent: '', isConnected: true, classList: { add() {}, remove() {} }, focus() {} }); return nodes.get(selector); };
  let sourceRows = [];
  const setSourceRows = rows => { sourceRows = rows.map(row => { const name = input(row.name), count = input(row.count); return { querySelector: selector => selector.includes('"name"') ? name : count }; }); };
  setSourceRows([{ name: '', count: '' }]);
  const container = node('.source-rows[data-metric="sources"]');
  const decode = value => value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  Object.defineProperty(container, 'innerHTML', { get: () => '', set: html => {
    const rows = [...html.matchAll(/<div class="source-row">([\s\S]*?)<\/div>/g)].map(match => ({ name: decode(match[1].match(/data-source="name" value="([^"]*)"/)[1]), count: match[1].match(/data-source="count" value="([^"]*)"/)[1] })); setSourceRows(rows);
  } });
  node('#entry-form').elements = { namedItem: key => fields.get(key) ?? null, notes: fields.get('notes') };
  const document = { querySelector: node, querySelectorAll: selector => selector === '.source-rows[data-metric="sources"] .source-row' ? sourceRows : [], addEventListener: (type, fn) => listeners.set(type, fn), body: node('body'), activeElement: node('active') };
  const context = vm.createContext({ D, BRAND_LOGO: '/amada-logo-placeholder.svg', document, localStorage: { getItem: () => null, setItem() {} }, URLSearchParams, location: { search: '?demo=1' }, crypto: webcrypto, structuredClone, console, fetch: fetchImpl, setTimeout: () => 0, clearTimeout() {}, window: { addEventListener() {} } });
  const app = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  vm.runInContext(app + '\nglobalThis.ui = { state, entryView, loadRetentionDefaults, getEntryDraft, currentSourceRows };', context);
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
