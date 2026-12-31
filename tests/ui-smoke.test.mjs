// Template/render smoke checks, not a replacement for a visual browser test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import * as D from '../public/domain.js';
test('all three views and every KPI detail render without runtime errors', async () => {
  const nodes = new Map();
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', value: '', classList: { add() {}, remove() {} }, focus() {} }); return nodes.get(selector); };
  const document = { querySelector: node, querySelectorAll: () => [], addEventListener() {}, body: node('body'), activeElement: node('active') };
  const localStorage = { getItem: () => null, setItem() {} };
  const context = { D, BRAND_LOGO: '/amada-logo-placeholder.svg', document, localStorage, URLSearchParams, location: { search: '?demo=1' }, crypto: webcrypto, structuredClone, console, setTimeout: () => 0, clearTimeout() {}, window: { addEventListener() {} } };
  const app = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/^import .*;\n/gm, '');
  const instance = vm.createContext(context);
  vm.runInContext(app + '\nglobalThis.ui = { state, render, entryView, adminView, metricModal, gate };', instance);
  assert.match(node('#main').innerHTML, /Every role/);
  assert.equal((node('#main').innerHTML.match(/class="metric-card reveal"/g) ?? []).length, D.defaultConfig().metrics.length);
  for (const role of D.ROLES) for (const cadence of ['weekly', 'monthly']) {
    context.ui.state.entryRole = role.id; context.ui.state.cadence = cadence; context.ui.state.entryStart = D.latestDue(cadence);
    context.ui.entryView(); assert.match(node('#main').innerHTML, /entry-form/); assert.ok(!node('#main').innerHTML.includes('NaN'));
  }
  context.ui.adminView(); assert.match(node('#main').innerHTML, /KPIs & targets/);
  for (const m of D.defaultConfig().metrics) { context.ui.metricModal(m.id); assert.match(node('#modal-root').innerHTML, /role="dialog"/); }
  context.ui.gate({ status: 401 });
  assert.match(node('#app').innerHTML, /id="code"[^>]*required/);
  assert.doesNotMatch(node('#app').innerHTML, /minlength=/);
});
