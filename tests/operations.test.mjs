import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/domain.js';
const hire = (id, hireDate, interviewDate, startDate, extra = {}) => ({ id, hireDate, interviewDate, startDate, classCodes: [], ...extra });
const schedule = (scheduleId, doNotBill = false, doNotPay = false, type = 'Hourly') => ({ scheduleId, doNotBill, doNotPay, type });
const visit = (n, day = '2024-04-08', extra = {}) => ({ id: 's=' + n + ':d=' + day, clientId: n, caregiverId: n, scheduledStartDate: day + 'T09:00:00-04:00', scheduledEndDate: day + 'T17:00:00-04:00', type: 'Hourly', removed: false, ...extra });
test('time to hire averages interview-to-start calendar days for the complete hire-date cohort', () => {
  const rows = [hire(1, '2024-04-07', '2024-03-30', '2024-04-09', { terminationDate: '2024-04-10' }), hire(2, '2024-04-13', '2024-04-14', '2024-04-14', { status: { active: false } }), hire(3, '2024-04-06', null, null), hire(4, '2024-04-14', null, null)];
  const result = D.calculateTimeToHire(rows, { start: '2024-04-07', end: '2024-04-13' }, '2024-05-01');
  assert.equal(result.numerator, 10); assert.equal(result.denominator, 2); assert.equal(result.average, 5); assert.equal(result.blocked, false);
  const leap = D.calculateTimeToHire([hire(1, '2024-03-01', '2024-02-28', '2024-03-01')], { start: '2024-03-01', end: '2024-03-31' });
  assert.equal(leap.average, 2);
});
test('missing, reversed, future, and conflicting hiring dates withhold time defaults without blocking hire counts', () => {
  const range = { start: '2024-04-01', end: '2024-04-30' };
  for (const row of [hire(1, '2024-04-10', null, '2024-04-12'), hire(1, '2024-04-10', '2024-04-31', '2024-05-03'), hire(1, '2024-04-10', '2024-04-13', '2024-04-12'), hire(1, '2024-04-10', '2024-04-01', '2099-01-01')]) {
    assert.equal(D.calculateTimeToHire([row], range).blocked, true);
    assert.equal(D.calculateHiring([row], range).blocked, false);
  }
  const row = hire(1, '2024-04-10', '2024-04-01', '2024-04-12');
  assert.equal(D.calculateTimeToHire([row, row], range).denominator, 1);
  assert.equal(D.calculateTimeToHire([row, { ...row, startDate: '2024-04-13' }], range).blocked, true);
});
test('a zero-hire period yields N/A and time-to-hire rollups weight each caregiver equally', () => {
  const empty = D.calculateTimeToHire([], { start: '2024-04-01', end: '2024-04-30' });
  assert.equal(empty.average, null); assert.equal(empty.numerator, 0); assert.equal(empty.denominator, 0); assert.equal(empty.blocked, false);
  const metric = D.defaultConfig().metrics.find(m => m.id === 'time-to-hire');
  const entries = { 'recruiting/monthly/2024-03-01': { values: { 'time-to-hire': { numerator: 10, denominator: 1 } } }, 'recruiting/monthly/2024-04-01': { values: { 'time-to-hire': { numerator: 20, denominator: 4 } } } };
  assert.equal(D.summary(metric, entries, { start: '2024-03-01', end: '2024-04-30' }).value, 6);
});
test('time to hire excludes blank start dates and DNR from both days and the denominator only', () => {
  const range = { start: '2024-04-07', end: '2024-04-13' };
  const rows = [hire(1, '2024-04-08', '2024-04-01', '2024-04-09'), hire(2, '2024-04-08', '2024-04-10', '2024-04-10'),
    ...[null, undefined, '', '   '].map((start, index) => hire(index + 3, '2024-04-09', null, start)),
    hire(7, '2024-04-11', null, 'not-a-date', { classCodes: [' dnr '] }), hire(8, '2024-04-12', '2024-04-01', '2024-04-15', { classCodes: ['OTHER'] })];
  const result = D.calculateTimeToHire([...rows, rows[2]], range, '2024-05-01');
  assert.equal(result.numerator, 22); assert.equal(result.denominator, 3); assert.equal(result.average, 22 / 3);
  assert.equal(result.excludedWithoutStartDate, 4); assert.equal(result.excludedDnr, 1); assert.equal(result.blocked, false);
  assert.equal(result.method, D.TIME_TO_HIRE_METHOD);
  assert.equal(D.calculateHiring(rows, range).totalHired, 8);
  const excludedOnly = D.calculateTimeToHire(rows.slice(2, 7), range);
  assert.equal(excludedOnly.numerator, 0); assert.equal(excludedOnly.denominator, 0); assert.equal(excludedOnly.average, null); assert.equal(excludedOnly.blocked, false);
});
test('unknown caregiver classes withhold only the time-to-hire metric and conflicting eligible duplicates remain blocked', () => {
  const range = { start: '2024-04-01', end: '2024-04-30' };
  for (const classCodes of [null, undefined, [null], ['']]) {
    const rows = [hire(1, '2024-04-08', '2024-04-01', '2024-04-09', { classCodes })];
    const result = D.calculateTimeToHire(rows, range);
    assert.equal(result.blocked, true); assert.equal(result.issues.unverifiedClasses, 1); assert.match(result.reasons.join(' '), /DNR exclusion/);
    assert.equal(D.calculateHiring(rows, range).blocked, false);
    assert.equal(D.calculateMonthlyRetention(rows, '2024-04').metrics['retention-30'].blocked, false);
  }
  const excluded = hire(1, '2024-04-08', null, null);
  assert.equal(D.calculateTimeToHire([excluded, { ...excluded, interviewDate: '2024-04-01' }], range).blocked, false);
  assert.equal(D.calculateTimeToHire([excluded, { ...excluded, interviewDate: '2024-04-01', startDate: '2024-04-09' }], range).blocked, true);
});
test('weekly averages include reported zeroes and exclude missing weeks; primary totals remain intact', () => {
  const metric = D.defaultConfig().metrics.find(m => m.id === 'hired-weekly');
  const entries = Object.fromEntries([['2024-04-07', 6], ['2024-04-14', 0], ['2024-04-28', 2]].map(([start, value]) => ['recruiting/weekly/' + start, { values: { 'hired-weekly': { value } } }]));
  const result = D.summary(metric, entries, { start: '2024-04-01', end: '2024-05-04' });
  assert.equal(result.value, 8); assert.equal(result.weeklyAverage, 8 / 3); assert.equal(result.averageWeeks, 3); assert.equal(result.reported, 3); assert.equal(result.expected, 5);
  assert.equal(D.summary(metric, {}, { start: '2024-04-01', end: '2024-05-04' }).weeklyAverage, null);
});
test('active-caregiver goals match the same-week client census, including zero, and use the latest snapshot', () => {
  const config = D.defaultConfig(), m = config.metrics.find(m => m.id === 'active-caregivers');
  assert.doesNotThrow(() => D.validateConfig(config));
  assert.deepEqual([D.resolvedGoal(m, { values: { census: { value: 0 } } }).min, D.resolvedGoal(m, { values: { census: { value: 0 } } }).max], [0, 0]);
  assert.equal(D.status(2, D.resolvedGoal(m, { values: { census: { value: 2 } } })), 'on-track');
  assert.equal(D.status(3, D.resolvedGoal(m, { values: { census: { value: 2 } } })), 'behind');
  assert.equal(D.status(2, D.resolvedGoal(m, { values: {} })), 'tracking');
  const entries = { 'scheduling/weekly/2024-04-07': { values: { census: { value: 20 }, 'active-caregivers': { value: 18 } } }, 'scheduling/weekly/2024-04-14': { values: { census: { value: 22 }, 'active-caregivers': { value: 22 } } } };
  const result = D.summary(m, entries, { start: '2024-04-01', end: '2024-04-30' });
  assert.equal(result.value, 22); assert.equal(result.weeklyAverage, 20); assert.equal(result.goal.min, 22); assert.equal(result.state, 'on-track');
});
test('configuration upgrades add operations KPIs once and preserve customized goals and archived metrics', () => {
  const old = D.defaultConfig(); old.metrics = old.metrics.filter(m => !['active-caregivers', 'time-to-hire-weekly'].includes(m.id));
  old.metrics.find(m => m.id === 'time-to-hire').goal.max = 7;
  old.metrics.find(m => m.id === 'time-to-hire').denominatorLabel = 'Caregivers hired in this period';
  old.metrics.find(m => m.id === 'time-to-hire').description = 'For caregivers whose hire date falls in this report period, average start date minus interview date. Counts include later departures. Missing or invalid dates require review before applying the default.';
  const upgraded = D.upgradeConfig(old);
  assert.equal(upgraded.metrics.find(m => m.id === 'time-to-hire').goal.max, 7);
  assert.match(upgraded.metrics.find(m => m.id === 'time-to-hire').denominatorLabel, /start date, excluding DNR/);
  assert.match(upgraded.metrics.find(m => m.id === 'time-to-hire').description, /Excludes caregivers without a start date/);
  upgraded.metrics.find(m => m.id === 'active-caregivers').active = false;
  assert.deepEqual(D.upgradeConfig(upgraded), upgraded);
});
test('scheduled hours respect billing/payroll flags, open visits, removed visits, and unique people', () => {
  const visits = [visit(1), visit(2, '2024-04-08', { clientId: 1, caregiverId: 1 }), visit(3, '2024-04-08', { clientId: 2, caregiverId: null }), visit(4, '2024-04-08', { clientId: 3, caregiverId: 2 }), visit(5, '2024-04-08', { removed: true, clientId: 99, caregiverId: 99 })];
  const result = D.calculateSchedulingDefaults([...visits, visits[0]], [schedule(1), schedule(2, true), schedule(3), schedule(4, true, true)], '2024-04-07');
  assert.equal(result.metrics.billable.value, 16); assert.equal(result.metrics.payroll.value, 16);
  assert.equal(result.metrics.census.value, 3); assert.equal(result.metrics['active-caregivers'].value, 2); assert.equal(result.includedVisits, 4);
  assert.ok(Object.values(result.metrics).every(m => !m.blocked));
});
test('entire shifts belong to their start week, while carry-in visits still establish participation', () => {
  const visits = [visit(1, '2024-04-06', { scheduledStartDate: '2024-04-06T22:00:00-04:00', scheduledEndDate: '2024-04-07T02:00:00-04:00' }), visit(2, '2024-04-13', { scheduledStartDate: '2024-04-13T22:00:00-04:00', scheduledEndDate: '2024-04-14T06:00:00-04:00' }), visit(3, '2024-04-14')];
  // No parent for the carry-in: it must not block this week's hour defaults.
  const result = D.calculateSchedulingDefaults(visits, [schedule(2), schedule(3)], '2024-04-07');
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 8); assert.equal(result.metrics.census.value, 2);
  assert.equal(result.metrics['active-caregivers'].value, 2); assert.equal(result.includedVisits, 2); assert.equal(result.hourVisits, 1);
  assert.ok(Object.values(result.metrics).every(metric => !metric.blocked));
  assert.deepEqual(D.requiredScheduleIds(visits, '2024-04-07'), ['2']);
  assert.deepEqual(D.requiredCaregiverIds(visits, '2024-04-07'), ['1', '2']);
  const next = D.calculateSchedulingDefaults(visits, [schedule(3)], '2024-04-14');
  assert.equal(next.metrics.billable.value, 8); assert.equal(next.metrics.payroll.value, 8);
  assert.equal(next.metrics.census.value, 2); assert.equal(next.hourVisits, 1);
  assert.ok(Object.values(next.metrics).every(metric => !metric.blocked));
  assert.equal(result.metrics.billable.method, D.SCHEDULING_METHOD);
  assert.equal(result.metrics.census.method, 'scheduled-visits-v1');
});
test('Eastern week boundaries and overnight durations handle daylight-saving changes', () => {
  assert.equal((D.zonedMidnight('2024-03-17') - D.zonedMidnight('2024-03-10')) / 3600000, 167);
  assert.equal((D.zonedMidnight('2024-11-10') - D.zonedMidnight('2024-11-03')) / 3600000, 169);
  const spring = visit(1, '2024-03-10', { scheduledStartDate: '2024-03-10T01:00:00-05:00', scheduledEndDate: '2024-03-10T04:00:00-04:00' });
  const fall = visit(1, '2024-11-03', { scheduledStartDate: '2024-11-03T01:00:00-04:00', scheduledEndDate: '2024-11-03T02:00:00-05:00' });
  assert.equal(D.calculateSchedulingDefaults([spring], [schedule(1)], '2024-03-10').metrics.billable.value, 2);
  assert.equal(D.calculateSchedulingDefaults([fall], [schedule(1)], '2024-11-03').metrics.billable.value, 2);
});
test('start-week hours are counted once across years, exact midnights and a daylight-saving transition', () => {
  const overnight = visit(1, '2022-12-31', { scheduledStartDate: '2022-12-31T22:00:00-05:00', scheduledEndDate: '2023-01-01T06:00:00-05:00' });
  const midnightEnd = visit(2, '2022-12-31', { scheduledStartDate: '2022-12-31T23:00:00-05:00', scheduledEndDate: '2023-01-01T00:00:00-05:00' });
  const midnightStart = visit(3, '2023-01-01', { scheduledStartDate: '2023-01-01T00:00:00-05:00', scheduledEndDate: '2023-01-01T02:00:00-05:00' });
  const visits = [overnight, midnightEnd, midnightStart], schedules = [schedule(1), schedule(2), schedule(3)];
  const prior = D.calculateSchedulingDefaults(visits, schedules, '2022-12-25'), next = D.calculateSchedulingDefaults(visits, schedules, '2023-01-01');
  assert.equal(prior.metrics.billable.value, 9); assert.equal(next.metrics.billable.value, 2);
  assert.equal(prior.metrics.payroll.value + next.metrics.payroll.value, 11);
  assert.equal(prior.hourVisits, 2); assert.equal(next.hourVisits, 1);
  assert.equal(prior.metrics.census.value, 2); assert.equal(next.metrics.census.value, 2);
  const spring = visit(1, '2024-03-09', { scheduledStartDate: '2024-03-09T23:00:00-05:00', scheduledEndDate: '2024-03-10T04:00:00-04:00' });
  assert.equal(D.calculateSchedulingDefaults([spring], [schedule(1)], '2024-03-03').metrics.billable.value, 4);
  const carried = D.calculateSchedulingDefaults([{ ...spring, caregiverId: undefined }], [], '2024-03-10');
  assert.equal(carried.metrics.billable.value, 0); assert.equal(carried.metrics.payroll.value, 0);
  assert.equal(carried.metrics.payroll.blocked, false); assert.equal(carried.metrics['active-caregivers'].blocked, true);
});
test('unresolved zero or unreadable schedule references are distinguished without assuming eligibility', () => {
  for (const [id, message] of [['v=10:s=0:d=2024-04-08', /zero schedule reference/], ['v=10:d=2024-04-08', /readable schedule reference/]]) {
    const result = D.calculateSchedulingDefaults([visit(1, '2024-04-08', { id })], [], '2024-04-07');
    for (const field of ['billable', 'payroll']) { assert.equal(result.metrics[field].blocked, true); assert.match(result.metrics[field].reasons.join(' '), message); assert.equal(result.metrics[field].reviewVisitCount, 1); }
    assert.equal(result.metrics.census.blocked, false);
    assert.ok(!JSON.stringify(result).includes(id));
  }
});
test('unavailable historical flags withhold hours but preserve complete dated-visit census counts', () => {
  const result = D.calculateSchedulingDefaults([visit(1)], [], '2024-04-07');
  assert.equal(result.metrics.billable.blocked, true); assert.equal(result.metrics.payroll.blocked, true);
  assert.equal(result.metrics.census.blocked, false); assert.equal(result.metrics['active-caregivers'].blocked, false);
  const noPayFlag = D.calculateSchedulingDefaults([visit(1)], [{ scheduleId: 1, type: 'Hourly', doNotBill: false }], '2024-04-07');
  assert.equal(noPayFlag.metrics.billable.blocked, false); assert.equal(noPayFlag.metrics.payroll.blocked, true);
});
test('daily/fixed visits, conflicting duplicates, and malformed timestamps cannot produce apparent hour defaults', () => {
  const daily = D.calculateSchedulingDefaults([visit(1, '2024-04-08', { type: 'Daily' })], [schedule(1, false, false, 'Daily')], '2024-04-07');
  assert.equal(daily.metrics.billable.blocked, true); assert.equal(daily.metrics.census.value, 1);
  const row = visit(1), conflict = D.calculateSchedulingDefaults([row, { ...row, caregiverId: 10 }], [schedule(1)], '2024-04-07');
  assert.ok(Object.values(conflict.metrics).every(m => m.blocked));
  for (const value of ['2024-04-08T09:00:00', '2024-02-30T09:00:00-05:00']) assert.ok(Object.values(D.calculateSchedulingDefaults([{ ...row, scheduledStartDate: value }], [schedule(1)], '2024-04-07').metrics).every(m => m.blocked));
});
test('a week without visits has explicit zero counts and hours, with no assumed eligible population', () => {
  const result = D.calculateSchedulingDefaults([], [], '2024-04-07');
  assert.ok(Object.values(result.metrics).every(m => m.value === 0 && !m.blocked));
  assert.equal(D.visitScheduleId('v=4:s=123:d=2024-04-07'), '123'); assert.equal(D.visitScheduleId('v=4:d=2024-04-07'), null);
});
test('required schedule IDs use only dated visits starting in the week and normalize numeric IDs', () => {
  const visits = [visit(1), visit(1, '2024-04-09'), visit(2, '2024-04-08', { removed: true }), visit(3, '2024-04-14'), visit(4, '2024-04-08', { id: 'v=1:d=2024-04-08' }), visit(5, '2024-04-08', { scheduledStartDate: 'invalid' })];
  assert.deepEqual(D.requiredScheduleIds(visits, '2024-04-07'), ['1']);
  assert.equal(D.visitScheduleId('v=5:s=00012:d=2024-04-08'), '12');
});
test('zero is never a parent schedule lookup and standalone reads use only complete visit keys starting this week', () => {
  const one = visit(1, '2024-04-08', { id: 'v=123:s=0:d=2024-04-08' });
  const complete = { ...one, id: 'v=124:s=0:d=2024-04-08', doNotBill: false, doNotPay: true };
  const rows = [one, one, complete, { ...one, id: 's=0:d=2024-04-08' }, { ...one, id: 'v=0:s=0:d=2024-04-08' }, { ...one, id: 'v=125:s=0:d=2024-02-30' }, { ...one, id: 'v=126:s=0:d=2024-04-08', removed: true }, visit(1)];
  assert.deepEqual(D.requiredScheduleIds(rows, '2024-04-07'), ['1']);
  assert.deepEqual(D.requiredStandaloneVisits(rows, '2024-04-07').map(row => row.id), [one.id]);
  assert.deepEqual(D.requiredStandaloneVisits(rows, '2024-04-14'), []);
});
test('explicit per-visit flags cover standalone visits, override parent flags, and remain independent by KPI', () => {
  const rows = [visit(1, '2024-04-08', { id: 'v=100:s=0:d=2024-04-08', doNotBill: false, doNotPay: true }), visit(1, '2024-04-09', { doNotBill: true, doNotPay: false })];
  const result = D.calculateSchedulingDefaults(rows, [schedule(1, false, true)], '2024-04-07');
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 8); assert.ok(Object.values(result.metrics).every(m => !m.blocked));
  assert.deepEqual(result.standaloneEligibility, { visits: 1, billingFlagsAvailable: 1, assignedVisits: 1, payrollFlagsAvailable: 1 });
  const partial = D.calculateSchedulingDefaults([{ ...rows[0], doNotPay: undefined }], [], '2024-04-07');
  assert.equal(partial.metrics.billable.blocked, false); assert.equal(partial.metrics.payroll.blocked, true);
  assert.match(partial.metrics.payroll.reasons.join(' '), /explicit do-not-pay flag/);
  const open = D.calculateSchedulingDefaults([{ ...rows[0], caregiverId: null, doNotPay: undefined }], [], '2024-04-07');
  assert.equal(open.metrics.payroll.value, 0); assert.equal(open.metrics.payroll.blocked, false);
});
test('matched detail flags fill only their own visit; conflicts and nonboolean flags never make defaults complete', () => {
  const row = visit(1, '2024-04-08', { id: 'v=100:s=0:d=2024-04-08' });
  const result = D.calculateSchedulingDefaults([row], [], '2024-04-07', { visitSettings: [{ id: row.id, doNotBill: false, doNotPay: false }] });
  assert.equal(result.metrics.billable.value, 8); assert.equal(result.metrics.payroll.value, 8); assert.equal(result.metrics.billable.blocked, false);
  const wrong = D.calculateSchedulingDefaults([row], [], '2024-04-07', { visitSettings: [{ id: 'v=999:s=0:d=2024-04-08', doNotBill: false, doNotPay: false }] });
  assert.equal(wrong.metrics.billable.blocked, true); assert.equal(wrong.metrics.payroll.blocked, true);
  for (const flag of [null, undefined, 0, 'false']) {
    const unknown = D.calculateSchedulingDefaults([{ ...row, doNotBill: flag, doNotPay: flag }], [], '2024-04-07');
    assert.equal(unknown.metrics.billable.blocked, true); assert.equal(unknown.metrics.payroll.blocked, true);
  }
  const conflict = D.calculateSchedulingDefaults([{ ...row, doNotBill: true }], [], '2024-04-07', { visitSettings: [{ id: row.id, doNotBill: false, doNotPay: false }] });
  assert.equal(conflict.metrics.billable.blocked, true); assert.equal(conflict.metrics.payroll.blocked, false); assert.equal(conflict.metrics.census.blocked, false);
});
test('review diagnostics count unique affected visits without returning visit or person identifiers', () => {
  const a = visit(1), b = visit(2, '2024-04-08', { caregiverId: null });
  const result = D.calculateSchedulingDefaults([a, a, b], [], '2024-04-07');
  assert.equal(result.metrics.billable.reviewVisitCount, 2); assert.equal(result.metrics.payroll.reviewVisitCount, 1);
  assert.equal(result.metrics.billable.reviewReasons[0].visits, 2);
  assert.ok(!JSON.stringify(result).includes(a.id)); assert.ok(!JSON.stringify(result).includes('"caregiverId"'));
});
test('DNR excludes a caregiver once across visits while retaining that caregiver’s billable and payroll hours', () => {
  const visits = [visit(1), visit(1, '2024-04-09'), visit(2)];
  const result = D.calculateSchedulingDefaults(visits, [schedule(1), schedule(2)], '2024-04-07', { excludedCaregiverIds: ['1', '999'] });
  assert.equal(result.metrics['active-caregivers'].value, 1); assert.equal(result.excludedCaregiverCount, 1);
  assert.equal(result.metrics.billable.value, 24); assert.equal(result.metrics.payroll.value, 24); assert.equal(result.metrics.census.value, 2);
  assert.equal(result.metrics['active-caregivers'].method, 'scheduled-caregivers-exclude-dnr-v1');
});
test('DNR class verification failure is limited to the active-caregiver metric', () => {
  const result = D.calculateSchedulingDefaults([visit(1)], [schedule(1)], '2024-04-07', { caregiverClassError: 'DNR class lookup unavailable.' });
  assert.equal(result.metrics['active-caregivers'].blocked, true);
  assert.equal(result.metrics.billable.blocked, false); assert.equal(result.metrics.payroll.blocked, false); assert.equal(result.metrics.census.blocked, false);
});
test('visit-scope comparison distinguishes carry-in visits and scheduled versus rounded durations', () => {
  const carry = visit(1, '2024-04-06', { scheduledStartDate: '2024-04-06T23:00:00-04:00', scheduledEndDate: '2024-04-07T01:00:00-04:00' });
  const weekday = visit(2, '2024-04-08', { roundedStartDate: '2024-04-08T09:15:00-04:00', roundedEndDate: '2024-04-08T16:45:00-04:00' });
  const overnight = visit(3, '2024-04-13', { scheduledStartDate: '2024-04-13T22:00:00-04:00', scheduledEndDate: '2024-04-14T02:00:00-04:00', roundedStartDate: '2024-04-13T22:15:00-04:00', roundedEndDate: '2024-04-14T01:45:00-04:00' });
  const result = D.scheduleComparison([carry, weekday, weekday, overnight], '2024-04-07');
  assert.equal(result.available, true); assert.equal(result.overlappingVisits, 3); assert.equal(result.startingVisits, 2);
  assert.equal(result.carryInVisits, 1); assert.equal(result.carryOutVisits, 1);
  assert.equal(result.clippedScheduledHours, 11); assert.equal(result.startingScheduledHours, 12); assert.equal(result.startingRoundedHours, 11);
});
test('unavailable comparison inputs never become complete zero totals, and hour display preserves hundredths', () => {
  const result = D.scheduleComparison([visit(1)], '2024-04-07');
  assert.equal(result.available, true); assert.equal(result.startingRoundedHours, null); assert.equal(result.missingRoundedRecords, 1);
  const invalid = D.scheduleComparison([visit(1, '2024-04-08', { scheduledStartDate: 'bad date' })], '2024-04-07');
  assert.equal(invalid.available, false); assert.equal(invalid.startingScheduledHours, null);
  assert.equal(D.format(706.75, 'hours'), '706.75');
});
