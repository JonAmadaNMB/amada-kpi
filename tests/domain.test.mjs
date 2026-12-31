import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
test('Sunday–Saturday weeks are due on the following Monday across years', () => {
  assert.equal(D.weekStart('2027-01-01'), '2026-12-27');
  assert.equal(D.periodEnd('2026-12-27', 'weekly'), '2027-01-02');
  assert.equal(D.dueDate('2026-12-27', 'weekly'), '2027-01-04');
});
test('monthly due dates use the first Monday of the next month', () => {
  assert.equal(D.dueDate('2026-08-01', 'monthly'), '2026-09-07');
  assert.equal(D.dueDate('2026-05-01', 'monthly'), '2026-06-01');
  assert.equal(D.dueDate('2026-12-01', 'monthly'), '2027-01-04');
});
test('latest due waits until Monday for both reporting cadences', () => {
  assert.equal(D.latestDue('weekly', '2026-12-27'), '2026-12-13');
  assert.equal(D.latestDue('weekly', '2026-12-28'), '2026-12-20');
  assert.equal(D.latestDue('monthly', '2026-02-01'), '2025-12-01');
  assert.equal(D.latestDue('monthly', '2026-02-02'), '2026-01-01');
});
test('Eastern timezone resolves the correct local date', () => {
  assert.equal(D.today(new Date('2027-01-01T02:00:00Z')), '2026-12-31');
});
test('prior month default handles leap days and year boundaries', () => {
  assert.deepEqual(D.presetRange('last-month', '2024-03-20'), { start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(D.presetRange('last-month', '2027-01-04'), { start: '2026-12-01', end: '2026-12-31' });
});
test('range membership uses Saturday and month-end without partial prorating', () => {
  assert.deepEqual(D.periods('weekly', { start: '2024-01-01', end: '2024-01-31' }), ['2023-12-31', '2024-01-07', '2024-01-14', '2024-01-21']);
  assert.deepEqual(D.periods('monthly', { start: '2024-01-01', end: '2024-01-20' }), []);
});
const config = D.defaultConfig();
const metric = id => config.metrics.find(m => m.id === id);
function record(roleId, start, values, goals = {}, cadence = 'weekly') { return { roleId, start, values, goals, cadence, notes: '' }; }
test('percentages combine eligible counts, not percentages', () => {
  const m = metric('marketing-conversion');
  const entries = { 'marketing/weekly/2023-12-31': record('marketing', '2023-12-31', { [m.id]: { numerator: 1, denominator: 2 } }), 'marketing/weekly/2024-01-07': record('marketing', '2024-01-07', { [m.id]: { numerator: 9, denominator: 10 } }) };
  assert.ok(Math.abs(D.summary(m, entries, { start: '2024-01-01', end: '2024-01-31' }).value - 83.333333333) < .00001);
  assert.equal(D.numeric(m, { numerator: 0, denominator: 0 }), null);
});
test('missing periods stay blank and never inflate coverage or target totals', () => {
  const m = metric('referrals'), entries = { 'marketing/weekly/2024-01-07': record('marketing', '2024-01-07', { referrals: { value: 0 } }, { referrals: { min: 4, max: null } }) };
  const s = D.summary(m, entries, { start: '2024-01-01', end: '2024-01-31' });
  assert.equal(s.expected, 4); assert.equal(s.reported, 1); assert.equal(s.value, 0); assert.equal(s.goal.min, 4); assert.equal(s.points[0].value, null); assert.equal(s.state, 'behind');
});
test('census is a snapshot; annual nominations roll up monthly entries', () => {
  const entries = { 'scheduling/weekly/2023-12-31': record('scheduling', '2023-12-31', { census: { value: 30 } }), 'scheduling/weekly/2024-01-07': record('scheduling', '2024-01-07', { census: { value: 33 } }) };
  assert.equal(D.summary(metric('census'), entries, { start: '2024-01-01', end: '2024-01-31' }).value, 33);
  const awards = { 'recruiting/monthly/2024-01-01': record('recruiting', '2024-01-01', { awards: { value: 2 } }, {}, 'monthly'), 'recruiting/monthly/2024-02-01': record('recruiting', '2024-02-01', { awards: { value: 1 } }, {}, 'monthly') };
  const s = D.summary(metric('awards'), awards, { start: '2024-02-01', end: '2024-02-29' });
  assert.equal(s.value, 3); assert.equal(s.goal.min, 5); assert.equal(s.effective.start, '2024-01-01');
});
test('payroll derives same-period billable hours; overtime threshold is strict', () => {
  assert.equal(D.resolvedGoal(metric('payroll'), record('scheduling', '2024-01-07', { billable: { value: 950 } })).max, 790);
  assert.equal(D.resolvedGoal(metric('payroll'), record('scheduling', '2024-01-07', {})).max, null);
  assert.equal(D.status(40, metric('overtime').goal), 'behind');
  assert.equal(D.status(39.9, metric('overtime').goal), 'on-track');
});
test('the contacts stretch target does not make higher contact counts a failure', () => {
  assert.equal(D.status(16, metric('contacts').goal), 'on-track');
  assert.equal(D.status(9, metric('contacts').goal), 'behind');
});
test('historical targets survive settings changes and aggregate per submitted period', () => {
  const changed = { ...metric('referrals'), goal: { min: 10, max: null } };
  const entries = { 'marketing/weekly/2023-12-31': record('marketing', '2023-12-31', { referrals: { value: 4 } }, { referrals: { min: 4, max: null } }), 'marketing/weekly/2024-01-07': record('marketing', '2024-01-07', { referrals: { value: 6 } }, { referrals: { min: 6, max: null } }) };
  const s = D.summary(changed, entries, { start: '2024-01-01', end: '2024-01-31' });
  assert.equal(s.goal.min, 10); assert.equal(s.value, 10); assert.equal(s.state, 'on-track');
});
test('invalid entries reject malformed dates, wrong roles, negatives, and impossible rates', () => {
  assert.throws(() => D.validateEntry(record('marketing', '2024-01-08', {}), config, '2025-01-01'));
  assert.throws(() => D.validateEntry(record('marketing', '2024-02-30', {}), config, '2025-01-01'));
  assert.throws(() => D.validateEntry(record('marketing', '2024-01-07', { referrals: { value: -1 } }), config, '2025-01-01'));
  assert.throws(() => D.validateEntry(record('marketing', '2024-01-07', { 'marketing-conversion': { numerator: 4, denominator: 3 } }), config, '2025-01-01'));
  assert.throws(() => D.validateEntry(record('marketing', '2024-01-07', { billable: { value: 100 } }), config, '2025-01-01'));
});
test('source channels reconcile to hires and reject duplicate names', () => {
  assert.throws(() => D.validateEntry(record('recruiting', '2024-01-01', { hired: { value: 16 }, sources: { sources: [{ name: 'Indeed', count: 9 }] } }, {}, 'monthly'), config, '2025-01-01'));
  assert.throws(() => D.validateEntry(record('recruiting', '2024-01-01', { sources: { sources: [{ name: 'Indeed', count: 9 }, { name: 'indeed', count: 1 }] } }, {}, 'monthly'), config, '2025-01-01'));
});
test('configuration preserves identity and measurement semantics', () => {
  assert.doesNotThrow(() => D.validateConfig(config));
  const changed = structuredClone(config); changed.metrics[0].cadence = 'monthly';
  assert.throws(() => D.validateConfig(changed, config), /archive/);
  const missing = structuredClone(config); missing.metrics.pop(); assert.throws(() => D.validateConfig(missing, config), /Archive|Archive|archive/);
  const inject = structuredClone(config); inject.roles[0].color = '" onload="alert(1)'; assert.throws(() => D.validateConfig(inject));
});
