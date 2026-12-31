import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
const cg = (id, hireDate, terminationDate = null, label = 'Active') => ({ id, hireDate, terminationDate, status: { active: label === 'Active', label } });
test('milestones use their monthly hire cohort, include departures, and ignore inactive status', () => {
  const hired = D.addDays('2024-04-15', -90);
  const caregivers = [cg(1, hired, null, 'Inactive'), cg(2, hired, D.addDays(hired, 89), 'Terminated'), cg(3, hired, D.addDays(hired, 90), 'Terminated'), cg(4, hired, D.addDays(hired, 91), 'Terminated'), cg(5, hired, D.addDays(hired, 120), 'Terminated'), cg(6, D.addDays('2024-05-01', -90))];
  const m = D.calculateMonthlyRetention(caregivers, '2024-04').metrics['retention-90'];
  assert.equal(m.denominator, 5); assert.equal(m.numerator, 3); assert.equal(m.rate, 60); assert.equal(m.blocked, false);
});
test('30-, 60-, and 180-day defaults use exact elapsed calendar days', () => {
  for (const days of [30, 60, 180]) {
    const hired = D.addDays('2024-04-15', -days), id = `retention-${days}`;
    const result = D.calculateMonthlyRetention([cg(1, hired), cg(2, hired, '2024-04-14')], '2024-04').metrics[id];
    assert.equal(result.denominator, 2); assert.equal(result.numerator, 1); assert.equal(result.rate, 50);
  }
});
test('overall monthly retention follows the prior month-end workforce and excludes new hires', () => {
  const rows = [cg(1, '2023-10-01', null, 'Inactive'), cg(2, '2023-10-02', '2024-04-01'), cg(3, '2023-10-03', '2024-04-30'), cg(4, '2023-10-04', '2024-05-01'), cg(5, '2024-04-01'), cg(6, '2024-04-15'), cg(7, '2023-10-05', '2024-03-31'), cg(8, '2023-10-06', '2024-04-10')];
  const result = D.calculateMonthlyRetention(rows, '2024-04').metrics['monthly-retention'];
  assert.equal(result.denominator, 5); assert.equal(result.numerator, 2); assert.equal(result.rate, 40);
});
test('one-year retention uses calendar anniversaries and a defined leap-day policy', () => {
  assert.equal(D.retentionMilestone('2024-02-29', 'retention-365'), '2025-02-28');
  assert.equal(D.retentionMilestone('2023-03-01', 'retention-365'), '2024-03-01');
  const rows = [cg(1, '2024-02-29')];
  assert.equal(D.calculateMonthlyRetention(rows, '2025-02').metrics['retention-365'].rate, 100);
  assert.equal(D.calculateMonthlyRetention(rows, '2025-03').metrics['retention-365'].denominator, 0);
});
test('no eligible caregivers means N/A rather than 0% or 100%', () => {
  for (const c of Object.values(D.calculateMonthlyRetention([], '2024-04').metrics)) {
    assert.equal(c.numerator, 0); assert.equal(c.denominator, 0); assert.equal(c.rate, null); assert.equal(c.blocked, false);
  }
  const config = D.defaultConfig(), metric = config.metrics.find(m => m.id === 'retention-90');
  const s = D.summary(metric, { 'recruiting/monthly/2024-04-01': { values: { 'retention-90': { numerator: 0, denominator: 0 } } } }, { start: '2024-04-01', end: '2024-04-30' });
  assert.equal(s.value, null); assert.equal(s.reported, 1);
});
test('unknown hire dates block defaults instead of silently shrinking denominators', () => {
  const result = D.calculateMonthlyRetention([cg(1, null), cg(2, '2024-02-30'), cg(3, '2023-01-01')], '2024-04');
  assert.equal(result.issues.missingHireDates, 1); assert.equal(result.issues.invalidHireDates, 1);
  for (const m of Object.values(result.metrics)) assert.equal(m.blocked, true);
});
test('missing or invalid termination dates block affected cohorts; rehire date conflicts need review', () => {
  const hired = D.addDays('2024-04-15', -90);
  for (const row of [cg(1, hired, null, 'Terminated'), cg(2, hired, '2024-04-31'), cg(3, hired, '2023-01-01')]) {
    const c = D.calculateMonthlyRetention([row], '2024-04'); assert.equal(c.metrics['retention-90'].blocked, true); assert.equal(c.metrics['monthly-retention'].blocked, true);
  }
  const inactive = D.calculateMonthlyRetention([cg(1, hired, null, 'Inactive')], '2024-04'); assert.equal(inactive.metrics['retention-90'].rate, 100);
});
test('duplicate pages do not double-count and conflicting IDs cannot produce defaults', () => {
  const row = cg(1, D.addDays('2024-04-15', -90));
  const result = D.calculateMonthlyRetention([row, row], '2024-04'); assert.equal(result.metrics['retention-90'].denominator, 1); assert.equal(result.issues.duplicateRows, 1);
  assert.throws(() => D.calculateMonthlyRetention([row, { ...row, hireDate: '2023-01-01' }], '2024-04'), /Conflicting/);
});
test('default prefill preserves saved values, zero values, partial entries, and touched blanks', () => {
  const c = { numerator: 3, denominator: 5, blocked: false };
  assert.deepEqual(D.retentionPrefill({ numerator: '', denominator: '' }, false, c), { numerator: 3, denominator: 5 });
  for (const current of [{ numerator: '0', denominator: '5' }, { numerator: '2', denominator: '5' }, { numerator: '', denominator: '5' }]) assert.equal(D.retentionPrefill(current, false, c), null);
  assert.equal(D.retentionPrefill({ numerator: '', denominator: '' }, true, c), null);
  assert.equal(D.retentionPrefill({ numerator: '', denominator: '' }, false, { ...c, blocked: true }), null);
});
test('existing configurations gain the new KPI once and retain custom goals', () => {
  const old = D.defaultConfig(); old.version = 1; old.metrics = old.metrics.filter(m => m.id !== 'monthly-retention'); old.metrics.find(m => m.id === 'retention-90').goal.min = 83;
  const updated = D.upgradeConfig(D.upgradeConfig(old));
  assert.equal(updated.metrics.filter(m => m.id === 'monthly-retention').length, 1); assert.equal(updated.metrics.find(m => m.id === 'retention-90').goal.min, 83); assert.equal(old.metrics.some(m => m.id === 'monthly-retention'), false);
});
