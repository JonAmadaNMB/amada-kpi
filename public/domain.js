// Shared, dependency-free business rules. Calendar math uses UTC calendar dates;
// today's date is always resolved in the agency's America/New_York timezone.
export const TZ = 'America/New_York';
export const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const iso = d => d.toISOString().slice(0, 10);
export const date = s => new Date(`${s}T12:00:00Z`);
export const addDays = (s, n) => { const d = date(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const monthStart = s => s.slice(0, 7) + '-01';
export function shiftMonth(s, n) { const d = date(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); }
export const monthEnd = s => addDays(shiftMonth(s, 1), -1);
export const weekStart = s => addDays(s, -date(s).getUTCDay());
export const firstMonday = s => { const start = monthStart(s); return addDays(start, (8 - date(start).getUTCDay()) % 7); };
export const periodEnd = (s, cadence) => cadence === 'weekly' ? addDays(s, 6) : monthEnd(s);
export const dueDate = (s, cadence) => cadence === 'weekly' ? addDays(s, 8) : firstMonday(shiftMonth(s, 1));
export const shortDate = s => date(s).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
export const longDate = s => date(s).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
export const monthLabel = s => date(s).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
export function latestDue(cadence, now = today()) {
  if (cadence === 'weekly') {
    let start = addDays(weekStart(now), -7);
    if (dueDate(start, cadence) > now) start = addDays(start, -7);
    return start;
  }
  let start = shiftMonth(now, -1);
  if (dueDate(start, cadence) > now) start = shiftMonth(start, -1);
  return start;
}
export function presetRange(name, now = today()) {
  if (name === 'last-week') { const start = addDays(weekStart(now), -7); return { start, end: addDays(start, 6) }; }
  if (name === 'this-month') return { start: monthStart(now), end: now };
  if (name === 'quarter') { const d = date(now); const start = `${now.slice(0, 4)}-${String(Math.floor(d.getUTCMonth() / 3) * 3 + 1).padStart(2, '0')}-01`; return { start, end: now }; }
  if (name === 'year') return { start: now.slice(0, 4) + '-01-01', end: now };
  if (name === '3-months') return { start: shiftMonth(now, -3), end: addDays(monthStart(now), -1) };
  return { start: shiftMonth(now, -1), end: addDays(monthStart(now), -1) };
}
export function periods(cadence, range) {
  const result = [];
  let start = cadence === 'weekly' ? weekStart(range.start) : monthStart(range.start);
  for (let i = 0; i < 800 && start <= range.end; i++) {
    const end = periodEnd(start, cadence);
    if (end >= range.start && end <= range.end && end < today()) result.push(start);
    start = cadence === 'weekly' ? addDays(start, 7) : shiftMonth(start, 1);
  }
  return result;
}
export const ROLES = [
  { id: 'marketing', name: 'Marketer', short: 'Marketing', color: '#00d4ff', icon: 'megaphone', description: 'Build relationships. Grow your reach.' },
  { id: 'scheduling', name: 'Scheduler', short: 'Scheduling', color: '#a481ff', icon: 'calendar', description: 'The right care, at the right time.' },
  { id: 'care', name: 'RN / Client Care Coordinator', short: 'Client Care', color: '#ff5ba9', icon: 'heart', description: 'Better experiences. More connected care.' },
  { id: 'recruiting', name: 'Recruiter & Retention Manager', short: 'Recruiting', color: '#ffc857', icon: 'users', description: 'Find great people. Help them thrive.' }
];
const goal = (min = null, max = null, extra = {}) => ({ min, max, ...extra });
function metric(id, roleId, name, cadence, unit, target, extra = {}) {
  return { id, roleId, name, cadence, unit, goal: target, kind: 'number', aggregation: 'sum', active: true, description: '', ...extra };
}
export const RETENTION_IDS = ['monthly-retention', 'retention-30', 'retention-60', 'retention-90', 'retention-180', 'retention-365'];
export const MAX_SOURCE_CHANNELS = 200;
export const MAX_SOURCE_NAME_LENGTH = 200;
export const hiringFieldIds = cadence => cadence === 'weekly' ? { hired: 'hired-weekly', sources: 'sources-weekly' } : { hired: 'hired', sources: 'sources' };
export const timeToHireId = cadence => cadence === 'weekly' ? 'time-to-hire-weekly' : 'time-to-hire';
export const TIME_TO_HIRE_METHOD = 'interview-to-start-started-exclude-dnr-v2';
export const SCHEDULING_IDS = ['billable', 'payroll', 'census', 'active-caregivers'];
export const TERMINATION_METHOD = 'weekly-formal-termination-date-v1';
const TERMINATION_DESCRIPTION = 'Unique AxisCare caregivers whose formal termination date falls in this Sunday–Saturday week. Includes DNR caregivers with an actual termination date. Inactive or DNR status alone is not a termination. Saved values and manual edits are preserved.';
const PREVIOUS_OVERTIME_DESCRIPTION = 'Unbillable overtime hours = payroll overtime hours minus billable overtime hours for the same reporting week, with a minimum of zero. The documented AxisCare API does not expose these overtime totals; enter verified report totals in the calculator or enter this KPI manually.';
const OVERTIME_DESCRIPTION = 'Scheduled estimate: payroll overtime is payable hours above 40 per caregiver; billable overtime is billable hours above 40 for each caregiver–client pair in this Sunday–Saturday week. Full shifts belong to their start week. Unbillable overtime is payroll overtime minus billable overtime, minimum zero. Review against final reports, or enter verified totals manually.';
export const OVERTIME_METHOD = 'scheduled-caregiver-client-overtime-40-v1';
export const MARKETING_IDS = ['marketing-interactions', 'marketing-new-leads', 'marketing-assessments', 'marketing-agreements'];
export function welcomeHomeSettings() { return { communityIds: [], interactionTypeIds: [], assessmentTypeIds: [], saleDateColumn: '' }; }
export const normalizeExportColumn = value => String(value).trim().replace(/^\ufeff/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[\s-]+/g, '_');
export function validateWelcomeHomeSettings(settings) {
  const keys = ['communityIds', 'interactionTypeIds', 'assessmentTypeIds', 'saleDateColumn'];
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || Object.keys(settings).some(key => !keys.includes(key))) throw Error('Invalid WelcomeHome settings. Store the API token only in Netlify.');
  for (const key of keys.slice(0, 3)) if (!Array.isArray(settings[key]) || settings[key].length > (key === 'communityIds' ? 20 : 100) || settings[key].some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(settings[key]).size !== settings[key].length) throw Error('WelcomeHome selections need unique positive whole IDs.');
  if (typeof settings.saleDateColumn !== 'string' || settings.saleDateColumn.length > 80 || settings.saleDateColumn && !/^[A-Za-z][A-Za-z0-9_ .-]*$/.test(settings.saleDateColumn)) throw Error('Invalid WelcomeHome Sale-date column.');
  if (['created_at', 'updated_at', 'status_changed_at', 'stage_changed_at', 'initial_contact_at', 'last_contact_at', 'next_activity_scheduled_at'].includes(normalizeExportColumn(settings.saleDateColumn))) throw Error('Use a retained Sale milestone date, not a generic record, status or stage-change timestamp.');
  return settings;
}
export function marketingMetrics() {
  return [
    metric(MARKETING_IDS[0], 'marketing', 'Interactions · completed', 'weekly', 'count', goal(), { description: 'WelcomeHome activities completed during this Sunday–Saturday week. Counts all completed activity types unless selected types are configured in Administration. Scheduled or discarded activities are excluded.' }),
    metric(MARKETING_IDS[1], 'marketing', 'New leads', 'weekly', 'count', goal(), { description: 'WelcomeHome prospect records created during this reporting week. Excludes drafts, discarded records and merged duplicates. Later closure or move-in does not remove a lead from its creation week.' }),
    metric(MARKETING_IDS[2], 'marketing', 'Assessments performed', 'weekly', 'count', goal(), { description: 'WelcomeHome Assessment activities whose completed_at date falls in this reporting week. An exact, unique Assessment type is detected automatically; select types in Administration to override it.' }),
    metric(MARKETING_IDS[3], 'marketing', 'Client agreements · Sale', 'weekly', 'count', goal(), { description: 'Prospects reaching Sale during this reporting week, using a verified retained Sale milestone date from the WelcomeHome export. Current stage alone has no weekly date; leave manual unless a suitable date column is configured.' })
  ];
}
export const SCHEDULING_METHOD = 'scheduled-shift-start-visit-flags-v3';
const BILLABLE_DESCRIPTION = 'Full scheduled hours for eligible visits starting in this Sunday–Saturday week, including open billable visits and hours after Saturday midnight. Uses explicit visit eligibility when available, otherwise linked schedule settings. Standalone visits require their own eligibility flags. Review adjustments before saving.';
export function timeToHireMetric(cadence = 'monthly') {
  return metric(timeToHireId(cadence), 'recruiting', `Average time to hire${cadence === 'weekly' ? ' · weekly' : ''}`, cadence, 'days', goal(null, 10), { kind: 'ratio', aggregation: 'average', numeratorLabel: 'Total calendar days from interview to start', denominatorLabel: 'Hires in this period with a start date, excluding DNR', description: 'For caregivers hired in this report period who have a start date and do not have current class code DNR, average start date minus interview date. Excludes caregivers without a start date from both total days and caregiver count. Includes later departures. Invalid dates or unverified classes require review.' });
}
export function activeCaregiversMetric() {
  return metric('active-caregivers', 'scheduling', 'Active caregivers · scheduled', 'weekly', 'count', goal(null, null, { dynamic: 'census', comparison: 'equal' }), { aggregation: 'latest', description: 'Unique caregivers assigned to non-removed visits overlapping this Sunday–Saturday week, excluding caregivers with current AxisCare class code DNR (Exclude from all shift recommendations). Goal equals this same week’s active client census. Current Active/Inactive status is not used.' });
}
export function weeklyHiringMetrics() {
  return [
    metric('hired-weekly', 'recruiting', 'Caregivers hired · weekly', 'weekly', 'count', goal(), { description: 'AxisCare hire dates from Sunday through Saturday, including caregivers who later left. The monthly hiring goal remains separate.' }),
    metric('sources-weekly', 'recruiting', 'Source of hire · weekly', 'weekly', 'count', goal(), { kind: 'sources', description: 'Referral sources for the same Sunday–Saturday hires. Source counts must equal weekly caregivers hired when both are reported.' })
  ];
}
export function monthlyRetentionMetric() {
  return metric('monthly-retention', 'recruiting', 'Monthly workforce retention', 'monthly', 'percent', goal(), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Beginning-of-month caregivers retained through month-end', denominatorLabel: 'Caregivers employed before the month began', description: 'Formal termination dates only. Tracks the beginning workforce through month-end; excludes new hires during this month. No goal is set yet.' });
}
export function upgradeConfig(input) {
  const config = structuredClone(input);
  for (const m of marketingMetrics()) if (!config.metrics.some(existing => existing.id === m.id)) config.metrics.push(m);
  if (!config.welcomeHome) config.welcomeHome = welcomeHomeSettings();
  if (!config.metrics.some(m => m.id === 'monthly-retention')) config.metrics.push(monthlyRetentionMetric());
  for (const m of weeklyHiringMetrics()) if (!config.metrics.some(existing => existing.id === m.id)) config.metrics.push(m);
  for (const m of [timeToHireMetric('weekly'), activeCaregiversMetric()]) if (!config.metrics.some(existing => existing.id === m.id)) config.metrics.push(m);
  const timeToHire = config.metrics.find(m => m.id === 'time-to-hire');
  if (timeToHire && !timeToHire.description) Object.assign(timeToHire, { description: timeToHireMetric().description, numeratorLabel: timeToHireMetric().numeratorLabel });
  for (const cadence of ['weekly', 'monthly']) {
    const m = config.metrics.find(item => item.id === timeToHireId(cadence)), updated = timeToHireMetric(cadence);
    if (!m) continue;
    if (m.denominatorLabel === 'Caregivers hired in this period') m.denominatorLabel = updated.denominatorLabel;
    if (m.description === 'For caregivers whose hire date falls in this report period, average start date minus interview date. Counts include later departures. Missing or invalid dates require review before applying the default.') m.description = updated.description;
  }
  const census = config.metrics.find(m => m.id === 'census');
  if (census?.description === 'Snapshot at the end of the week. The dashboard shows the latest snapshot, never a sum.') census.description = 'Unique clients with non-removed scheduled visits overlapping this reporting week. Dashboard shows the latest reported week; weekly averages are shown separately.';
  for (const m of config.metrics) if (RETENTION_IDS.includes(m.id)) {
    if (m.numeratorLabel === 'Caregivers still active at milestone') m.numeratorLabel = 'Caregivers retained through the milestone';
    if (m.description === 'Only include hires who have reached this milestone. Use a new eligible cohort each month; do not repeatedly count the same hires.') m.description = 'Hires whose milestone falls in this reporting month. Formal termination dates determine retention; inactive status does not reduce it.';
  }
  const caregivers = config.metrics.find(m => m.id === 'active-caregivers');
  if (caregivers?.description === 'Unique caregivers assigned to non-removed visits overlapping this Sunday–Saturday week. Goal equals this same week’s active client census. Current Active/Inactive status is not used.') caregivers.description = activeCaregiversMetric().description;
  const billable = config.metrics.find(m => m.id === 'billable');
  if (['Scheduled visit hours eligible for billing, including open visits. Uses scheduled times and the linked schedule’s do-not-bill setting. Review adjustments before saving.', 'Full scheduled hours for eligible visits starting in this Sunday–Saturday week, including open billable visits and hours after Saturday midnight. Uses scheduled times and the linked schedule’s do-not-bill setting. Review adjustments before saving.'].includes(billable?.description)) billable.description = BILLABLE_DESCRIPTION;
  const terminations = config.metrics.find(m => m.id === 'terminations'), overtime = config.metrics.find(m => m.id === 'overtime');
  if (terminations && !terminations.description) terminations.description = TERMINATION_DESCRIPTION;
  if (overtime && (!overtime.description || overtime.description === PREVIOUS_OVERTIME_DESCRIPTION)) overtime.description = OVERTIME_DESCRIPTION;
  config.version = Math.max(6, config.version || 1);
  return config;
}
export function defaultConfig() {
  return { version: 6, welcomeHome: welcomeHomeSettings(), roles: structuredClone(ROLES), metrics: [
    metric('contacts', 'marketing', 'Contacts per day', 'weekly', 'contacts/day', goal(10, null, { stretch: 15 }), { kind: 'ratio', aggregation: 'average', numeratorLabel: 'Total contacts', denominatorLabel: 'Working days', description: 'Average contacts per working day. Enter total contacts and days worked. 10 is the minimum; 15 is a stretch goal, so exceeding 15 still meets the goal.' }),
    metric('referrals', 'marketing', 'Referrals', 'weekly', 'count', goal(4)),
    metric('marketing-conversion', 'marketing', 'Assessment-to-sale conversion', 'weekly', 'percent', goal(75), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Assessments converted to sales', denominatorLabel: 'Assessments in the same cohort', description: 'Use the same assessment cohort in both counts. A zero denominator is not a 0% result.' }),
    metric('new-clients', 'marketing', 'New clients', 'weekly', 'count', goal(3)),
    metric('condition-hours', 'marketing', 'Hours added · condition changes', 'monthly', 'hours', goal(), { description: 'Additional hours for existing clients following a condition change.' }),
    ...marketingMetrics(),
    metric('billable', 'scheduling', 'Billable hours', 'weekly', 'hours', goal(1000), { description: BILLABLE_DESCRIPTION }),
    metric('payroll', 'scheduling', 'Payroll hours', 'weekly', 'hours', goal(null, null, { dynamic: 'billable', offset: 160 }), { description: 'Maximum = billable hours in this same week minus 160, with a floor of zero.' }),
    metric('terminations', 'scheduling', 'Caregiver terminations', 'weekly', 'count', goal(), { description: TERMINATION_DESCRIPTION }),
    metric('census', 'scheduling', 'Active client census', 'weekly', 'count', goal(), { aggregation: 'latest', description: 'Unique clients with non-removed scheduled visits overlapping this reporting week. Dashboard shows the latest reported week; weekly averages are shown separately.' }),
    activeCaregiversMetric(),
    metric('missed', 'scheduling', 'Missed shift hours', 'weekly', 'hours', goal()),
    metric('overtime', 'scheduling', 'Unbillable overtime', 'weekly', 'hours', goal(null, 40, { strict: true }), { description: OVERTIME_DESCRIPTION }),
    metric('call-cycle', 'care', 'Client call cycle', 'weekly', 'count', goal(30)),
    metric('assessments', 'care', 'Client assessments', 'weekly', 'count', goal(3), { description: 'Sales / intake assessments. RN clinical assessments are tracked separately below.' }),
    metric('care-conversion', 'care', 'Assessment-to-sale conversion', 'weekly', 'percent', goal(75), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Assessments converted to sales', denominatorLabel: 'Assessments in the same cohort' }),
    metric('end-of-care', 'care', 'End of care', 'weekly', 'count', goal()),
    metric('rn-assessments', 'care', 'RN assessments', 'weekly', 'count', goal()),
    metric('care-hours', 'care', 'Hours added', 'weekly', 'hours', goal()),
    metric('hired', 'recruiting', 'Caregivers hired', 'monthly', 'count', goal(16)),
    ...weeklyHiringMetrics(),
    timeToHireMetric('weekly'),
    monthlyRetentionMetric(),
    ...[['30', 50], ['60', 45], ['90', 20], ['180', 15], ['365', 13]].map(([days, target]) => metric(`retention-${days}`, 'recruiting', days === '90' ? '90-day retention' : days === '180' ? '180-day retention' : days === '365' ? '1-year retention' : `${days}-day retention`, 'monthly', 'percent', goal(target), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Caregivers retained through the milestone', denominatorLabel: 'Hires eligible for this milestone', description: 'Hires whose milestone falls in this reporting month. Formal termination dates determine retention; inactive status does not reduce it.' })),
    metric('sources', 'recruiting', 'Source of hire', 'monthly', 'count', goal(), { kind: 'sources', description: 'AxisCare referral sources for caregivers hired during this month, including later departures. Counts by source reconcile to total hires. Missing sources appear as Not recorded. Conversion or ROI also needs applicant and cost data.' }),
    metric('engagement', 'recruiting', 'Contacts & engagement', 'weekly', 'count', goal(30), { description: 'Weekly by default; adjust the cadence in Administration if needed.' }),
    timeToHireMetric(),
    metric('placement', 'recruiting', 'Placement after orientation', 'monthly', 'percent', goal(98), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Caregivers placed with a client', denominatorLabel: 'Caregivers completing orientation' }),
    metric('recognition', 'recruiting', 'Recognition participation', 'monthly', 'count', goal()),
    metric('awards', 'recruiting', 'National Caregiver Award nominations', 'monthly', 'count', goal(5), { rollup: 'year', description: 'Enter this month’s nominations. The dashboard totals the calendar year through the selected end date, against the annual goal of 5.' }),
    metric('hiring-events', 'recruiting', 'Hiring events', 'monthly', 'count', goal(1)),
    metric('retention-events', 'recruiting', 'Retention events', 'monthly', 'count', goal(), { rollup: 'quarter', description: 'Enter this month’s events. The dashboard totals the calendar quarter through the selected end date.' })
  ] };
}
export const entryKey = (roleId, cadence, start) => `${roleId}/${cadence}/${start}`;
export function numeric(metric, cell) {
  if (!cell) return null;
  if (metric.kind === 'sources') return cell.sources?.reduce((n, s) => n + s.count, 0) ?? null;
  if (metric.kind === 'ratio') return cell.denominator > 0 ? cell.numerator / cell.denominator * (metric.unit === 'percent' ? 100 : 1) : null;
  return typeof cell.value === 'number' ? cell.value : null;
}
export function resolvedGoal(m, entry) {
  const g = entry?.goals?.[m.id] ?? m.goal;
  if (g.dynamic) {
    const value = entry?.values?.[g.dynamic]?.value;
    if (g.dynamic === 'census') return { ...g, min: typeof value === 'number' ? value : null, max: typeof value === 'number' ? value : null };
    return { ...g, max: typeof value === 'number' ? Math.max(0, value - g.offset) : null };
  }
  return g;
}
export function status(value, g) {
  if (value == null) return 'missing';
  if (g.min == null && g.max == null) return 'tracking';
  if (g.min != null && value < g.min) return 'behind';
  if (g.max != null && (g.strict ? value >= g.max : value > g.max)) return 'behind';
  return 'on-track';
}
export function format(value, unit = 'count') {
  if (value == null || !Number.isFinite(value)) return '—';
  const n = new Intl.NumberFormat('en-US', { maximumFractionDigits: unit === 'count' ? 0 : unit === 'hours' ? 2 : 1 }).format(value);
  return n + (unit === 'percent' ? '%' : '');
}
export function goalLabel(g, unit = 'count') {
  if (g.dynamic === 'census') return g.min == null ? 'Equal active client census' : `Equal ${format(g.min)} clients`;
  if (g.dynamic) return `Billable − ${g.offset}h`;
  if (g.stretch != null) return `${format(g.min, unit)}–${format(g.stretch, unit)}`;
  if (g.min != null && g.max != null) return `${format(g.min, unit)}–${format(g.max, unit)}`;
  if (g.min != null) return `≥ ${format(g.min, unit)}`;
  if (g.max != null) return `${g.strict ? '<' : '≤'} ${format(g.max, unit)}`;
  return 'No goal set';
}
export function summary(m, entries, range) {
  let effective = { ...range };
  if (m.rollup === 'year') effective.start = range.end.slice(0, 4) + '-01-01';
  if (m.rollup === 'quarter') effective.start = presetRange('quarter', range.end).start;
  const expected = periods(m.cadence, effective);
  const points = expected.map(start => {
    const entry = entries[entryKey(m.roleId, m.cadence, start)];
    return { start, end: periodEnd(start, m.cadence), value: numeric(m, entry?.values?.[m.id]), goal: resolvedGoal(m, entry), cell: entry?.values?.[m.id] };
  });
  const valid = points.filter(p => p.value != null);
  let value = null;
  if (valid.length) {
    if (m.kind === 'ratio') {
      const numerator = valid.reduce((n, p) => n + p.cell.numerator, 0), denominator = valid.reduce((n, p) => n + p.cell.denominator, 0);
      value = denominator ? numerator / denominator * (m.unit === 'percent' ? 100 : 1) : null;
    } else value = m.aggregation === 'latest' ? valid.at(-1).value : m.aggregation === 'average' ? valid.reduce((n, p) => n + p.value, 0) / valid.length : valid.reduce((n, p) => n + p.value, 0);
  }
  const sumGoal = m.aggregation === 'sum' && !m.rollup;
  const lastGoal = valid.at(-1)?.goal ?? m.goal;
  let g = { ...lastGoal };
  if (sumGoal && valid.length) {
    for (const bound of ['min', 'max']) g[bound] = valid.every(p => p.goal[bound] != null) ? valid.reduce((n, p) => n + p.goal[bound], 0) : null;
    delete g.dynamic;
  }
  const variableGoals = valid.some(p => p.goal.min !== lastGoal.min || p.goal.max !== lastGoal.max || p.goal.strict !== lastGoal.strict);
  const resultStatus = variableGoals && !sumGoal && !m.rollup && m.aggregation !== 'latest' ? 'tracking' : status(value, g);
  const reported = points.filter(p => p.cell && (p.value != null || (m.kind === 'ratio' && p.cell.numerator === 0 && p.cell.denominator === 0))).length;
  const weeklyAverage = m.cadence === 'weekly' && valid.length ? valid.reduce((n, p) => n + p.value, 0) / valid.length : null;
  return { value, goal: g, state: resultStatus, points, reported, expected: expected.length, effective, variableGoals, weeklyAverage, averageWeeks: m.cadence === 'weekly' ? valid.length : 0 };
}
export function validCalendarDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date(value).getTime()) && iso(date(value)) === value;
}
export function retentionMilestone(hired, id) {
  if (id === 'retention-365') {
    const year = Number(hired.slice(0, 4)) + 1, month = hired.slice(5, 7);
    // A February 29 hire reaches a calendar-year anniversary on February 28.
    return `${year}-${month}-${hired.slice(5) === '02-29' ? '28' : hired.slice(8)}`;
  }
  return addDays(hired, Number(id.slice('retention-'.length)));
}
export function calculateMonthlyRetention(caregivers, month) {
  const start = month.length === 7 ? month + '-01' : month;
  if (!validCalendarDate(start) || monthStart(start) !== start) throw Error('Invalid retention reporting month.');
  const end = monthEnd(start), rows = [], seen = new Map();
  const issues = { missingHireDates: 0, invalidHireDates: 0, invalidTerminationDates: 0, terminatedWithoutDate: 0, duplicateRows: 0 };
  for (const c of caregivers) {
    const identity = String(c.id ?? '');
    if (!identity) throw Error('Caregiver records need an ID to prevent duplicate counts.');
    const signature = JSON.stringify([c.hireDate ?? null, c.terminationDate ?? null, String(c.status?.label ?? '').trim().toLowerCase()]);
    if (seen.has(identity)) {
      if (seen.get(identity) !== signature) throw Error('Conflicting employment dates for the same caregiver. Review rehire records.');
      issues.duplicateRows++; continue;
    }
    seen.set(identity, signature);
    if (!c.hireDate) { issues.missingHireDates++; continue; }
    if (!validCalendarDate(c.hireDate)) { issues.invalidHireDates++; continue; }
    let unresolved = false;
    if (c.terminationDate && (!validCalendarDate(c.terminationDate) || c.terminationDate < c.hireDate)) { issues.invalidTerminationDates++; unresolved = true; }
    if (!c.terminationDate && String(c.status?.label ?? '').trim().toLowerCase() === 'terminated') { issues.terminatedWithoutDate++; unresolved = true; }
    rows.push({ hired: c.hireDate, terminated: c.terminationDate || null, unresolved });
  }
  const metrics = {};
  for (const id of RETENTION_IDS) {
    let numerator = 0, denominator = 0, unresolved = 0;
    for (const row of rows) {
      if (id === 'monthly-retention') {
        if (row.hired >= start) continue; // Exclude every hire in the reporting month.
        if (row.unresolved) { unresolved++; continue; }
        if (row.terminated && row.terminated < start) continue;
        denominator++;
        if (!row.terminated || row.terminated > end) numerator++;
      } else {
        const milestone = retentionMilestone(row.hired, id);
        if (milestone < start || milestone > end) continue;
        denominator++;
        if (row.unresolved) { unresolved++; continue; }
        if (!row.terminated || row.terminated > milestone) numerator++;
      }
    }
    const blocked = unresolved > 0 || issues.missingHireDates + issues.invalidHireDates > 0;
    metrics[id] = { numerator, denominator, rate: !blocked && denominator ? numerator / denominator * 100 : null, blocked, unresolved };
  }
  return { month: start.slice(0, 7), method: 'formal-termination-v1', metrics, issues, caregiverCount: seen.size };
}
export function retentionPrefill(current, touched, calculated) {
  if (!calculated || calculated.blocked || touched || current.numerator !== '' || current.denominator !== '') return null;
  return { numerator: calculated.numerator, denominator: calculated.denominator };
}
export function calculateWeeklyTerminations(caregivers, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start Sunday.');
  const end = periodEnd(start, 'weekly'), seen = new Map();
  const issues = { invalidTerminationDates: 0, terminatedWithoutDate: 0, missingIds: 0, conflictingRecords: 0, duplicateRows: 0 };
  let value = 0;
  for (const caregiver of caregivers) {
    const id = String(caregiver.id ?? '').trim();
    if (!id) { issues.missingIds++; continue; }
    const raw = caregiver.terminationDate, blank = raw == null || typeof raw === 'string' && !raw.trim();
    const terminated = String(caregiver.status?.label ?? '').trim().toLowerCase() === 'terminated';
    const signature = JSON.stringify([blank ? null : raw, blank && terminated]);
    if (seen.has(id)) { issues.duplicateRows++; if (seen.get(id) !== signature) issues.conflictingRecords++; continue; }
    seen.set(id, signature);
    if (blank) { if (terminated) issues.terminatedWithoutDate++; continue; }
    if (!validCalendarDate(raw)) { issues.invalidTerminationDates++; continue; }
    if (raw >= start && raw <= end) value++;
  }
  const reasons = [];
  if (issues.missingIds) reasons.push('Some caregiver records have no usable ID, so unique termination counts cannot be verified.');
  if (issues.conflictingRecords) reasons.push('Duplicate caregiver records have conflicting termination dates. Refresh and review the source records.');
  if (issues.invalidTerminationDates) reasons.push('Some formal termination dates are invalid, so their reporting week cannot be verified.');
  if (issues.terminatedWithoutDate) reasons.push('Some caregivers marked Terminated have no formal termination date. Correct the dates or enter a verified weekly count manually.');
  return { payloadVersion: 1, cadence: 'weekly', start, end, method: TERMINATION_METHOD, issues, metrics: { terminations: { value, blocked: reasons.length > 0, reasons, method: TERMINATION_METHOD } } };
}
export function terminationSources(values, defaults) {
  if (!defaults?.configured || !values.terminations || !defaults.metrics?.terminations) return {};
  const metric = defaults.metrics.terminations;
  return { terminations: { source: !metric.blocked && values.terminations.value === metric.value ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: metric.method } };
}
export function calculateUnbillableOvertime(payrollHours, billableHours) {
  if ([payrollHours, billableHours].some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10000000)) throw Error('Overtime totals must be nonnegative hours within the allowed range.');
  return Math.max(0, Math.round((payrollHours - billableHours) * 100) / 100);
}
export function overtimeSources(values, inputs, calculatedAt = new Date().toISOString(), defaults, basis = 'entered-report-totals') {
  if (!values.overtime) return {};
  const matches = inputs && values.overtime.value === calculateUnbillableOvertime(inputs.payrollHours, inputs.billableHours);
  const estimate = defaults?.overtimeEstimate;
  if (matches && basis === 'scheduled-estimate' && defaults?.configured && estimate?.method === OVERTIME_METHOD && !estimate.blocked && inputs.payrollHours === estimate.payroll?.value && inputs.billableHours === estimate.billable?.value && values.overtime.value === estimate.value) return { overtime: { source: defaults.source === 'AxisCare' ? 'AxisCare schedule estimate' : 'Sample schedule estimate', calculatedAt: defaults.calculatedAt, method: OVERTIME_METHOD } };
  if (basis === 'scheduled-estimate') return { overtime: { source: 'Manual entry', calculatedAt, method: 'manual-overtime-v1' } };
  return { overtime: { source: matches ? 'Entered overtime report totals' : 'Manual entry', calculatedAt, method: matches ? 'payroll-minus-billable-overtime-v1' : 'manual-overtime-v1' } };
}
export function normalizeSourceName(name) { return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''; }
export function referralSourceLabel(referral) {
  return normalizeSourceName(referral?.name) || normalizeSourceName(referral?.type) || 'Not recorded';
}
export function calculateHiring(caregivers, { start, end }) {
  if (!validCalendarDate(start) || !validCalendarDate(end) || start > end) throw Error('Invalid hiring date range.');
  const seen = new Map(), channels = new Map();
  const issues = { missingHireDates: 0, invalidHireDates: 0, conflictingRecords: 0, duplicateRows: 0, missingReferralSources: 0, typeOnlySources: 0, overlongSourceNames: 0 };
  let totalHired = 0;
  for (const c of caregivers) {
    const id = String(c.id ?? '');
    if (!id) throw Error('Caregiver records need an ID to prevent duplicate hire counts.');
    const label = referralSourceLabel(c.referredBy), signature = JSON.stringify([c.hireDate ?? null, label.toLocaleLowerCase('en-US')]);
    if (seen.has(id)) { issues.duplicateRows++; if (seen.get(id) !== signature) issues.conflictingRecords++; continue; }
    seen.set(id, signature);
    if (!c.hireDate) { issues.missingHireDates++; continue; }
    if (!validCalendarDate(c.hireDate)) { issues.invalidHireDates++; continue; }
    if (c.hireDate < start || c.hireDate > end) continue;
    totalHired++;
    if (!normalizeSourceName(c.referredBy?.name)) {
      if (normalizeSourceName(c.referredBy?.type)) issues.typeOnlySources++;
      else issues.missingReferralSources++;
    }
    if (label.length > MAX_SOURCE_NAME_LENGTH) issues.overlongSourceNames++;
    const key = label.toLocaleLowerCase('en-US');
    if (!channels.has(key)) channels.set(key, { name: label, count: 0 });
    channels.get(key).count++;
  }
  const reasons = [];
  if (issues.missingHireDates || issues.invalidHireDates) reasons.push('Some caregiver records need valid hire dates before all hires in this period can be identified.');
  if (issues.conflictingRecords) reasons.push('Duplicate caregiver records have conflicting hire dates or referral sources.');
  if (issues.overlongSourceNames) reasons.push(`Some referral source labels exceed ${MAX_SOURCE_NAME_LENGTH} characters and need review.`);
  if (channels.size > MAX_SOURCE_CHANNELS) reasons.push(`More than ${MAX_SOURCE_CHANNELS} referral source labels need consolidation before applying defaults.`);
  const sources = issues.overlongSourceNames || channels.size > MAX_SOURCE_CHANNELS ? [] : [...channels.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en-US'));
  return { totalHired, sources, sourceCount: channels.size, blocked: reasons.length > 0, reasons, issues };
}
export function calculateMonthlyHiring(caregivers, month) {
  const start = month.length === 7 ? month + '-01' : month;
  if (!validCalendarDate(start) || monthStart(start) !== start) throw Error('Invalid hiring reporting month.');
  return calculateHiring(caregivers, { start, end: monthEnd(start) });
}
export function calculateWeeklyHiringDefaults(caregivers, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const end = periodEnd(start, 'weekly');
  return { payloadVersion: 2, cadence: 'weekly', start, end, method: 'hire-date-referrals-v1', metrics: {}, hiring: calculateHiring(caregivers, { start, end }), timeToHire: calculateTimeToHire(caregivers, { start, end }) };
}
export function calculateRecruitingDefaults(caregivers, month) {
  const start = month.length === 7 ? month + '-01' : month;
  return { ...calculateMonthlyRetention(caregivers, month), payloadVersion: 3, hiring: calculateMonthlyHiring(caregivers, month), timeToHire: calculateTimeToHire(caregivers, { start, end: monthEnd(start) }) };
}
export function calculateTimeToHire(caregivers, range, asOf = today()) {
  if (!validCalendarDate(range.start) || !validCalendarDate(range.end) || range.start > range.end) throw Error('Invalid time-to-hire range.');
  const seen = new Map(), issues = { missingHireDates: 0, invalidHireDates: 0, conflictingRecords: 0, missingInterviewDates: 0, invalidInterviewDates: 0, invalidStartDates: 0, reversedDates: 0, futureStarts: 0, unverifiedClasses: 0 };
  let numerator = 0, denominator = 0, eligible = 0, excludedWithoutStartDate = 0, excludedDnr = 0;
  for (const c of caregivers) {
    const id = String(c.id ?? '');
    if (!id) throw Error('Caregiver records need an ID.');
    const codes = Array.isArray(c.classCodes) ? [...new Set(c.classCodes.map(code => typeof code === 'string' ? code.trim().toUpperCase() : null))].sort() : null;
    const noStartDate = c.startDate == null || typeof c.startDate === 'string' && c.startDate.trim() === '';
    const signature = noStartDate || codes?.includes('DNR') ? 'excluded' : JSON.stringify([c.hireDate ?? null, c.interviewDate ?? null, c.startDate, codes]);
    if (seen.has(id)) { if (seen.get(id) !== signature) issues.conflictingRecords++; continue; }
    seen.set(id, signature);
    const inRange = validCalendarDate(c.hireDate) && c.hireDate >= range.start && c.hireDate <= range.end;
    if (codes?.includes('DNR')) { if (inRange) excludedDnr++; continue; }
    if (noStartDate) { if (inRange) excludedWithoutStartDate++; continue; }
    if (!c.hireDate) { issues.missingHireDates++; continue; }
    if (!validCalendarDate(c.hireDate)) { issues.invalidHireDates++; continue; }
    if (c.hireDate < range.start || c.hireDate > range.end) continue;
    if (!codes || codes.some(code => !code)) { issues.unverifiedClasses++; continue; }
    eligible++;
    const before = Object.values(issues).reduce((n, value) => n + value, 0);
    if (!c.interviewDate) issues.missingInterviewDates++; else if (!validCalendarDate(c.interviewDate)) issues.invalidInterviewDates++;
    if (!validCalendarDate(c.startDate)) issues.invalidStartDates++;
    if (Object.values(issues).reduce((n, value) => n + value, 0) !== before) continue;
    if (c.startDate < c.interviewDate) { issues.reversedDates++; continue; }
    if (c.startDate > asOf) { issues.futureStarts++; continue; }
    numerator += Math.round((date(c.startDate) - date(c.interviewDate)) / 86400000);
    denominator++;
  }
  const reasons = [];
  if (issues.missingHireDates || issues.invalidHireDates) reasons.push('Valid hire dates are needed to identify the complete reporting cohort.');
  if (issues.conflictingRecords) reasons.push('Duplicate caregiver records have conflicting hiring dates.');
  if (issues.missingInterviewDates || issues.invalidInterviewDates || issues.invalidStartDates) reasons.push('Some included caregivers need valid interview and start dates.');
  if (issues.unverifiedClasses) reasons.push('Caregiver class codes could not be verified for every included hire. The DNR exclusion needs review.');
  if (issues.reversedDates) reasons.push('Some start dates precede the interview date.');
  if (issues.futureStarts) reasons.push('Some caregivers in this hiring cohort have not reached their start date yet.');
  return { numerator, denominator, average: denominator ? numerator / denominator : null, eligible, excludedWithoutStartDate, excludedDnr, blocked: reasons.length > 0, reasons, issues, method: TIME_TO_HIRE_METHOD };
}

// Resolve Eastern calendar boundaries without assuming a fixed UTC offset.
const boundaryFormatters = new Map();
export function zonedMidnight(day, timeZone = TZ) {
  if (!validCalendarDate(day)) throw Error('Invalid calendar boundary.');
  const parts = day.split('-').map(Number), target = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  if (!boundaryFormatters.has(timeZone)) boundaryFormatters.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const formatter = boundaryFormatters.get(timeZone);
  let instant = target;
  for (let n = 0; n < 4; n++) {
    const p = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
    const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    if (wall === target) return instant;
    instant += target - wall;
  }
  throw Error('Calendar boundary could not be resolved.');
}
export function visitScheduleId(id) { return String(id).match(/(?:^|:)s=(\d+)(?=:|$)/)?.[1]?.replace(/^0+(?=\d)/, '') ?? null; }
export function scheduledInstant(value) {
  if (typeof value !== 'string' || !validCalendarDate(value.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  return Date.parse(value);
}
export function requiredScheduleIds(visits, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const from = zonedMidnight(start), until = zonedMidnight(addDays(start, 7)), ids = new Set();
  for (const visit of visits) {
    if (visit.removed === true) continue;
    const a = scheduledInstant(visit.scheduledStartDate), b = scheduledInstant(visit.scheduledEndDate), id = visitScheduleId(visit.id);
    const needsFlags = typeof visit.doNotBill !== 'boolean' || visit.caregiverId != null && typeof visit.doNotPay !== 'boolean';
    if (needsFlags && id != null && id !== '0' && Number.isFinite(a) && Number.isFinite(b) && b > a && a >= from && a < until) ids.add(id);
  }
  return [...ids].sort();
}
export function requiredStandaloneVisits(visits, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const from = zonedMidnight(start), until = zonedMidnight(addDays(start, 7)), rows = new Map();
  for (const visit of visits) {
    if (visit.removed === true || visitScheduleId(visit.id) !== '0') continue;
    const match = String(visit.id).match(/^v=(\d+):s=0+:d=(\d{4}-\d{2}-\d{2})$/);
    if (!match || !/[1-9]/.test(match[1]) || !validCalendarDate(match[2])) continue;
    const a = scheduledInstant(visit.scheduledStartDate), b = scheduledInstant(visit.scheduledEndDate);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || a < from || a >= until) continue;
    if (typeof visit.doNotBill === 'boolean' && (visit.caregiverId == null || typeof visit.doNotPay === 'boolean')) continue;
    if (!rows.has(visit.id)) rows.set(visit.id, visit);
  }
  return [...rows.values()];
}
export function requiredCaregiverIds(visits, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const from = zonedMidnight(start), until = zonedMidnight(addDays(start, 7)), ids = new Set();
  for (const visit of visits) {
    if (visit.removed === true || visit.caregiverId == null) continue;
    const a = scheduledInstant(visit.scheduledStartDate), b = scheduledInstant(visit.scheduledEndDate);
    if (Number.isFinite(a) && Number.isFinite(b) && b > a && Math.min(b, until) > Math.max(a, from)) ids.add(String(visit.caregiverId));
  }
  return [...ids].sort();
}
export function scheduleComparison(visits, start) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const from = zonedMidnight(start), until = zonedMidnight(addDays(start, 7)), seen = new Map();
  let overlapping = 0, starting = 0, carryIn = 0, carryOut = 0, clippedHours = 0, startingHours = 0, roundedHours = 0, missingRounded = 0, invalid = 0;
  for (const visit of visits) {
    if (visit.removed === true) continue;
    const id = String(visit.id ?? ''), signature = JSON.stringify(visit);
    if (!id) { invalid++; continue; }
    if (seen.has(id)) { if (seen.get(id) !== signature) invalid++; continue; }
    seen.set(id, signature);
    const a = scheduledInstant(visit.scheduledStartDate), b = scheduledInstant(visit.scheduledEndDate);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) { invalid++; continue; }
    const overlap = Math.min(b, until) - Math.max(a, from);
    if (overlap > 0) { overlapping++; clippedHours += overlap / 3600000; if (a < from) carryIn++; }
    if (a < from || a >= until) continue;
    starting++; startingHours += (b - a) / 3600000;
    if (b > until) carryOut++;
    const r1 = scheduledInstant(visit.roundedStartDate), r2 = scheduledInstant(visit.roundedEndDate);
    if (!Number.isFinite(r1) || !Number.isFinite(r2) || r2 <= r1) missingRounded++;
    else roundedHours += (r2 - r1) / 3600000;
  }
  const round = value => Math.round(value * 100) / 100;
  return { available: invalid === 0, invalidRecords: invalid, overlappingVisits: overlapping, startingVisits: starting, carryInVisits: carryIn, carryOutVisits: carryOut, clippedScheduledHours: invalid ? null : round(clippedHours), startingScheduledHours: invalid ? null : round(startingHours), startingRoundedHours: invalid || missingRounded ? null : round(roundedHours), missingRoundedRecords: missingRounded };
}
export function calculateSchedulingDefaults(visits, schedules, start, { scheduleError = '', excludedCaregiverIds = [], caregiverClassError = '', visitSettings = [], visitSettingsErrors = {} } = {}) {
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start on Sunday.');
  const end = periodEnd(start, 'weekly'), from = zonedMidnight(start), until = zonedMidnight(addDays(end, 1));
  const scheduleMap = new Map(), conflictingSchedules = new Set(), seen = new Map(), clients = new Set(), caregivers = new Set(), excluded = new Set(excludedCaregiverIds.map(String)), excludedCaregivers = new Set();
  const detailMap = new Map(), conflictingDetails = new Set();
  const standaloneEligibility = { visits: 0, billingFlagsAvailable: 0, assignedVisits: 0, payrollFlagsAvailable: 0 };
  for (const row of visitSettings) {
    if (detailMap.has(row.id) && JSON.stringify(detailMap.get(row.id)) !== JSON.stringify(row)) conflictingDetails.add(row.id);
    detailMap.set(row.id, row);
  }
  const payrollByCaregiver = new Map(), billableByPair = new Map();
  const overtimeReasons = { payroll: new Set(), billable: new Set() };
  const overtimeIssue = (fields, message) => fields.forEach(field => overtimeReasons[field].add(message));
  const reasons = Object.fromEntries(SCHEDULING_IDS.map(id => [id, new Set()]));
  const reviewRecords = Object.fromEntries(SCHEDULING_IDS.map(id => [id, new Map()]));
  const issue = (ids, message, recordId) => ids.forEach(id => {
    reasons[id].add(message);
    if (!reviewRecords[id].has(message)) reviewRecords[id].set(message, new Set());
    reviewRecords[id].get(message).add(recordId);
  });
  let billable = 0, payroll = 0, includedVisits = 0, hourVisits = 0;
  for (const s of schedules) {
    const id = String(s.scheduleId);
    if (scheduleMap.has(id) && JSON.stringify(scheduleMap.get(id)) !== JSON.stringify(s)) conflictingSchedules.add(id);
    scheduleMap.set(id, s);
  }
  for (const [index, v] of visits.entries()) {
    const id = String(v.id ?? ''), signature = JSON.stringify(v);
    if (!id) { issue(SCHEDULING_IDS, 'A visit is missing its identifier.', 'missing-' + index); overtimeIssue(['payroll', 'billable'], 'A visit is missing its identifier; unique scheduled overtime cannot be verified.'); continue; }
    if (seen.has(id)) { if (seen.get(id) !== signature) { issue(SCHEDULING_IDS, 'Duplicate visits have conflicting schedule data.', id); overtimeIssue(['payroll', 'billable'], 'Duplicate visits have conflicting schedule data.'); } continue; }
    seen.set(id, signature);
    if (v.removed === true) continue;
    const a = scheduledInstant(v.scheduledStartDate), b = scheduledInstant(v.scheduledEndDate);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) { issue(SCHEDULING_IDS, 'Some visits need valid scheduled start and end times.', id); overtimeIssue(['payroll', 'billable'], 'Some visits need valid scheduled start and end times.'); continue; }
    const overlap = Math.min(b, until) - Math.max(a, from);
    if (overlap <= 0) continue;
    includedVisits++;
    if (v.clientId != null) clients.add(String(v.clientId)); else issue(['census'], 'Some scheduled visits are missing a client identifier.', id);
    if (v.caregiverId != null) {
      const caregiver = String(v.caregiverId);
      if (excluded.has(caregiver)) excludedCaregivers.add(caregiver); else caregivers.add(caregiver);
      if (caregiverClassError) issue(['active-caregivers'], caregiverClassError, id);
    }
    else if (v.caregiverId === undefined) issue(['active-caregivers'], 'Some visits have unknown caregiver assignments.', id);
    // Attribute the entire shift to its scheduled start week. A carry-in visit
    // still establishes participation above, but never adds this week's hours
    // or requires billing/payroll metadata for this week's hour totals.
    if (a < from || a >= until) continue;
    hourVisits++;
    if (v.caregiverId === undefined) { issue(['payroll'], 'Some visits have unknown caregiver assignments.', id); overtimeIssue(['payroll', 'billable'], 'Some starting visits have unknown caregiver assignments.'); }
    if (v.caregiverId != null && v.clientId == null) overtimeIssue(['billable'], 'Some assigned starting visits have no client identifier; caregiver–client overtime cannot be verified.');
    const hourIssue = (field, message) => { issue([field], message, id); if (v.caregiverId !== null) overtimeIssue([field], message); };
    const scheduleId = visitScheduleId(id), standalone = scheduleId === '0';
    const parent = scheduleId != null && !standalone ? scheduleMap.get(scheduleId) : null;
    const detail = detailMap.get(id);
    if (standalone) { standaloneEligibility.visits++; if (v.caregiverId != null) standaloneEligibility.assignedVisits++; }
    for (const [field, flag] of [['billable', 'doNotBill'], ['payroll', 'doNotPay']]) {
      if (field === 'payroll' && v.caregiverId == null) continue;
      const fromList = typeof v[flag] === 'boolean', fromDetail = typeof detail?.[flag] === 'boolean';
      if (conflictingDetails.has(id) || fromList && fromDetail && v[flag] !== detail[flag]) {
        hourIssue(field, 'Visit-level billing/payroll settings changed or conflict. Refresh and review the affected hours.'); continue;
      }
      // Explicit visit flags override parent settings. A reference of zero has
      // no usable parent: only an actual boolean on this visit is sufficient.
      const direct = fromList || fromDetail;
      const setting = fromList ? v[flag] : fromDetail ? detail[flag] : !conflictingSchedules.has(scheduleId) ? parent?.[flag] : undefined;
      if (typeof setting !== 'boolean') {
        let message;
        if (standalone) message = 'Standalone visits (zero schedule reference) do not expose an explicit ' + (field === 'billable' ? 'do-not-bill' : 'do-not-pay') + ' flag in the AxisCare read response. Their ' + (field === 'billable' ? 'billable' : 'payroll') + ' hours require verified manual totals or additional data from AxisCare.' + (visitSettingsErrors[id] ? ' ' + visitSettingsErrors[id] : '');
        else if (scheduleId == null) message = 'Some starting visits do not have a readable schedule reference, so their billing/payroll settings cannot be matched.';
        else message = scheduleError || (conflictingSchedules.has(scheduleId) ? 'A referenced schedule has conflicting ' + (field === 'billable' ? 'billing' : 'payroll') + ' settings.' : parent ? 'Some schedules do not expose a ' + (field === 'billable' ? 'do-not-bill' : 'do-not-pay') + ' setting.' : (field === 'billable' ? 'Billing' : 'Payroll') + ' settings could not be retrieved for every referenced schedule. Some historical or inactive-client schedules may be unavailable.');
        hourIssue(field, message); continue;
      }
      if (standalone) standaloneEligibility[field === 'billable' ? 'billingFlagsAvailable' : 'payrollFlagsAvailable']++;
      if (setting) continue;
      const hourly = v.type === 'Hourly' && (direct || !parent?.type || parent.type === 'Hourly');
      if (!hourly) { hourIssue(field, 'Non-hourly or unrecognized visit types need manual review before they can be expressed as ' + (field === 'billable' ? 'billable' : 'payroll') + ' hours.'); continue; }
      const hours = (b - a) / 3600000;
      if (field === 'billable') {
        billable += hours;
        if (v.caregiverId != null && v.clientId != null) { const pair = JSON.stringify([String(v.caregiverId), String(v.clientId)]); billableByPair.set(pair, (billableByPair.get(pair) || 0) + hours); }
      } else { payroll += hours; const caregiver = String(v.caregiverId); payrollByCaregiver.set(caregiver, (payrollByCaregiver.get(caregiver) || 0) + hours); }
    }
  }
  const overtimeTotal = groups => Math.round([...groups.values()].reduce((sum, hours) => sum + Math.max(0, hours - 40), 0) * 100) / 100;
  const component = field => ({ value: overtimeTotal(field === 'payroll' ? payrollByCaregiver : billableByPair), blocked: overtimeReasons[field].size > 0, reasons: [...overtimeReasons[field]] });
  const overtimeEstimate = { method: OVERTIME_METHOD, basis: 'scheduled-shift-start-week', thresholdHours: 40, payroll: component('payroll'), billable: component('billable') };
  overtimeEstimate.blocked = overtimeEstimate.payroll.blocked || overtimeEstimate.billable.blocked;
  overtimeEstimate.value = overtimeEstimate.blocked ? null : calculateUnbillableOvertime(overtimeEstimate.payroll.value, overtimeEstimate.billable.value);
  const values = { billable: Math.round(billable * 100) / 100, payroll: Math.round(payroll * 100) / 100, census: clients.size, 'active-caregivers': caregivers.size };
  return { payloadVersion: 6, overtimeEstimate, cadence: 'weekly', start, end, method: SCHEDULING_METHOD, includedVisits, hourVisits, standaloneEligibility, excludedCaregiverCount: excludedCaregivers.size, metrics: Object.fromEntries(SCHEDULING_IDS.map(id => [id, { value: values[id], blocked: reasons[id].size > 0, reasons: [...reasons[id]], reviewVisitCount: new Set([...reviewRecords[id].values()].flatMap(records => [...records])).size, reviewReasons: [...reviewRecords[id]].map(([message, records]) => ({ message, visits: records.size })), method: ['billable', 'payroll'].includes(id) ? SCHEDULING_METHOD : id === 'active-caregivers' ? 'scheduled-caregivers-exclude-dnr-v1' : 'scheduled-visits-v1' }])) };
}
export function sourceOfHirePrefill(rows, touched, calculated, saved = false) {
  if (!calculated || calculated.blocked || touched || saved || rows.some(r => normalizeSourceName(r.name) !== '' || String(r.count ?? '') !== '')) return null;
  return { sources: calculated.sources.map(row => ({ ...row })) };
}
export function sourceListsMatch(a, b) {
  const normalized = list => list.map(row => [normalizeSourceName(row.name).toLocaleLowerCase('en-US'), row.count]).sort((x, y) => x[0].localeCompare(y[0]));
  return JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
}
export function retentionSources(values, defaults) {
  if (!defaults?.configured) return {};
  const result = {};
  for (const id of RETENTION_IDS) if (values[id]) {
    const c = defaults.metrics?.[id], cell = values[id];
    const matches = c && !c.blocked && c.numerator === cell.numerator && c.denominator === cell.denominator;
    result[id] = { source: matches ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: defaults.method };
  }
  const fields = hiringFieldIds(defaults.cadence);
  for (const id of [fields.hired, fields.sources]) if (values[id] && defaults.hiring) {
    const hiring = defaults.hiring;
    const matches = !hiring.blocked && (id === fields.hired ? values[id].value === hiring.totalHired : sourceListsMatch(values[id].sources, hiring.sources));
    result[id] = { source: matches ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: 'hire-date-referrals-v1' };
  }
  const timeId = timeToHireId(defaults.cadence), time = defaults.timeToHire, cell = values[timeId];
  if (cell && time) result[timeId] = { source: !time.blocked && cell.numerator === time.numerator && cell.denominator === time.denominator ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: time.method };
  return result;
}
export function schedulingSources(values, defaults) {
  if (!defaults?.configured) return {};
  return Object.fromEntries(SCHEDULING_IDS.filter(id => values[id] && defaults.metrics?.[id]).map(id => [id, { source: !defaults.metrics[id].blocked && values[id].value === defaults.metrics[id].value ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: defaults.metrics[id].method || defaults.method }]));
}
export function welcomeHomeTimestamp(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return NaN;
  let value = raw.trim();
  value = value.replace(/(\.\d{3})\d+/, '$1').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2');
  // WelcomeHome documents UTC timestamps in exports. Explicit offsets remain
  // authoritative; date-only values are handled separately for Sale dates.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?: UTC)?$/.test(value)) value = value.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/ UTC$/, '') + 'Z';
  else value = value.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
  return scheduledInstant(value);
}
export function calculateMarketingDefaults({ activities = [], prospects = [], start, settings, assessmentTypeIds = settings?.assessmentTypeIds || [], failures = {} }) {
  validateWelcomeHomeSettings(settings);
  if (!validCalendarDate(start) || weekStart(start) !== start) throw Error('Weeks must start Sunday.');
  const end = periodEnd(start, 'weekly'), from = zonedMidnight(start), until = zonedMidnight(addDays(start, 7));
  const reasons = Object.fromEntries(MARKETING_IDS.map(id => [id, new Set()]));
  const values = Object.fromEntries(MARKETING_IDS.map(id => [id, 0]));
  const issue = (ids, message) => ids.forEach(id => reasons[id].add(message));
  const activityIds = MARKETING_IDS.filter((id, i) => i === 0 || i === 2), prospectIds = MARKETING_IDS.filter((id, i) => i === 1 || i === 3);
  if (!settings.communityIds.length) issue(MARKETING_IDS, 'Choose the WelcomeHome communities for this agency in Administration.');
  if (failures.activities) issue(activityIds, failures.activities);
  if (failures.prospects) issue(prospectIds, failures.prospects);
  if (failures.saleDate) issue([MARKETING_IDS[3]], failures.saleDate);
  if (failures.assessmentTypes) issue([MARKETING_IDS[2]], failures.assessmentTypes);
  if (!assessmentTypeIds.length) issue([MARKETING_IDS[2]], 'A unique Assessment activity type could not be identified. Select the correct type in Administration.');
  if (!settings.saleDateColumn) issue([MARKETING_IDS[3]], 'WelcomeHome exposes current stage but no documented Sale-entry date. Map a verified retained Sale-date export column in Administration, or enter the weekly total manually.');
  const scope = new Set(settings.communityIds), interactionTypes = new Set(settings.interactionTypeIds), assessmentTypes = new Set(assessmentTypeIds);
  function unique(rows, affected) {
    const seen = new Map(), result = [];
    for (const row of rows) {
      if (!scope.has(row.communityId)) continue;
      const id = String(row.id ?? ''), signature = JSON.stringify(row);
      if (!id) { issue(affected, 'WelcomeHome returned records without IDs; complete counts cannot be verified.'); continue; }
      if (seen.has(id)) { if (seen.get(id) !== signature) issue(affected, 'WelcomeHome returned conflicting copies of the same record. Refresh and review.'); continue; }
      seen.set(id, signature); result.push(row);
    }
    return result;
  }
  for (const row of unique(activities, activityIds)) {
    if (row.discarded || row.completedAt == null || String(row.completedAt).trim() === '') continue;
    const instant = welcomeHomeTimestamp(row.completedAt), interaction = !interactionTypes.size || interactionTypes.has(row.typeId), assessment = assessmentTypes.has(row.typeId);
    if (!Number.isFinite(instant)) { issue([...(interaction || !Number.isSafeInteger(row.typeId) ? [MARKETING_IDS[0]] : []), ...(assessment || !Number.isSafeInteger(row.typeId) ? [MARKETING_IDS[2]] : [])], 'Some completed activities have an invalid completion timestamp.'); continue; }
    if (instant < from || instant >= until) continue;
    if (!Number.isSafeInteger(row.typeId)) {
      if (interactionTypes.size) issue([MARKETING_IDS[0]], 'Some completed activities have no readable activity type.');
      issue([MARKETING_IDS[2]], 'Some completed activities have no readable activity type.');
    }
    if (interaction) values[MARKETING_IDS[0]]++;
    if (assessment) values[MARKETING_IDS[2]]++;
  }
  for (const row of unique(prospects, prospectIds)) {
    if (row.discarded || row.merged || row.status === 'draft') continue;
    if (!['open', 'closed', 'moved_in', 'marketing_qualified'].includes(row.status)) { issue(prospectIds, 'Some prospect records have an unrecognized status.'); continue; }
    const created = welcomeHomeTimestamp(row.createdAt);
    if (!Number.isFinite(created)) issue([MARKETING_IDS[1]], 'Some prospects have an invalid creation timestamp.');
    else if (created >= from && created < until) values[MARKETING_IDS[1]]++;
    if (!settings.saleDateColumn || row.saleDate == null || String(row.saleDate).trim() === '') continue;
    const sale = String(row.saleDate).trim();
    if (validCalendarDate(sale)) { if (sale >= start && sale <= end) values[MARKETING_IDS[3]]++; }
    else {
      const instant = welcomeHomeTimestamp(sale);
      if (!Number.isFinite(instant)) issue([MARKETING_IDS[3]], 'Some Sale milestone dates are invalid. Correct the verified date column or enter the weekly total manually.');
      else if (instant >= from && instant < until) values[MARKETING_IDS[3]]++;
    }
  }
  const methods = ['welcomehome-completed-activities-v1', 'welcomehome-prospects-created-v1', 'welcomehome-assessments-completed-v1', 'welcomehome-sale-milestone-v1'];
  return { payloadVersion: 1, method: 'welcomehome-weekly-v1', cadence: 'weekly', start, end, metrics: Object.fromEntries(MARKETING_IDS.map((id, index) => [id, { value: values[id], blocked: reasons[id].size > 0, reasons: [...reasons[id]], method: methods[index] }])) };
}
export function marketingSources(values, defaults) {
  if (!defaults?.configured) return {};
  return Object.fromEntries(MARKETING_IDS.filter(id => values[id] && defaults.metrics?.[id]).map(id => [id, { source: !defaults.metrics[id].blocked && values[id].value === defaults.metrics[id].value ? defaults.source : 'Manual entry', calculatedAt: defaults.calculatedAt, method: defaults.metrics[id].method }]));
}
export function demoMarketingDefaults(start, settings = { communityIds: [1], interactionTypeIds: [], assessmentTypeIds: [2], saleDateColumn: 'sale_entered_at' }) {
  const activities = Array.from({ length: 54 }, (_, n) => ({ id: n + 1, communityId: 1, typeId: n < 4 ? 2 : 1, completedAt: new Date(zonedMidnight(addDays(start, n % 7)) + 14 * 3600000).toISOString(), discarded: false }));
  const prospects = Array.from({ length: 6 }, (_, n) => ({ id: n + 1, communityId: 1, createdAt: new Date(zonedMidnight(addDays(start, n)) + 16 * 3600000).toISOString(), status: n === 5 ? 'closed' : 'open', saleDate: n < 2 ? addDays(start, n) : '', discarded: false, merged: false }));
  return calculateMarketingDefaults({ activities, prospects, start, settings, assessmentTypeIds: settings.assessmentTypeIds.length ? settings.assessmentTypeIds : [2] });
}
export function demoCaregivers() {
  const rows = [];
  for (let i = -25; i <= -1; i++) for (let n = 0; n < 16; n++) {
    const hired = addDays(shiftMonth(today(), i), 1 + n);
    const tenure = [null, 20, 45, 70, 110, 190, 390, null][n % 8];
    const term = tenure == null ? null : addDays(hired, tenure);
    rows.push({ id: `sample-${i}-${n}`, hireDate: hired, classCodes: n === 14 ? ['DNR'] : [], interviewDate: addDays(hired, -(4 + n % 10)), startDate: addDays(hired, 2), terminationDate: term && term <= today() ? term : null, status: { active: n % 3 !== 0, label: n % 3 === 0 ? 'Inactive' : 'Active' }, referredBy: n === 15 ? null : { type: 'Recruitment channel', name: ['Indeed', 'Employee referral', 'SC Works', 'Hiring event'][n % 4] } });
  }
  return rows;
}
export function demoSchedulingDefaults(start) {
  const visits = [], schedules = [], seed = Math.floor(date(start).getTime() / 604800000), clientCount = 28 + seed % 6, caregiverCount = 27 + seed % 7;
  for (let day = 0; day < 7; day++) {
    const base = zonedMidnight(addDays(start, day));
    for (let n = 0; n < 16; n++) {
      const scheduleId = n + 1, instant = base + (6 + n % 3) * 3600000;
      if (day === 0) schedules.push({ scheduleId, type: 'Hourly', doNotBill: n === 15, doNotPay: n === 14 });
      visits.push({ id: 's=' + scheduleId + ':d=' + addDays(start, day), clientId: 1 + (day * 16 + n) % clientCount, caregiverId: n === 0 ? null : 1 + (day * 16 + n) % caregiverCount, scheduledStartDate: new Date(instant).toISOString(), scheduledEndDate: new Date(instant + 8 * 3600000).toISOString(), type: 'Hourly', removed: false });
    }
  }
  const calculation = calculateSchedulingDefaults(visits, schedules, start, { excludedCaregiverIds: ['1'] });
  return { ...calculation, caregiverClassFilter: { code: 'DNR', label: 'Exclude from all shift recommendations', verified: true, excluded: calculation.excludedCaregiverCount } };
}
export function validateConfig(config, previous = null) {
  if (!config || !Array.isArray(config.roles) || !Array.isArray(config.metrics) || config.metrics.length > 100 || config.roles.length !== 4) throw Error('Invalid configuration. Keep the four roles and at most 100 KPIs.');
  if (config.welcomeHome != null) validateWelcomeHomeSettings(config.welcomeHome);
  const ids = new Set();
  for (const role of config.roles) if (!ROLES.some(r => r.id === role.id && r.color === role.color && r.icon === role.icon) || typeof role.name !== 'string' || role.name.length < 1 || role.name.length > 80 || typeof role.short !== 'string' || role.short.length > 40 || typeof role.description !== 'string' || role.description.length > 200) throw Error('Invalid role.');
  if (new Set(config.roles.map(r => r.id)).size !== 4) throw Error('Duplicate role.');
  for (const m of config.metrics) {
    if (!/^[a-z0-9-]{1,70}$/.test(m.id) || ids.has(m.id)) throw Error('KPI IDs must be unique.');
    ids.add(m.id);
    if (!config.roles.some(r => r.id === m.roleId) || typeof m.name !== 'string' || m.name.length < 1 || m.name.length > 100 || !['weekly', 'monthly'].includes(m.cadence)) throw Error('Invalid KPI name, role, or reporting cadence.');
    if (!['number', 'ratio', 'sources'].includes(m.kind) || !['sum', 'average', 'latest', 'rate'].includes(m.aggregation) || !['count', 'hours', 'days', 'percent', 'contacts/day'].includes(m.unit) || typeof m.active !== 'boolean') throw Error('Invalid KPI format.');
    if ((m.unit === 'percent') !== (m.kind === 'ratio' && m.aggregation === 'rate')) throw Error('Percentages must use a numerator / denominator rate.');
    if (m.kind === 'ratio' && !['rate', 'average'].includes(m.aggregation)) throw Error('Ratios require weighted averages.');
    if (m.kind === 'sources' && (m.aggregation !== 'sum' || m.unit !== 'count')) throw Error('Source-of-hire must count total hires.');
    if (m.rollup && (!['quarter', 'year'].includes(m.rollup) || m.cadence !== 'monthly' || m.aggregation !== 'sum')) throw Error('Quarterly and annual rollups need monthly totals.');
    const g = m.goal;
    if (!g || [g.min, g.max].some(v => v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0))) throw Error('Goal values must be nonnegative numbers or blank.');
    if (g.min != null && g.max != null && g.min > g.max) throw Error('Minimum goal cannot exceed the maximum.');
    if (g.stretch != null && (typeof g.stretch !== 'number' || !Number.isFinite(g.stretch) || g.min == null || g.stretch < g.min || g.max != null)) throw Error('A stretch goal must be at least the minimum, with no maximum limit.');
    if (m.unit === 'percent' && [g.min, g.max, g.stretch].some(v => v > 100)) throw Error('Percentage goals cannot exceed 100.');
    if (g.dynamic) {
      const payroll = g.dynamic === 'billable' && Number.isFinite(g.offset) && g.offset >= 0 && m.roleId === 'scheduling' && m.cadence === 'weekly';
      const censusMatch = g.dynamic === 'census' && g.comparison === 'equal' && m.id === 'active-caregivers' && m.roleId === 'scheduling' && m.cadence === 'weekly' && m.kind === 'number' && m.aggregation === 'latest';
      if (!payroll && !censusMatch) throw Error('Invalid dynamic KPI goal.');
    }
    if (typeof m.description !== 'string' || m.description.length > 600) throw Error('Description must be 600 characters or fewer.');
    const old = previous?.metrics.find(x => x.id === m.id);
    if (old && ['roleId', 'cadence', 'kind', 'aggregation', 'unit', 'rollup'].some(k => old[k] !== m[k])) throw Error('For a different calculation or cadence, archive this KPI and create a new one. This preserves its history.');
  }
  if (previous?.metrics.some(old => !ids.has(old.id))) throw Error('Archive KPIs instead of deleting their history.');
  return config;
}
export function validateEntry(entry, config, now = today()) {
  if (!entry || !config.roles.some(r => r.id === entry.roleId) || !['weekly', 'monthly'].includes(entry.cadence)) throw Error('Invalid reporting role or cadence.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.start) || !Number.isFinite(date(entry.start).getTime()) || iso(date(entry.start)) !== entry.start || entry.start < '2020-01-01') throw Error('Invalid reporting date.');
  if (entry.start !== (entry.cadence === 'weekly' ? weekStart(entry.start) : monthStart(entry.start))) throw Error('Weeks must start Sunday; months must start on day 1.');
  if (periodEnd(entry.start, entry.cadence) >= now) throw Error('Enter completed reporting periods only.');
  if (typeof entry.notes !== 'string' || entry.notes.length > 2000 || !entry.values || typeof entry.values !== 'object' || Array.isArray(entry.values)) throw Error('Invalid values or notes.');
  if (entry.overtimeInputs != null) {
    const inputs = entry.overtimeInputs;
    if (entry.roleId !== 'scheduling' || entry.cadence !== 'weekly' || typeof inputs !== 'object' || Array.isArray(inputs) || Object.keys(inputs).length !== 2 || !('payrollHours' in inputs) || !('billableHours' in inputs)) throw Error('Invalid overtime inputs. Use payroll and billable overtime hours on a weekly Scheduler report.');
    calculateUnbillableOvertime(inputs.payrollHours, inputs.billableHours);
  }
  if (entry.overtimeBasis != null && (!entry.overtimeInputs || !['entered-report-totals', 'scheduled-estimate'].includes(entry.overtimeBasis))) throw Error('Invalid overtime basis. Use report totals or a scheduled estimate with both overtime inputs.');
  const metrics = config.metrics.filter(m => m.roleId === entry.roleId && m.cadence === entry.cadence);
  for (const [id, cell] of Object.entries(entry.values)) {
    const m = metrics.find(m => m.id === id);
    if (!m || !cell || typeof cell !== 'object') throw Error('KPI does not belong to this reporting period.');
    const validNumber = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000000;
    if (m.kind === 'number' && (!validNumber(cell.value) || (m.unit === 'count' && !Number.isInteger(cell.value)))) throw Error(`${m.name}: use a nonnegative ${m.unit === 'count' ? 'whole ' : ''}number.`);
    if (m.kind === 'ratio' && (!validNumber(cell.numerator) || !validNumber(cell.denominator) || (m.unit === 'percent' && (cell.numerator > cell.denominator || !Number.isInteger(cell.numerator) || !Number.isInteger(cell.denominator))))) throw Error(`${m.name}: check the numerator and denominator. Percentage counts must be whole, with the numerator no greater than the denominator.`);
    if (m.kind === 'sources') {
      if (!Array.isArray(cell.sources) || cell.sources.length > MAX_SOURCE_CHANNELS) throw Error(`Use at most ${MAX_SOURCE_CHANNELS} source channels.`);
      const names = new Set();
      for (const row of cell.sources) {
        if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > MAX_SOURCE_NAME_LENGTH || !validNumber(row.count) || !Number.isInteger(row.count) || names.has(normalizeSourceName(row.name).toLocaleLowerCase('en-US'))) throw Error('Source channels need unique names and nonnegative whole counts.');
        names.add(normalizeSourceName(row.name).toLocaleLowerCase('en-US'));
      }
    }
  }
  const fields = hiringFieldIds(entry.cadence);
  if (entry.values[fields.sources] && entry.values[fields.hired] && entry.values[fields.sources].sources.reduce((n, r) => n + r.count, 0) !== entry.values[fields.hired].value) throw Error('Source-of-hire totals must equal caregivers hired for this reporting period.');
  return entry;
}
export function buildDemo() {
  const config = defaultConfig(), entries = {}, caregivers = demoCaregivers();
  config.welcomeHome = { communityIds: [1], interactionTypeIds: [], assessmentTypeIds: [2], saleDateColumn: 'sale_entered_at' };
  let seed = 839;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const range = { start: shiftMonth(today(), -14), end: today() };
  for (const cadence of ['weekly', 'monthly']) for (const start of periods(cadence, range)) for (const role of config.roles) {
    const values = {}, goals = {};
    for (const m of config.metrics.filter(m => m.roleId === role.id && m.cadence === cadence)) {
      const min = m.goal.min ?? (m.goal.max != null ? m.goal.max * .8 : 8);
      let val = Math.round(min * (.72 + rnd() * .65));
      if (m.id === 'billable') val = 780 + Math.round(rnd() * 320);
      if (m.id === 'payroll') val = Math.max(0, values.billable.value - 120 - Math.round(rnd() * 100));
      if (m.id === 'census') val = 27 + Math.round(rnd() * 15);
      if (m.id === 'awards') val = rnd() > .7 ? 1 : 0;
      if (m.id === 'retention-events') val = rnd() > .65 ? 1 : 0;
      if (m.kind === 'sources') {
        const total = values[hiringFieldIds(cadence).hired].value, a = Math.floor(total * .4), b = Math.floor(total * .3), c = Math.floor(total * .2);
        values[m.id] = { sources: [{ name: 'Indeed', count: a }, { name: 'Employee referral', count: b }, { name: 'SC Works', count: c }, { name: 'Hiring event', count: total - a - b - c }] };
      }
      else if (m.kind === 'ratio') {
        if (m.unit === 'percent') { const denominator = 20 + Math.round(rnd() * 15); values[m.id] = { denominator, numerator: Math.min(denominator, Math.round(denominator * Math.min(100, min * (.8 + rnd() * .4)) / 100)) }; }
        else values[m.id] = { numerator: val * 5, denominator: 5 };
      } else values[m.id] = { value: val };
      goals[m.id] = structuredClone(m.goal);
    }
    if (cadence === 'weekly' && role.id === 'marketing') {
      const defaults = demoMarketingDefaults(start, config.welcomeHome);
      for (const id of MARKETING_IDS) values[id] = { value: defaults.metrics[id].value };
    }
    if (cadence === 'monthly' && role.id === 'recruiting') {
      const defaults = calculateRecruitingDefaults(caregivers, start);
      for (const [id, cell] of Object.entries(defaults.metrics)) values[id] = { numerator: cell.numerator, denominator: cell.denominator };
      values.hired = { value: defaults.hiring.totalHired };
      values.sources = { sources: defaults.hiring.sources };
      values['time-to-hire'] = { numerator: defaults.timeToHire.numerator, denominator: defaults.timeToHire.denominator };
    }
    if (cadence === 'weekly' && role.id === 'recruiting') {
      const defaults = calculateWeeklyHiringDefaults(caregivers, start);
      values['hired-weekly'] = { value: defaults.hiring.totalHired };
      values['sources-weekly'] = { sources: defaults.hiring.sources };
      values['time-to-hire-weekly'] = { numerator: defaults.timeToHire.numerator, denominator: defaults.timeToHire.denominator };
    }
    if (cadence === 'weekly' && role.id === 'scheduling') {
      for (const [id, cell] of Object.entries(demoSchedulingDefaults(start).metrics)) values[id] = { value: cell.value };
    }
    if (Object.keys(values).length) entries[entryKey(role.id, cadence, start)] = { roleId: role.id, cadence, start, values, goals, notes: '', updatedAt: `${periodEnd(start, cadence)}T12:00:00Z`, revision: 'demo' };
  }
  return { schemaVersion: 1, config, entries, configRevision: null };
}
