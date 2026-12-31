import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
const hired = (id, hireDate, name, type = 'Recruitment channel', extra = {}) => ({ id, hireDate, referredBy: name === null && type === null ? null : { name, type }, ...extra });
test('source counts include every hire in the calendar month, including later departures', () => {
  const rows = [hired(1, '2024-04-01', 'Indeed'), hired(2, '2024-04-30', 'Employee referral', 'Caregiver', { terminationDate: '2024-05-01', status: { label: 'Terminated' } }), hired(3, '2024-04-10', 'Indeed', 'Recruitment channel', { status: { active: false, label: 'Inactive' } }), hired(4, '2024-03-31', 'SC Works'), hired(5, '2024-05-01', 'SC Works')];
  const result = D.calculateMonthlyHiring(rows, '2024-04');
  assert.equal(result.totalHired, 3); assert.equal(result.blocked, false);
  assert.deepEqual(result.sources, [{ name: 'Indeed', count: 2 }, { name: 'Employee referral', count: 1 }]);
  assert.equal(result.sources.reduce((sum, r) => sum + r.count, 0), result.totalHired);
});
test('matching source labels are normalized and missing sources remain in the total', () => {
  const rows = [hired(1, '2024-04-10', '  Indeed  '), hired(2, '2024-04-11', 'indeed'), hired(3, '2024-04-12', ' ', 'Employee referral'), hired(4, '2024-04-13', null, null)];
  const result = D.calculateMonthlyHiring(rows, '2024-04');
  assert.deepEqual(result.sources, [{ name: 'Indeed', count: 2 }, { name: 'Employee referral', count: 1 }, { name: 'Not recorded', count: 1 }]);
  assert.equal(result.issues.typeOnlySources, 1); assert.equal(result.issues.missingReferralSources, 1); assert.equal(result.totalHired, 4);
});
test('duplicate caregiver records count once and conflicting source records require review', () => {
  const row = hired(1, '2024-04-10', 'Indeed');
  const result = D.calculateMonthlyHiring([row, row], '2024-04'); assert.equal(result.totalHired, 1); assert.equal(result.issues.duplicateRows, 1);
  const conflict = D.calculateMonthlyHiring([row, { ...row, referredBy: { name: 'SC Works' } }], '2024-04'); assert.equal(conflict.blocked, true); assert.equal(conflict.totalHired, 1);
});
test('bad hire dates block hire/source defaults while bad termination dates do not change hires', () => {
  assert.equal(D.calculateMonthlyHiring([hired(1, null, 'Indeed')], '2024-04').blocked, true);
  assert.equal(D.calculateMonthlyHiring([hired(1, '2024-04-31', 'Indeed')], '2024-04').blocked, true);
  const result = D.calculateMonthlyHiring([hired(1, '2024-04-10', 'Indeed', '', { terminationDate: 'bad date' })], '2024-04');
  assert.equal(result.blocked, false); assert.equal(result.totalHired, 1);
});
test('no hires produces an explicit zero total and an empty source list', () => {
  const result = D.calculateMonthlyHiring([], '2024-04'); assert.equal(result.totalHired, 0); assert.deepEqual(result.sources, []); assert.equal(result.blocked, false);
  const entry = { roleId: 'recruiting', cadence: 'monthly', start: '2024-04-01', notes: '', values: { hired: { value: 0 }, sources: { sources: [] } } };
  assert.doesNotThrow(() => D.validateEntry(entry, D.defaultConfig(), '2025-01-01'));
});
test('automatic source defaults preserve saved, manually typed, partial, and deliberately cleared entries', () => {
  const c = D.calculateMonthlyHiring([hired(1, '2024-04-10', 'Indeed')], '2024-04');
  assert.deepEqual(D.sourceOfHirePrefill([{ name: '', count: '' }], false, c), { sources: [{ name: 'Indeed', count: 1 }] });
  assert.equal(D.sourceOfHirePrefill([], true, c), null); assert.equal(D.sourceOfHirePrefill([], false, c, true), null);
  assert.equal(D.sourceOfHirePrefill([{ name: 'Manual channel', count: '' }], false, c), null);
  assert.equal(D.sourceOfHirePrefill([{ name: '', count: 0 }], false, c), null);
});
test('source labels are not silently truncated or limited to the old 30 rows', () => {
  const rows = Array.from({ length: 40 }, (_, i) => hired(i, '2024-04-10', 'Source ' + i));
  const result = D.calculateMonthlyHiring(rows, '2024-04'); assert.equal(result.sources.length, 40); assert.equal(result.blocked, false);
  const tooMany = D.calculateMonthlyHiring(Array.from({ length: D.MAX_SOURCE_CHANNELS + 1 }, (_, i) => hired(i, '2024-04-10', 'Source ' + i)), '2024-04'); assert.equal(tooMany.blocked, true);
  const tooLong = D.calculateMonthlyHiring([hired(1, '2024-04-10', 'x'.repeat(D.MAX_SOURCE_NAME_LENGTH + 1))], '2024-04'); assert.equal(tooLong.blocked, true);
});
test('hire/source provenance records matching aggregates and manual overrides independently', () => {
  const defaults = { configured: true, source: 'AxisCare', calculatedAt: '2024-05-06T12:00:00Z', metrics: {}, hiring: D.calculateMonthlyHiring([hired(1, '2024-04-10', 'Indeed')], '2024-04') };
  const info = D.retentionSources({ hired: { value: 1 }, sources: { sources: [{ name: 'indeed', count: 1 }] } }, defaults);
  assert.equal(info.hired.source, 'AxisCare'); assert.equal(info.sources.source, 'AxisCare'); assert.equal(info.sources.method, 'hire-date-referrals-v1');
  const override = D.retentionSources({ sources: { sources: [{ name: 'Other', count: 1 }] } }, defaults); assert.equal(override.sources.source, 'Manual entry');
});
