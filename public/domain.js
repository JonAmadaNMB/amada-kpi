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
export function defaultConfig() {
  return { version: 1, roles: structuredClone(ROLES), metrics: [
    metric('contacts', 'marketing', 'Contacts per day', 'weekly', 'contacts/day', goal(10, null, { stretch: 15 }), { kind: 'ratio', aggregation: 'average', numeratorLabel: 'Total contacts', denominatorLabel: 'Working days', description: 'Average contacts per working day. Enter total contacts and days worked. 10 is the minimum; 15 is a stretch goal, so exceeding 15 still meets the goal.' }),
    metric('referrals', 'marketing', 'Referrals', 'weekly', 'count', goal(4)),
    metric('marketing-conversion', 'marketing', 'Assessment-to-sale conversion', 'weekly', 'percent', goal(75), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Assessments converted to sales', denominatorLabel: 'Assessments in the same cohort', description: 'Use the same assessment cohort in both counts. A zero denominator is not a 0% result.' }),
    metric('new-clients', 'marketing', 'New clients', 'weekly', 'count', goal(3)),
    metric('condition-hours', 'marketing', 'Hours added · condition changes', 'monthly', 'hours', goal(), { description: 'Additional hours for existing clients following a condition change.' }),
    metric('billable', 'scheduling', 'Billable hours', 'weekly', 'hours', goal(1000)),
    metric('payroll', 'scheduling', 'Payroll hours', 'weekly', 'hours', goal(null, null, { dynamic: 'billable', offset: 160 }), { description: 'Maximum = billable hours in this same week minus 160, with a floor of zero.' }),
    metric('terminations', 'scheduling', 'Caregiver terminations', 'weekly', 'count', goal()),
    metric('census', 'scheduling', 'Active client census', 'weekly', 'count', goal(), { aggregation: 'latest', description: 'Snapshot at the end of the week. The dashboard shows the latest snapshot, never a sum.' }),
    metric('missed', 'scheduling', 'Missed shift hours', 'weekly', 'hours', goal()),
    metric('overtime', 'scheduling', 'Unbillable overtime', 'weekly', 'hours', goal(null, 40, { strict: true })),
    metric('call-cycle', 'care', 'Client call cycle', 'weekly', 'count', goal(30)),
    metric('assessments', 'care', 'Client assessments', 'weekly', 'count', goal(3), { description: 'Sales / intake assessments. RN clinical assessments are tracked separately below.' }),
    metric('care-conversion', 'care', 'Assessment-to-sale conversion', 'weekly', 'percent', goal(75), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Assessments converted to sales', denominatorLabel: 'Assessments in the same cohort' }),
    metric('end-of-care', 'care', 'End of care', 'weekly', 'count', goal()),
    metric('rn-assessments', 'care', 'RN assessments', 'weekly', 'count', goal()),
    metric('care-hours', 'care', 'Hours added', 'weekly', 'hours', goal()),
    metric('hired', 'recruiting', 'Caregivers hired', 'monthly', 'count', goal(16)),
    ...[['30', 50], ['60', 45], ['90', 20], ['180', 15], ['365', 13]].map(([days, target]) => metric(`retention-${days}`, 'recruiting', days === '90' ? '90-day / 3-month retention' : days === '180' ? '6-month retention' : days === '365' ? '1-year retention' : `${days}-day retention`, 'monthly', 'percent', goal(target), { kind: 'ratio', aggregation: 'rate', numeratorLabel: 'Caregivers still active at milestone', denominatorLabel: 'Hires eligible for this milestone', description: 'Only include hires who have reached this milestone. Use a new eligible cohort each month; do not repeatedly count the same hires.' })),
    metric('sources', 'recruiting', 'Source of hire', 'monthly', 'count', goal(), { kind: 'sources', description: 'Hires by recruitment channel. These should reconcile to caregivers hired. Conversion or ROI needs applicant and cost data, which are not collected here.' }),
    metric('engagement', 'recruiting', 'Contacts & engagement', 'weekly', 'count', goal(30), { description: 'Weekly by default; adjust the cadence in Administration if needed.' }),
    metric('time-to-hire', 'recruiting', 'Average time to hire', 'monthly', 'days', goal(null, 10), { kind: 'ratio', aggregation: 'average', numeratorLabel: 'Total days to hire across hires', denominatorLabel: 'Number of completed hires' }),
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
  if (g.dynamic) { const value = entry?.values?.[g.dynamic]?.value; return { ...g, max: typeof value === 'number' ? Math.max(0, value - g.offset) : null }; }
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
  const n = new Intl.NumberFormat('en-US', { maximumFractionDigits: unit === 'count' ? 0 : 1 }).format(value);
  return n + (unit === 'percent' ? '%' : '');
}
export function goalLabel(g, unit = 'count') {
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
  const resultStatus = variableGoals && !sumGoal && !m.rollup ? 'tracking' : status(value, g);
  return { value, goal: g, state: resultStatus, points, reported: valid.length, expected: expected.length, effective, variableGoals };
}
export function validateConfig(config, previous = null) {
  if (!config || !Array.isArray(config.roles) || !Array.isArray(config.metrics) || config.metrics.length > 100 || config.roles.length !== 4) throw Error('Invalid configuration. Keep the four roles and at most 100 KPIs.');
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
    if (g.dynamic && (g.dynamic !== 'billable' || !Number.isFinite(g.offset) || g.offset < 0 || m.roleId !== 'scheduling' || m.cadence !== 'weekly')) throw Error('Invalid payroll goal.');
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
  const metrics = config.metrics.filter(m => m.roleId === entry.roleId && m.cadence === entry.cadence);
  for (const [id, cell] of Object.entries(entry.values)) {
    const m = metrics.find(m => m.id === id);
    if (!m || !cell || typeof cell !== 'object') throw Error('KPI does not belong to this reporting period.');
    const validNumber = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000000;
    if (m.kind === 'number' && (!validNumber(cell.value) || (m.unit === 'count' && !Number.isInteger(cell.value)))) throw Error(`${m.name}: use a nonnegative ${m.unit === 'count' ? 'whole ' : ''}number.`);
    if (m.kind === 'ratio' && (!validNumber(cell.numerator) || !validNumber(cell.denominator) || (m.unit === 'percent' && (cell.numerator > cell.denominator || !Number.isInteger(cell.numerator) || !Number.isInteger(cell.denominator))))) throw Error(`${m.name}: check the numerator and denominator. Percentage counts must be whole, with the numerator no greater than the denominator.`);
    if (m.kind === 'sources') {
      if (!Array.isArray(cell.sources) || cell.sources.length > 30) throw Error('Use at most 30 source channels.');
      const names = new Set();
      for (const row of cell.sources) {
        if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 60 || !validNumber(row.count) || !Number.isInteger(row.count) || names.has(row.name.toLowerCase().trim())) throw Error('Source channels need unique names and nonnegative whole counts.');
        names.add(row.name.toLowerCase().trim());
      }
    }
  }
  if (entry.values.sources && entry.values.hired && entry.values.sources.sources.reduce((n, r) => n + r.count, 0) !== entry.values.hired.value) throw Error('Source-of-hire totals must equal caregivers hired for this month.');
  return entry;
}
export function buildDemo() {
  const config = defaultConfig(), entries = {};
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
        const total = values.hired.value, a = Math.floor(total * .4), b = Math.floor(total * .3), c = Math.floor(total * .2);
        values[m.id] = { sources: [{ name: 'Indeed', count: a }, { name: 'Employee referral', count: b }, { name: 'SC Works', count: c }, { name: 'Hiring event', count: total - a - b - c }] };
      }
      else if (m.kind === 'ratio') {
        if (m.unit === 'percent') { const denominator = 20 + Math.round(rnd() * 15); values[m.id] = { denominator, numerator: Math.min(denominator, Math.round(denominator * Math.min(100, min * (.8 + rnd() * .4)) / 100)) }; }
        else values[m.id] = { numerator: val * 5, denominator: 5 };
      } else values[m.id] = { value: val };
      goals[m.id] = structuredClone(m.goal);
    }
    if (Object.keys(values).length) entries[entryKey(role.id, cadence, start)] = { roleId: role.id, cadence, start, values, goals, notes: '', updatedAt: `${periodEnd(start, cadence)}T12:00:00Z`, revision: 'demo' };
  }
  return { schemaVersion: 1, config, entries, configRevision: null };
}
