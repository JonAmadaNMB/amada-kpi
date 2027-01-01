import * as D from './domain.js';
import { BRAND_LOGO } from './brand.js';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  edit: '<path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>',
  megaphone: '<path d="m3 10 14-6v16L3 14Zm0 0v4M7 16l2 5h3l-2-6M21 9v6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5h3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-3a7 7 0 0 1 14 0v3m1-18a4 4 0 0 1 0 8m3 10v-3a7 7 0 0 0-3-5"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  refresh: '<path d="M20 7V3l-3 3a9 9 0 1 0 3 11M20 3v5h-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  logout: '<path d="M9 3H4v18h5m5-14 5 5-5 5m-6-5h13"/>',
  trend: '<path d="m3 17 6-6 4 4 8-10m-7 0h7v7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>'
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.grid}</svg>`;
const state = { tab: 'dashboard', role: 'all', entryRole: 'marketing', cadence: 'weekly', entryStart: D.latestDue('weekly'), range: D.presetRange('last-month'), preset: 'last-month', data: null, demo: new URLSearchParams(location.search).get('demo') === '1', dirty: false, busy: false, editor: null };
const DEMO_KEY = 'amada-care-demo-v1';
const retentionCache = new Map();
const schedulingCache = new Map();
const terminationCache = new Map();
let terminationRequest = 0, schedulingRequest = 0, overtimeBasis = 'entered-report-totals';
const marketingCache = new Map();
let welcomeHomeOptions = null;
let entryEpoch = 0, retentionTouched = new Set();
let dashboardEpoch = 0;
const hiringRangeCache = new Map();
let sourceEntryState = { saved: false, reportedEmpty: false };
const statusLabels = { 'on-track': 'Goal met', behind: 'Below goal', tracking: 'Tracking', missing: 'No data' };
let toastTimer, memoryDemo;
let demoStorage = true;
try { localStorage.getItem(DEMO_KEY); } catch { demoStorage = false; }
function toast(message, error = false) { const el = $('#toast'); el.textContent = message; el.className = 'visible' + (error ? ' error' : ''); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.className = '', 6500); }
function demoRead() {
  let data;
  if (!demoStorage) data = memoryDemo ??= D.buildDemo();
  else { const saved = localStorage.getItem(DEMO_KEY); data = saved ? JSON.parse(saved) : D.buildDemo(); }
  data.config = D.upgradeConfig(data.config);
  data.integrations = { axisCareRetention: true, axisCareScheduling: true, welcomeHome: true };
  return data;
}
function demoWrite(data) { if (!demoStorage) { memoryDemo = data; return; } try { localStorage.setItem(DEMO_KEY, JSON.stringify(data)); } catch { throw Error('This browser could not save the demo. Your draft is still on screen. Free some browser storage and try again.'); } }
async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let result;
  try { result = await res.json(); } catch { throw Error('The shared API is not running. Use npm run demo for the local demo, or deploy the complete project to Netlify.'); }
  if (!res.ok) { const error = Error(result.error || 'Unable to complete that request.'); error.status = res.status; error.setup = result.setup; throw error; }
  return result;
}
async function load() {
  try {
    state.data = state.demo ? demoRead() : await api('state');
    welcomeHomeOptions = null; state.dirty = false; render();
  } catch (e) { gate(e); }
}
function brand() { return `<img class="brand-logo" src="${BRAND_LOGO}" alt="Amada Senior Care"/><div class="brand-product">CARE PERFORMANCE <span>WORKSPACE</span></div>`; }
function gate(error) {
  $('#app').innerHTML = `<div class="gate"><div class="gate-card">${brand()}<div class="gate-icon">${icon('lock')}</div><p class="eyebrow">ONE TEAM. ONE WORKSPACE.</p><h1>Your next chapter<br>of better care.</h1><p class="muted">${esc(error.setup ? error.message : 'Open your shared KPI dashboard with the team access code. No individual accounts needed.')}</p>${error.setup ? '' : `<form id="access-form"><label for="code">Team access code</label><input id="code" name="code" type="password" autocomplete="current-password" required placeholder="Enter your shared code"/><p class="form-error" role="alert">${error.status === 401 ? '' : esc(error.message)}</p><button class="button primary full" type="submit">Open workspace ${icon('arrow')}</button></form>`}<button class="button subtle full" data-action="demo">Explore with sample data ${icon('arrow')}</button><p class="gate-foot">North Myrtle Beach · Amada Senior Care</p></div></div>`;
}
function safeNavigate() { return !state.dirty || confirm('You have an unsaved report. Leave this draft?'); }
function shell() {
  const roles = state.data.config.roles;
  const nav = [['dashboard', 'grid', 'Dashboard'], ['entry', 'edit', 'Enter KPIs'], ['admin', 'settings', 'Administration']];
  $('#app').innerHTML = `<a class="skip-link" href="#main">Skip to content</a><aside class="sidebar"><div class="brand">${brand()}</div><p class="nav-label">YOUR WORKSPACE</p><nav aria-label="Primary navigation">${nav.map(([id, glyph, title]) => `<button class="nav-item ${state.tab === id ? 'active' : ''}" data-action="tab" data-value="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span>${state.tab === id ? '<span class="nav-dot"></span>' : ''}</button>`).join('')}</nav><div class="sidebar-roles"><p class="nav-label">FOUR ROLES. ONE PURPOSE.</p>${roles.map(r => `<button data-action="role-jump" data-value="${r.id}" class="sidebar-role"><span style="--role:${r.color}" class="role-dot"></span>${esc(r.short)}${icon('arrow')}</button>`).join('')}</div><div class="sidebar-bottom"><div class="location-mark">${icon('heart')}<div><strong>North Myrtle Beach</strong><span>Better care starts with us.</span></div></div><div class="connection"><span class="pulse-dot"></span>${state.demo ? (demoStorage ? 'Demo · stored in this browser' : 'Demo · resets when closed') : 'Shared team workspace'}</div></div></aside><div class="workspace"><header class="topbar"><div class="breadcrumb">Workspace <span>/</span> <strong>${state.tab === 'entry' ? 'Enter KPIs' : state.tab === 'admin' ? 'Administration' : 'Dashboard'}</strong></div><div class="topbar-right"><span class="timezone">${icon('clock')} Eastern Time</span><button class="icon-button" data-action="reload" title="Refresh shared data" aria-label="Refresh workspace">${icon('refresh')}</button>${!state.demo ? `<button class="icon-button" data-action="logout" title="Lock workspace" aria-label="Lock workspace">${icon('logout')}</button>` : ''}<span class="avatar">AF</span></div></header>${state.demo ? `<div class="demo-banner"><span><strong>Demo workspace</strong><span class="desktop-text"> · All figures are sample data. ${demoStorage ? 'Changes stay in this browser.' : 'Changes reset when this demo is closed.'}</span></span><button data-action="live">Open shared workspace ${icon('arrow')}</button></div>` : ''}<main id="main" tabindex="-1"></main><footer class="page-footer"><span>Made for the people who make care possible.</span><span>Amada Senior Care · ${new Date().getFullYear()}</span></footer></div><nav class="mobile-nav" aria-label="Mobile navigation">${nav.map(([id, glyph, title]) => `<button class="${state.tab === id ? 'active' : ''}" data-action="tab" data-value="${id}" ${state.tab === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${id === 'admin' ? 'Admin' : title}</span></button>`).join('')}</nav><div id="modal-root"></div>`;
}
function render() { shell(); if (state.tab === 'dashboard') dashboard(); if (state.tab === 'entry') entryView(); if (state.tab === 'admin') adminView(); }
const sum = id => D.summary(state.data.config.metrics.find(m => m.id === id), state.data.entries, state.range);
function rangeControl() {
  return `<div class="range-controls"><label class="sr-only" for="range-preset">Dashboard date range</label><div class="select-wrap">${icon('calendar')}<select id="range-preset"><option value="last-month">Previous month</option><option value="last-week">Previous week</option><option value="this-month">Month to date</option><option value="3-months">Last 3 full months</option><option value="quarter">Quarter to date</option><option value="year">Year to date</option><option value="custom">Custom dates</option></select>${icon('down')}</div><button class="button outline export-btn" data-action="csv">${icon('download')}<span>Export CSV</span></button></div>`;
}
function rangeMeta() {
  return `<div class="range-meta"><span>${D.longDate(state.range.start)} — ${D.longDate(state.range.end)}</span><span class="range-note">Saved KPIs: weeks by Saturday · months by month-end</span></div>${state.preset === 'custom' ? `<form id="custom-range" class="custom-range"><label>From<input type="date" name="start" value="${state.range.start}" required min="2020-01-01" max="${D.today()}"/></label><label>To<input type="date" name="end" value="${state.range.end}" required min="2020-01-01" max="${D.today()}"/></label><button class="button primary" type="submit">Apply dates</button></form>` : ''}`;
}
function miniChart(points, color, id, bars = false) {
  if (!points.some(p => p.value != null)) return '<div class="no-spark">Your trend will appear here</div>';
  const w = 280, h = 64, baseline = 59, vals = points.flatMap(p => [p.value, p.goal.min, p.goal.max]).filter(v => v != null);
  const max = Math.max(1, ...vals) * 1.12;
  const x = i => 5 + (points.length === 1 ? 130 : i / (points.length - 1) * 270), y = v => baseline - v / max * 50;
  const segments = []; let segment = [];
  points.forEach((p, i) => { if (p.value == null) { if (segment.length) segments.push(segment); segment = []; } else segment.push([x(i), y(p.value)]); });
  if (segment.length) segments.push(segment);
  const g = points.at(-1)?.goal; const target = g?.min ?? g?.max;
  let targetMarkup = target != null ? `<path d="M0 ${y(target)}H280" stroke="#738198" stroke-dasharray="4 5" opacity=".6"/>` : '';
  if (id === 'active-caregivers') {
    const targets = []; let part = [];
    points.forEach((p, i) => { const value = p.goal.min ?? p.goal.max; if (value == null) { if (part.length) targets.push(part); part = []; } else part.push([x(i), y(value)]); });
    if (part.length) targets.push(part);
    targetMarkup = targets.map(segment => `<path d="${segment.length === 1 ? 'M' + (segment[0][0] - 15) + ' ' + segment[0][1] + 'h30' : segment.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ')}" fill="none" stroke="#ffc857" stroke-width="1.8" stroke-dasharray="4 5"/>`).join('');
  }
  return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" role="img" aria-label="Trend for ${esc(id)}; details in metric table"><defs><linearGradient id="fill-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".28"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${targetMarkup}${bars ? points.map((p, i) => p.value == null ? '' : `<rect class="chart-bar" x="${x(i) - 7}" y="${y(p.value)}" width="14" height="${baseline - y(p.value)}" rx="3" fill="${color}"/>`).join('') : segments.map(seg => `<path d="M${seg[0][0]},${baseline} ${seg.map(p => `L${p[0]},${p[1]}`).join(' ')} L${seg.at(-1)[0]},${baseline}Z" fill="url(#fill-${id})"/><path class="chart-line" d="${seg.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${seg.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${color}"/>`).join('')}`).join('')}</svg>`;
}
function metricCard(m, role, index = 0) {
  const s = D.summary(m, state.data.entries, state.range);
  const label = (isRetentionMetric(m) || isTimeToHireMetric(m)) && s.value == null && s.reported > 0 ? 'No eligible caregivers' : s.state === 'behind' && s.goal.max != null && (s.value > s.goal.max || (s.goal.strict && s.value === s.goal.max)) ? 'Limit exceeded' : statusLabels[s.state];
  const context = m.rollup === 'year' ? 'Year to date' : m.rollup === 'quarter' ? 'Quarter to date' : m.aggregation === 'latest' ? 'Latest snapshot' : m.kind === 'ratio' ? 'Weighted average' : m.aggregation === 'average' ? 'Period average' : 'Reported total';
  return `<button class="metric-card reveal" style="--role:${role.color};--delay:${Math.min(index, 8) * 35}ms" data-action="metric" data-value="${m.id}"><div class="metric-top"><span>${esc(m.name)}</span><span class="cadence">${m.cadence === 'weekly' ? 'WEEKLY' : 'MONTHLY'}</span></div><div class="metric-number">${D.format(s.value, m.unit)}<small>${m.unit === 'hours' ? 'hrs' : m.unit === 'days' ? 'days' : m.unit === 'contacts/day' ? '/ day' : ''}</small></div><div class="metric-context">${context}${m.rollup ? ` · through ${D.shortDate(state.range.end)}` : ''}</div>${weeklyAverageCaption(m, s)}${overtimeEstimateCaption(m, s)}${miniChart(s.points, role.color, m.id, m.unit === 'count' && m.aggregation === 'sum')}${m.id === 'active-caregivers' ? '<span class="goal-spark-legend">Dashed line: goal for each week</span>' : ''}<div class="metric-bottom"><span class="status ${s.state}"><i></i>${label}</span><span class="goal-caption">${s.variableGoals && !['sum', 'latest'].includes(m.aggregation) ? 'Goals varied' : 'Goal ' + D.goalLabel(s.goal, m.unit)}</span></div><div class="coverage">${s.reported}/${s.expected} ${m.cadence === 'weekly' ? 'weeks' : 'months'} reported ${icon('arrow')}</div></button>`;
}
function isScheduledOvertime(m, point) {
  return m.id === 'overtime' && m.roleId === 'scheduling' && point.value != null && state.data.entries[D.entryKey(m.roleId, m.cadence, point.start)]?.retentionSources?.overtime?.method === D.OVERTIME_METHOD;
}
function overtimeEstimateCaption(m, summary) {
  const weeks = summary.points.filter(point => isScheduledOvertime(m, point)).length;
  return weeks ? `<span class="weekly-average estimate-caption">Includes scheduled estimates · ${weeks} ${weeks === 1 ? 'week' : 'weeks'}</span>` : '';
}
function weeklyAverageCaption(m, summary) {
  if (m.cadence !== 'weekly' || summary.weeklyAverage == null) return '';
  const value = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(summary.weeklyAverage) + (m.unit === 'percent' ? '%' : '');
  return `<span class="weekly-average">${value}${m.kind === 'ratio' ? ' mean weekly value' : ' avg / week'} · ${summary.averageWeeks} reported</span>`;
}
function largeChart(m, color) {
  const s = D.summary(m, state.data.entries, state.range), points = s.points;
  if (!points.length || !points.some(p => p.value != null)) return `<div class="chart-empty">${icon('trend')}<h3>Your trend starts with one report.</h3><p>Enter a completed period to see actuals against your goal.</p><button class="button outline" data-action="tab" data-value="entry">Enter KPIs ${icon('arrow')}</button></div>`;
  const w = 680, h = 230, left = 50, right = 20, top = 18, bottom = 35;
  const max = Math.max(1, ...points.flatMap(p => [p.value, p.goal.min, p.goal.max]).filter(v => v != null)) * 1.18;
  const x = i => left + (points.length === 1 ? (w - left - right) / 2 : i / (points.length - 1) * (w - left - right));
  const y = v => h - bottom - v / max * (h - top - bottom);
  let segments = [], seg = [];
  points.forEach((p, i) => { if (p.value == null) { if (seg.length) segments.push(seg); seg = []; } else seg.push({ x: x(i), y: y(p.value) }); });
  if (seg.length) segments.push(seg);
  const tickStep = Math.max(1, Math.ceil(points.length / 7));
  return `<svg class="large-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(m.name)} by reporting period, with target. Select a point or open View all periods for exact values."><defs><linearGradient id="big-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".30"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>${[0, 1, 2, 3, 4].map(i => { const val = max * i / 4; return `<line x1="${left}" x2="${w - right}" y1="${y(val)}" y2="${y(val)}" stroke="#273144" stroke-dasharray="3 6"/><text x="${left - 10}" y="${y(val) + 4}" text-anchor="end">${D.format(val)}</text>`; }).join('')}${points.map((p, i) => `<path d="M${x(i) - (points.length > 1 ? (w - left - right) / (points.length - 1) / 2 : 45)} ${y(p.goal.min ?? p.goal.max ?? 0)}h${points.length > 1 ? (w - left - right) / (points.length - 1) : 90}" stroke="#ffb74d" stroke-width="1.5" stroke-dasharray="5 5" opacity="${p.goal.min == null && p.goal.max == null ? 0 : .8}"/>`).join('')}${segments.map(seg => `<path d="M${seg[0].x} ${h - bottom} ${seg.map(p => `L${p.x} ${p.y}`).join(' ')} L${seg.at(-1).x} ${h - bottom}Z" fill="url(#big-fill)"/><path class="chart-line" d="${seg.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}${points.map((p, i) => `${p.value != null ? `<circle class="chart-point" tabindex="0" role="button" data-action="metric" data-value="${m.id}" aria-label="${esc(D.longDate(p.end))}: ${D.format(p.value, m.unit)}" cx="${x(i)}" cy="${y(p.value)}" r="5" fill="${color}" stroke="#111a2a" stroke-width="2"><title>Week ending ${D.longDate(p.end)}: ${D.format(p.value, m.unit)} · Goal ${D.goalLabel(p.goal, m.unit)}</title></circle>` : ''}${i % tickStep === 0 || i === points.length - 1 ? `<text x="${x(i)}" y="${h - 8}" text-anchor="middle">${D.shortDate(p.end)}</text>` : ''}`).join('')}</svg>`;
}
function sourcesChart(defaults = null, notice = '') {
  if (defaults?.configured && defaults.hiring?.blocked) return `<div class="chart-empty compact"><p class="retention-warning">${esc(defaults.hiring.reasons.join(' '))}</p><p>Source totals are withheld until the records are corrected. Refresh after updating AxisCare.</p></div>`;
  let rows = defaults?.configured ? defaults.hiring.sources : [], total = defaults?.configured ? defaults.hiring.totalHired : 0;
  let attribution = defaults?.configured ? `${state.demo ? 'Sample records' : 'AxisCare'} · hire dates within the selected range` : '';
  if (!defaults?.configured) {
    // Use one cadence only. Never add overlapping weekly and monthly reports.
    const exactWeek = D.weekStart(state.range.start) === state.range.start && D.periodEnd(state.range.start, 'weekly') === state.range.end;
    const cadence = exactWeek ? 'weekly' : 'monthly', fieldId = D.hiringFieldIds(cadence).sources;
    const metric = state.data.config.metrics.find(m => m.id === fieldId), channels = new Map();
    const summary = metric ? D.summary(metric, state.data.entries, state.range) : { points: [], reported: 0, expected: 0 };
    for (const point of summary.points) for (const row of point.cell?.sources ?? []) {
      const name = D.normalizeSourceName(row.name), key = name.toLocaleLowerCase('en-US');
      if (!channels.has(key)) channels.set(key, { name, count: 0 });
      channels.get(key).count += row.count;
    }
    rows = [...channels.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    total = summary.reported ? rows.reduce((n, row) => n + row.count, 0) : null;
    attribution = `Saved ${cadence} reports · ${summary.reported}/${summary.expected} reported · ${exactWeek ? 'week ending Saturday' : 'months included by month-end'}`;
  }
  const chart = rows.length ? `<div class="channel-list hiring-source-list" tabindex="0" role="region" aria-label="Hires by referral source; scroll for all sources">${rows.map((row, i) => `<div class="channel-row"><div><span>${esc(row.name)}</span><strong>${D.format(row.count)} <small>${total ? Math.round(row.count / total * 100) : 0}%</small></strong></div><div class="channel-track"><span class="chart-bar" style="width:${total ? row.count / total * 100 : 0}%;background:${['#ffc857', '#ff5ba9', '#a481ff', '#00d4ff', '#17e8a1', '#ff7d59'][i % 6]}"></span></div></div>`).join('')}</div>` : `<div class="chart-empty compact"><p>${defaults?.configured ? 'No caregivers were hired during these dates.' : 'No saved source-of-hire data in this range.'}</p></div>`;
  const stamp = defaults?.calculatedAt ? new Date(defaults.calculatedAt).toLocaleString('en-US', { timeZone: D.TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return `${notice ? `<p class="chart-caption" role="status">${esc(notice)}</p>` : ''}<div class="feature-stat"><strong>${D.format(total)}</strong><span>${defaults?.configured ? 'caregivers hired' : 'hires in saved reports'}</span></div><p class="chart-caption">${D.longDate(state.range.start)} – ${D.longDate(state.range.end)}</p>${chart}<p class="chart-caption">${esc(attribution)}${stamp ? `<br>Calculated ${esc(stamp)} ET${defaults.cached ? ' · cached' : ''}` : ''}. ${rows.length} source${rows.length === 1 ? '' : 's'} · Count and share by channel.</p>`;
}
async function loadDashboardSources({ refresh = false } = {}) {
  if (state.tab !== 'dashboard') return;
  const epoch = ++dashboardEpoch, range = { ...state.range }, demo = state.demo;
  const key = `${demo ? 'demo' : 'live'}/${range.start}/${range.end}`;
  const matches = () => state.tab === 'dashboard' && state.demo === demo && dashboardEpoch === epoch && state.range.start === range.start && state.range.end === range.end;
  const target = $('#hiring-source-chart'), button = $('#refresh-hiring-sources');
  if (!target) return;
  if (button) button.disabled = true;
  try {
    if (!demo && !state.data.integrations?.axisCareRetention) { target.innerHTML = sourcesChart(null, 'Connect AxisCare for hires counted by the exact selected dates.'); return; }
    let result = !refresh ? hiringRangeCache.get(key) : null;
    const ttl = range.end === D.today() ? 15 * 60 * 1000 : 6 * 60 * 60 * 1000;
    if (result && Date.now() - Date.parse(result.calculatedAt) >= ttl) result = null;
    if (!result) result = demo ? { configured: true, source: 'Sample records', hiring: D.calculateHiring(D.demoCaregivers(), range), calculatedAt: new Date().toISOString() } : await api(refresh ? 'hiring' : 'hiring?' + new URLSearchParams(range), refresh ? 'POST' : 'GET', refresh ? range : undefined);
    if (!matches()) return;
    if (result.configured) hiringRangeCache.set(key, result);
    target.innerHTML = sourcesChart(result, result.configured ? '' : 'AxisCare is not connected. Showing saved reports.');
  } catch (error) {
    if (matches()) target.innerHTML = sourcesChart(null, `${error.message} Showing saved reports; this is not a complete AxisCare count.`);
  } finally { if (matches() && button?.isConnected) button.disabled = false; }
}

function dashboard() {
  const { config, entries } = state.data;
  const metrics = config.metrics.filter(m => m.active && (state.role === 'all' || m.roleId === state.role));
  const summaries = metrics.map(m => D.summary(m, entries, state.range));
  const scored = summaries.filter(s => s.state === 'on-track' || s.state === 'behind');
  const met = scored.filter(s => s.state === 'on-track').length;
  const complete = summaries.reduce((n, s) => n + s.reported, 0), expected = summaries.reduce((n, s) => n + s.expected, 0);
  $('#main').innerHTML = `<div class="page-heading"><div><p class="eyebrow">THE BIG PICTURE</p><h1>Every role. <span>One mission.</span></h1><p class="subtitle">A clearer view of the work behind exceptional care.</p></div>${rangeControl()}</div>${rangeMeta()}<div class="overview-strip"><div><span class="overview-icon cyan">${icon('grid')}</span><div><strong>${metrics.length}</strong><span>KPIs in view</span></div></div><div><span class="overview-icon green">${icon('check')}</span><div><strong>${met}<small> / ${scored.length}</small></strong><span>Reported goals met</span></div></div><div><span class="overview-icon violet">${icon('edit')}</span><div><strong>${expected ? Math.round(complete / expected * 100) : 0}<small>%</small></strong><span>Reporting coverage</span></div></div><div class="next-report"><span class="overview-icon pink">${icon('calendar')}</span><div><strong>${D.shortDate(D.dueDate(D.latestDue('weekly'), 'weekly'))}</strong><span>Latest weekly due date</span></div><button class="icon-button" aria-label="Enter latest weekly report" data-action="tab" data-value="entry">${icon('arrow')}</button></div></div><div class="feature-charts"><section class="panel hours-panel"><div class="panel-heading"><div><p class="eyebrow">SCHEDULING PULSE</p><h2>Care hours, in focus</h2></div><span class="badge violet">Weekly</span></div><div class="feature-stat"><strong>${D.format(sum('billable').value)}</strong><span>billable hours reported</span><div class="chart-legend"><i style="background:#a481ff"></i>Actual <i class="dashed"></i>Goal / week</div></div>${largeChart(config.metrics.find(m => m.id === 'billable'), '#a481ff')}<button class="text-button" data-action="metric" data-value="billable">View all periods ${icon('arrow')}</button></section><section class="panel sources-panel"><div class="panel-heading"><div><p class="eyebrow">PEOPLE MAKE THE DIFFERENCE</p><h2>Hiring sources</h2></div>${icon('users')}</div><div id="hiring-source-chart" aria-live="polite"><p class="chart-caption">Loading hiring sources for these dates…</p></div><button id="refresh-hiring-sources" class="text-button" data-action="refresh-hiring-sources">${icon('refresh')}Refresh sources</button></section></div><div class="section-heading"><div><h2>Team performance</h2><p>Actuals, goals, and the trends that connect them.</p></div><div class="role-filter" role="group" aria-label="Filter by role"><button class="${state.role === 'all' ? 'selected' : ''}" data-action="filter" data-value="all">All roles</button>${config.roles.map(r => `<button class="${state.role === r.id ? 'selected' : ''}" data-action="filter" data-value="${r.id}" style="--role:${r.color}"><i style="background:${r.color}"></i>${esc(r.short)}</button>`).join('')}</div></div>${config.roles.filter(r => state.role === 'all' || r.id === state.role).map(r => `<section class="role-section"><div class="role-heading"><div class="role-heading-icon" style="--role:${r.color}">${icon(r.icon)}</div><div><h3>${esc(r.name)}</h3><p>${esc(r.description)}</p></div><span>${metrics.filter(m => m.roleId === r.id).length} KPIs</span></div><div class="metrics-grid">${metrics.filter(m => m.roleId === r.id).map((m, i) => metricCard(m, r, i)).join('') || '<div class="empty-state">No active KPIs for this role. Add one in Administration.</div>'}</div></section>`).join('')}<div class="method-note">${icon('info')}<p>Totals and goal comparisons include reported periods only. Missing reports stay blank. Coverage shows what is missing. Hiring sources uses hire dates within the exact selected dates. Open any KPI for exact values and historical targets. ${state.demo ? 'These figures are illustrative sample data.' : ''}</p></div>`;
  $('#range-preset').value = state.preset;
  void loadDashboardSources();
}
function metricModal(id) {
  const m = state.data.config.metrics.find(m => m.id === id), role = state.data.config.roles.find(r => r.id === m.roleId), s = D.summary(m, state.data.entries, state.range);
  const body = `<p class="eyebrow" style="color:${role.color}">${esc(role.name)} · ${m.cadence}</p><h2 id="modal-title">${esc(m.name)}</h2><p class="muted">${esc(m.description || 'Actuals and goals for each completed reporting period.')}</p><div class="modal-total"><strong>${D.format(s.value, m.unit)}</strong><span>${D.goalLabel(s.goal, m.unit)} ${m.rollup === 'year' ? 'annual goal' : m.rollup === 'quarter' ? 'quarterly goal' : 'goal for reported periods'}</span></div><p class="chart-caption">${D.longDate(s.effective.start)} – ${D.longDate(s.effective.end)} · ${s.reported}/${s.expected} periods reported</p>${weeklyAverageCaption(m, s)}${overtimeEstimateCaption(m, s)}<div class="table-wrap"><table><thead><tr><th>Period ending</th><th>Actual</th><th>Goal</th><th>Status</th></tr></thead><tbody>${s.points.map(p => `<tr><td>${D.longDate(p.end)}</td><td>${D.format(p.value, m.unit)}${isScheduledOvertime(m, p) ? '<small class="cell-meta">Scheduled estimate</small>' : ''}${p.cell && m.kind === 'ratio' ? `<small class="cell-meta">${p.cell.numerator} / ${p.cell.denominator}</small>` : ''}${p.cell?.sources ? `<small class="cell-meta">${p.cell.sources.map(row => `${esc(row.name)}: ${row.count}`).join('<br>')}</small>` : ''}</td><td>${D.goalLabel(p.goal, m.unit)}</td><td><span class="status ${D.status(p.value, p.goal)}">${statusLabels[D.status(p.value, p.goal)]}</span></td></tr>`).join('') || '<tr><td colspan="4">No completed periods in this range.</td></tr>'}</tbody></table></div>${s.variableGoals ? '<p class="chart-caption">Goals changed during this range. Period targets are preserved above. Non-additive results have no combined goal status.</p>' : ''}<button class="button primary" data-action="role-entry" data-value="${m.roleId}" data-cadence="${m.cadence}">Enter ${esc(role.short)} KPIs ${icon('arrow')}</button>`;
  openModal(body);
}
let modalReturn;
function openModal(body) { modalReturn = document.activeElement; $('#modal-root').innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button class="icon-button modal-close" data-action="close-modal" aria-label="Close dialog">${icon('close')}</button>${body}</section></div>`; document.body.classList.add('modal-open'); $('.modal-close').focus(); }
function closeModal() { $('#modal-root').innerHTML = ''; document.body.classList.remove('modal-open'); state.editor = null; modalReturn?.focus(); }
function roleTabs(selected, action) { return `<div class="entry-role-tabs" role="group" aria-label="Choose role">${state.data.config.roles.map(r => `<button class="${r.id === selected ? 'selected' : ''}" data-action="${action}" data-value="${r.id}" style="--role:${r.color}">${icon(r.icon)}<span>${esc(r.short)}</span></button>`).join('')}</div>`; }
function isTimeToHireMetric(m) { return m.roleId === 'recruiting' && m.id === D.timeToHireId(m.cadence) && m.kind === 'ratio' && m.unit === 'days'; }
function isRetentionMetric(m) { return D.RETENTION_IDS.includes(m.id) && m.roleId === 'recruiting' && m.cadence === 'monthly' && m.kind === 'ratio' && m.unit === 'percent'; }
const recruitingMemoKey = () => `${state.demo ? 'demo' : 'live'}/${state.cadence === 'weekly' ? 'weekly/' + state.entryStart : state.entryStart.slice(0, 7)}`;
function retentionPanel() {
  if (state.entryRole !== 'recruiting') return '';
  return `<section class="retention-panel" aria-label="Automatic recruiting defaults"><div class="retention-panel-title">${icon('refresh')}<strong>${state.cadence === 'weekly' ? 'Weekly hiring' : 'Monthly recruiting'} defaults</strong><button type="button" class="text-button" data-action="refresh-retention" id="refresh-retention">Refresh from ${state.demo ? 'sample records' : 'AxisCare'}</button></div><p>New hires and referral sources use hire dates ${state.cadence === 'weekly' ? 'from Sunday through Saturday' : 'in this report month'}, including later departures.${state.cadence === 'monthly' ? ' Retention uses formal termination dates only.' : ''}</p><div id="retention-status" role="status" aria-live="polite">Loading calculated defaults…</div></section>`;
}
function schedulingPanel() {
  if (state.entryRole !== 'scheduling' || state.cadence !== 'weekly') return '';
  return `<section class="retention-panel" aria-label="Automatic scheduling defaults"><div class="retention-panel-title">${icon('refresh')}<strong>Weekly schedule defaults</strong><button type="button" class="text-button" data-action="refresh-scheduling" id="refresh-scheduling">Refresh from ${state.demo ? 'sample records' : 'AxisCare'}</button></div><p>Counts use people with non-removed scheduled visits in this week. The active-caregiver count excludes class DNR (Exclude from all shift recommendations). Billable and payroll hours count the full shift in the week its scheduled start falls, including hours after Saturday midnight. Carry-in shifts belong to the prior week. Billable hours include open billable visits; payroll hours require an assigned caregiver. Hours use scheduled times and explicit visit eligibility when available, otherwise the linked schedule settings. Standalone visits need their own eligibility flags from AxisCare. Review billing and payroll adjustments before saving.</p><div id="scheduling-status" role="status" aria-live="polite">Loading schedule defaults…</div></section>`;
}
function terminationPanel() {
  if (state.entryRole !== 'scheduling' || state.cadence !== 'weekly' || !state.data.config.metrics.some(m => m.id === 'terminations' && m.active)) return '';
  return `<section class="retention-panel" aria-label="Automatic termination defaults"><div class="retention-panel-title">${icon('refresh')}<strong>Weekly caregiver terminations</strong><button type="button" class="text-button" data-action="refresh-terminations" id="refresh-terminations">Refresh from ${state.demo ? 'sample records' : 'AxisCare'}</button></div><p>Counts unique caregivers with a formal termination date in this Sunday–Saturday week, including DNR caregivers and people without scheduled visits. Inactive or DNR status alone does not count. Uses the termination date currently stored in AxisCare; cleared or overwritten rehire history cannot be reconstructed.</p><div id="termination-status" role="status" aria-live="polite">Loading termination defaults…</div></section>`;
}
async function loadTerminationDefaults({ refresh = false } = {}) {
  if (state.tab !== 'entry' || state.entryRole !== 'scheduling' || state.cadence !== 'weekly') return;
  const m = state.data.config.metrics.find(m => m.id === 'terminations' && m.active && m.roleId === 'scheduling' && m.cadence === 'weekly' && m.kind === 'number');
  if (!m) return;
  const request = ++terminationRequest, epoch = entryEpoch, start = state.entryStart, memo = `${state.demo ? 'demo' : 'live'}/${start}`;
  const matches = () => request === terminationRequest && epoch === entryEpoch && state.tab === 'entry' && state.entryRole === 'scheduling' && state.cadence === 'weekly' && state.entryStart === start;
  const button = $('#refresh-terminations'); if (button) button.disabled = true;
  try {
    let defaults = !refresh ? terminationCache.get(memo) : null;
    if (defaults && Date.now() - Date.parse(defaults.calculatedAt) >= 6 * 60 * 60 * 1000) defaults = null;
    if (!defaults) defaults = state.demo ? { ...D.calculateWeeklyTerminations(D.demoCaregivers(), start), configured: true, source: 'Sample records', calculatedAt: new Date().toISOString() } : await api(refresh ? 'terminations' : 'terminations?' + new URLSearchParams({ start }), refresh ? 'POST' : 'GET', refresh ? { start } : undefined);
    if (!matches()) return;
    if (!defaults.configured) { $('#termination-status').textContent = defaults.message; return; }
    terminationCache.set(memo, defaults);
    const calculation = defaults.metrics?.terminations;
    if (applyCalculatedField(m, calculation, defaults)) markDirty();
    const stamp = new Date(defaults.calculatedAt).toLocaleString('en-US', { timeZone: D.TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('#termination-status').textContent = `${defaults.source} calculated ${stamp} ET. ${calculation?.blocked ? calculation.reasons.join(' ') + ' Existing values are preserved.' : D.format(calculation?.value) + ' formal termination(s) in this week. Blank, untouched fields have been filled.'} Review and save to update the dashboard.`;
  } catch (error) { if (matches()) $('#termination-status').textContent = error.message + ' Existing values are unchanged; manual entry remains available.'; }
  finally { if (matches() && button?.isConnected) button.disabled = false; }
}
function overtimeCalculator(existing) {
  return `<div class="overtime-calculator"><p class="field-description">Use the scheduled estimate below, or enter verified overtime hours from your AxisCare reports for this week. The public API does not expose final overtime report totals. These inputs are overtime hours, not total scheduled hours.</p><div id="overtime-estimate-status" class="overtime-estimate" role="status" aria-live="polite">Loading scheduled overtime estimate…</div><div class="overtime-inputs"><label for="payroll-overtime">Payroll overtime hours<input id="payroll-overtime" name="overtime__payrollHours" type="number" inputmode="decimal" min="0" max="10000000" step="any" placeholder="—" value="${existing?.overtimeInputs?.payrollHours ?? ''}"/></label><label for="billable-overtime">Billable overtime hours<input id="billable-overtime" name="overtime__billableHours" type="number" inputmode="decimal" min="0" max="10000000" step="any" placeholder="—" value="${existing?.overtimeInputs?.billableHours ?? ''}"/></label></div><output id="overtime-preview" aria-live="polite"></output><button type="button" class="text-button" data-action="use-overtime" id="use-overtime">Use calculated overtime</button><p class="field-description">Payroll overtime − billable overtime, minimum 0. Applying replaces the KPI value above; both component totals are saved with this report. Saved values and manual edits are preserved when refreshing.</p></div>`;
}
function overtimeEstimateStatus(defaults) {
  const target = $('#overtime-estimate-status'), estimate = defaults?.overtimeEstimate;
  if (!target) return;
  if (!estimate || estimate.method !== D.OVERTIME_METHOD) { target.textContent = 'A scheduled overtime estimate is unavailable. Refresh after deploying the updated backend, or enter verified report totals.'; return; }
  const component = field => estimate[field]?.blocked ? 'Needs review: ' + esc(estimate[field].reasons.join(' ')) : D.format(estimate[field]?.value, 'hours') + ' hrs';
  target.innerHTML = `<strong>${defaults.source === 'AxisCare' ? 'AxisCare' : 'Sample'} scheduled estimate</strong><p>Payroll overtime: ${component('payroll')}<br>Billable overtime: ${component('billable')}</p>${estimate.blocked ? '<p class="retention-warning">A complete unbillable overtime estimate is unavailable. Existing values are preserved.</p>' : `<p>Unbillable overtime: <strong>${D.format(estimate.value, 'hours')} hrs</strong></p><button type="button" class="text-button" data-action="use-scheduled-overtime">Use scheduled estimate</button>`}<p>Over 40 payable hours per caregiver; over 40 billable hours per caregiver–client pair. Full shifts belong to their start week. Uses full scheduled visit durations. Travel or other work outside the returned visits is not added; unpaid breaks and final payroll/billing adjustments are not applied. Compare with your final AxisCare reports.</p>`;
}
function applyOvertimeEstimate(defaults, explicit = false) {
  const metric = state.data.config.metrics.find(m => m.id === 'overtime' && m.active && m.roleId === 'scheduling' && m.cadence === 'weekly'), estimate = defaults?.overtimeEstimate, form = $('#entry-form');
  if (!metric || state.entryRole !== 'scheduling' || state.cadence !== 'weekly') return false;
  overtimeEstimateStatus(defaults);
  if (state.busy || !estimate || estimate.method !== D.OVERTIME_METHOD || estimate.blocked) return false;
  const inputs = ['value', 'payrollHours', 'billableHours'].map(suffix => form?.elements?.namedItem('overtime__' + suffix));
  if (!inputs.every(Boolean) || !explicit && (retentionTouched.has('overtime') || !inputs.every(input => input.value === ''))) return false;
  overtimeBasis = 'scheduled-estimate';
  [estimate.value, estimate.payroll.value, estimate.billable.value].forEach((value, index) => inputs[index].value = value);
  if (explicit) retentionTouched.add('overtime');
  updateOvertimePreview();
  return true;
}
function readOvertimeInputs() {
  const form = $('#entry-form'), payroll = form?.elements?.namedItem('overtime__payrollHours'), billable = form?.elements?.namedItem('overtime__billableHours');
  if (!payroll || !billable) return undefined;
  const p = payroll.value.trim(), b = billable.value.trim();
  if (p === '' && b === '') return null;
  if (p === '' || b === '') throw Error('Overtime calculator: enter both overtime totals, or leave both blank.');
  const result = { payrollHours: Number(p), billableHours: Number(b) };
  D.calculateUnbillableOvertime(result.payrollHours, result.billableHours);
  return result;
}
function updateOvertimePreview() {
  const output = $('#overtime-preview'), button = $('#use-overtime');
  if (!output || !button) return;
  try {
    const inputs = readOvertimeInputs();
    button.disabled = !inputs;
    output.textContent = inputs ? D.format(D.calculateUnbillableOvertime(inputs.payrollHours, inputs.billableHours), 'hours') + ' hours unbillable overtime' : 'Enter both totals to calculate.';
  } catch (error) { button.disabled = true; output.textContent = error.message; }
}
function entryWeeklyAverages() {
  if (state.cadence !== 'weekly') return '';
  const metrics = state.data.config.metrics.filter(m => m.active && m.roleId === state.entryRole && m.cadence === 'weekly');
  return `<section class="panel weekly-averages-panel"><h3>Saved weekly averages</h3><p>${D.shortDate(state.range.start)} – ${D.longDate(state.range.end)}</p>${metrics.map(m => { const summary = D.summary(m, state.data.entries, state.range); return `<div><span>${esc(m.name)}</span>${weeklyAverageCaption(m, summary) || '<span class="muted">No numeric weeks reported</span>'}</div>`; }).join('')}<p>Uses the dashboard date range and saved weekly values. Entered zeroes count; blank weeks and N/A rates are excluded. Rate totals on the dashboard remain weighted.</p></section>`;
}
const marketingMemoKey = () => (state.demo ? 'demo/' : 'live/') + state.entryStart + '/' + JSON.stringify(state.data.config.welcomeHome);
function marketingPanel() {
  if (state.entryRole !== 'marketing' || state.cadence !== 'weekly') return '';
  return `<section class="retention-panel" aria-label="Automatic marketing defaults"><div class="retention-panel-title">${icon('refresh')}<strong>WelcomeHome weekly defaults</strong><button type="button" class="text-button" data-action="refresh-marketing" id="refresh-marketing">Refresh from ${state.demo ? 'sample records' : 'WelcomeHome'}</button></div><p>Interactions use completed activities; new leads use prospect creation dates. Assessments use completed Assessment activities. Sale-stage agreements need a verified retained Sale date to place them in a week. Original contacts/day, referrals, new clients and cohort conversion remain separately editable.</p><div id="marketing-status" role="status" aria-live="polite">Loading WelcomeHome defaults…</div></section>`;
}
async function loadMarketingDefaults({ refresh = false } = {}) {
  if (state.tab !== 'entry' || state.entryRole !== 'marketing' || state.cadence !== 'weekly') return;
  const epoch = entryEpoch, start = state.entryStart, memo = marketingMemoKey();
  const matches = () => state.tab === 'entry' && state.entryRole === 'marketing' && state.cadence === 'weekly' && state.entryStart === start && entryEpoch === epoch && marketingMemoKey() === memo;
  const button = $('#refresh-marketing'); if (button) button.disabled = true;
  try {
    let defaults = !refresh ? marketingCache.get(memo) : null;
    if (defaults && Date.now() - Date.parse(defaults.calculatedAt) >= 6 * 60 * 60 * 1000) defaults = null;
    if (!defaults) defaults = state.demo ? { ...D.demoMarketingDefaults(start, state.data.config.welcomeHome), configured: true, source: 'Sample records', calculatedAt: new Date().toISOString() } : await api(refresh ? 'marketing' : 'marketing?' + new URLSearchParams({ start }), refresh ? 'POST' : 'GET', refresh ? { start } : undefined);
    if (!matches()) return;
    if (!defaults.configured) { $('#marketing-status').textContent = defaults.message + ' Manual entry remains available.'; return; }
    marketingCache.set(memo, defaults);
    const metrics = state.data.config.metrics.filter(m => m.active && m.roleId === 'marketing' && m.cadence === 'weekly' && D.MARKETING_IDS.includes(m.id));
    let filled = false;
    for (const m of metrics) if (applyCalculatedField(m, defaults.metrics?.[m.id], defaults)) filled = true;
    if (filled) markDirty();
    const blocked = metrics.filter(m => defaults.metrics?.[m.id]?.blocked), available = metrics.filter(m => defaults.metrics?.[m.id] && !defaults.metrics[m.id].blocked);
    const stamp = new Date(defaults.calculatedAt).toLocaleString('en-US', { timeZone: D.TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('#marketing-status').innerHTML = `<p>${defaults.source === 'WelcomeHome' ? 'WelcomeHome' : 'Sample records'} calculated ${esc(stamp)} ET for this Sunday–Saturday week.</p>${available.length ? `<p>Available defaults: ${available.map(m => esc(m.name)).join(', ')}.</p>` : ''}${blocked.length ? `<ul class="scheduling-review-list">${blocked.map(m => `<li><strong>${esc(m.name)}:</strong> ${esc(defaults.metrics[m.id].reasons.join(' '))}</li>`).join('')}</ul>` : ''}<p>Saved values, entered zeroes and edits are preserved. Review and save to update the KPI cards.</p>`;
  } catch (error) { if (matches()) $('#marketing-status').textContent = error.message + ' Existing values are unchanged; manual entry remains available.'; }
  finally { if (matches() && button?.isConnected) button.disabled = false; }
}
function currentSourceRows() {
  return $$('.source-rows[data-metric="' + D.hiringFieldIds(state.cadence).sources + '"] .source-row').map(row => ({ name: $('[data-source="name"]', row).value, count: $('[data-source="count"]', row).value }));
}
function hiringHint(defaults) {
  const c = defaults?.hiring, form = $('#entry-form');
  if (!c || !form?.elements) return;
  const fields = D.hiringFieldIds(state.cadence), targets = [fields.hired, fields.sources].map(id => [id, $('#hiring-info-' + id)]);
  for (const [id, target] of targets) {
    if (!target) continue;
    if (c.blocked) { target.innerHTML = `<span class="retention-warning">${esc(c.reasons.join(' '))} Enter verified counts manually or correct AxisCare and refresh.</span>`; continue; }
    const countInput = form.elements.namedItem(fields.hired + '__value');
    const rows = currentSourceRows(), nonblank = rows.filter(row => D.normalizeSourceName(row.name) || row.count !== '');
    const validSources = nonblank.every(row => D.normalizeSourceName(row.name) && row.count !== '' && Number.isFinite(Number(row.count)));
    const sourceMatches = validSources && (nonblank.length > 0 || sourceEntryState.reportedEmpty) && D.sourceListsMatch(nonblank.map(row => ({ name: row.name, count: Number(row.count) })), c.sources);
    const countMatches = countInput && countInput.value !== '' && Number(countInput.value) === c.totalHired;
    const matches = id === fields.hired ? countMatches : sourceMatches;
    const missing = c.issues.missingReferralSources, typeOnly = c.issues.typeOnlySources;
    const discrepancy = countInput && countInput.value !== '' && Number(countInput.value) !== c.totalHired;
    target.innerHTML = `<span><strong>${defaults.source === 'AxisCare' ? 'AxisCare' : 'Sample records'}: ${c.totalHired} hires${id === fields.sources ? ` across ${c.sourceCount} referral sources` : ''}</strong><small>${matches ? 'Matches the calculated default. Entries remain editable.' : 'Your saved or entered values are preserved.'}${missing ? ` ${missing} hire(s) have no source and are counted under Not recorded.` : ''}${typeOnly ? ` ${typeOnly} hire(s) use the referral type because the source name is blank.` : ''}</small>${discrepancy && id === fields.sources ? '<small class="retention-warning">The entered hire total differs from AxisCare. Reconcile hires and source counts before saving.</small>' : ''}</span>${!matches ? `<button type="button" class="text-button" data-action="use-hiring" data-value="${id}">Use calculated value</button>` : ''}`;
  }
}
function applyHiringDefaults(defaults, explicitField = null) {
  const c = defaults?.hiring, form = $('#entry-form');
  if (!c || c.blocked || !form?.elements || state.busy) return false;
  const fields = D.hiringFieldIds(state.cadence), metrics = state.data.config.metrics.filter(m => m.active && m.roleId === 'recruiting' && m.cadence === state.cadence);
  let filled = false;
  const countInput = form.elements.namedItem(fields.hired + '__value');
  if (metrics.some(m => m.id === fields.hired && m.kind === 'number') && countInput && (explicitField === fields.hired || (!explicitField && !retentionTouched.has(fields.hired) && countInput.value === ''))) {
    countInput.value = c.totalHired; if (explicitField) retentionTouched.add(fields.hired); filled = true;
  }
  const container = $('.source-rows[data-metric="' + fields.sources + '"]');
  const patch = explicitField === fields.sources ? { sources: c.sources } : !explicitField ? D.sourceOfHirePrefill(currentSourceRows(), retentionTouched.has(fields.sources), c, sourceEntryState.saved) : null;
  if (metrics.some(m => m.id === fields.sources && m.kind === 'sources') && container && patch) {
    container.innerHTML = patch.sources.length ? patch.sources.map(sourceRow).join('') : '<p class="field-description">No caregivers were hired in this period. The reported source total is zero.</p>';
    sourceEntryState.reportedEmpty = patch.sources.length === 0;
    if (explicitField) retentionTouched.add(fields.sources); filled = true;
  }
  hiringHint(defaults);
  return filled;
}
function retentionContextMatches(epoch, start, cadence) { return state.tab === 'entry' && state.entryRole === 'recruiting' && state.cadence === cadence && state.entryStart === start && entryEpoch === epoch; }
function retentionHint(id, defaults) {
  const target = $('#retention-info-' + id), form = $('#entry-form'), c = defaults?.metrics?.[id];
  if (!target || !c || !form?.elements) return;
  if (c.blocked) { target.innerHTML = '<span class="retention-warning">Calculation needs corrected employment dates. Enter verified counts manually or correct the AxisCare records.</span>'; return; }
  const n = form.elements.namedItem(id + '__numerator'), d = form.elements.namedItem(id + '__denominator');
  if (!n || !d) return;
  const matches = n.value !== '' && d.value !== '' && Number(n.value) === c.numerator && Number(d.value) === c.denominator;
  const value = c.denominator === 0 ? 'N/A · no eligible caregivers' : `${D.format(c.rate, 'percent')} · ${c.numerator} / ${c.denominator}`;
  target.innerHTML = `<span><strong>${defaults.source === 'AxisCare' ? 'AxisCare' : 'Sample calculation'}: ${value}</strong><small>${matches ? 'Matches calculated default. Counts remain editable.' : 'Your saved or entered counts are preserved.'}</small></span>${!matches ? `<button type="button" class="text-button" data-action="use-retention" data-value="${id}">Use calculated value</button>` : ''}`;
}
async function loadRetentionDefaults({ refresh = false } = {}) {
  if (state.tab !== 'entry' || state.entryRole !== 'recruiting') return;
  const epoch = entryEpoch, start = state.entryStart, cadence = state.cadence, month = start.slice(0, 7), memoKey = recruitingMemoKey();
  const button = $('#refresh-retention'); if (button) button.disabled = true;
  try {
    let defaults = !refresh ? retentionCache.get(memoKey) : null;
    if (defaults && Date.now() - Date.parse(defaults.calculatedAt) >= 6 * 60 * 60 * 1000) defaults = null;
    if (!defaults) {
      const params = cadence === 'weekly' ? { cadence, start, end: D.periodEnd(start, cadence) } : { month };
      const route = cadence === 'weekly' ? 'hiring' : 'retention';
      defaults = state.demo ? { ...(cadence === 'weekly' ? D.calculateWeeklyHiringDefaults(D.demoCaregivers(), start) : D.calculateRecruitingDefaults(D.demoCaregivers(), month)), configured: true, source: 'Sample calculation', calculatedAt: new Date().toISOString() } : await api(refresh ? route : route + '?' + new URLSearchParams(params), refresh ? 'POST' : 'GET', refresh ? params : undefined);
    }
    if (!retentionContextMatches(epoch, start, cadence)) return;
    if (!defaults.configured) { $('#retention-status').textContent = 'AxisCare is not connected. Enter counts manually; your administrator can connect it using the deployment guide.'; return; }
    retentionCache.set(memoKey, defaults);
    const form = $('#entry-form'); let filled = false;
    for (const m of state.data.config.metrics.filter(m => cadence === 'monthly' && m.active && isRetentionMetric(m))) {
      const n = form?.elements?.namedItem(m.id + '__numerator'), d = form?.elements?.namedItem(m.id + '__denominator');
      if (!n || !d) continue;
      const c = defaults.metrics[m.id], patch = D.retentionPrefill({ numerator: n.value, denominator: d.value }, retentionTouched.has(m.id) || state.busy, c);
      if (patch) { n.value = patch.numerator; d.value = patch.denominator; $('#result-' + m.id).textContent = patch.denominator ? D.format(c.rate, 'percent') : 'N/A'; filled = true; }
      retentionHint(m.id, defaults);
    }
    if (applyHiringDefaults(defaults)) filled = true;
    const timeMetric = state.data.config.metrics.find(m => m.active && m.roleId === 'recruiting' && m.id === D.timeToHireId(cadence));
    if (timeMetric && applyCalculatedField(timeMetric, defaults.timeToHire, defaults)) filled = true;
    hiringHint(defaults);
    if (filled) markDirty();
    const blocked = Object.values(defaults.metrics ?? {}).some(c => c.blocked) || defaults.hiring?.blocked || defaults.timeToHire?.blocked;
    const stamp = new Date(defaults.calculatedAt).toLocaleString('en-US', { timeZone: D.TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    $('#retention-status').textContent = blocked ? 'Some defaults need corrected hire, interview, start, or termination dates. Affected fields remain unchanged; review the warnings below.' : `${state.demo ? 'Sample records' : 'AxisCare'} calculated ${stamp} ET. Blank, untouched fields are filled. Review and save the report to update saved KPI cards. The source chart reads AxisCare directly.`;
    if (blocked) {
      const issues = defaults.issues ?? defaults.hiring?.issues ?? {};
      $('#retention-status').textContent += ` Missing hire dates: ${issues.missingHireDates}; invalid hire dates: ${issues.invalidHireDates}; invalid termination dates: ${issues.invalidTerminationDates ?? 0}; terminated records without a date: ${issues.terminatedWithoutDate ?? 0}.`;
    }
  } catch (e) { if (retentionContextMatches(epoch, start, cadence)) $('#retention-status').textContent = `${e.message} Existing values are unchanged; manual entry remains available.`; }
  finally { if (retentionContextMatches(epoch, start, cadence) && button?.isConnected) button.disabled = false; }
}
function calculatedFieldHint(m, calculation, defaults) {
  const target = $('#calculated-info-' + m.id), form = $('#entry-form');
  if (!target || !calculation || !form?.elements) return;
  if (calculation.blocked) { target.innerHTML = `<span class="retention-warning">${esc(calculation.reasons.join(' '))} Enter verified values manually or correct AxisCare and refresh.</span>`; return; }
  const suffixes = m.kind === 'ratio' ? ['numerator', 'denominator'] : ['value'];
  const matches = suffixes.every(key => { const input = form.elements.namedItem(m.id + '__' + key); return input && input.value !== '' && Number(input.value) === calculation[key]; });
  const eligibilityNote = m.kind === 'ratio' ? ' Excludes hires without a start date and current class DNR.' + (calculation.excludedWithoutStartDate != null ? ' Excluded: ' + D.format(calculation.excludedWithoutStartDate) + ' without a start date; ' + D.format(calculation.excludedDnr) + ' DNR.' : '') : '';
  const value = m.kind === 'ratio' ? calculation.denominator ? `${D.format(calculation.numerator / calculation.denominator, m.unit)} days · ${calculation.numerator} days / ${calculation.denominator} hires` : 'N/A · no eligible caregivers with a start date' : D.format(calculation.value, m.unit) + (m.unit === 'hours' ? ' scheduled hours' : m.roleId === 'marketing' ? ' records' : ' people');
  target.innerHTML = `<span><strong>${['AxisCare', 'WelcomeHome'].includes(defaults.source) ? defaults.source : 'Sample records'}: ${value}</strong><small>${m.kind === 'ratio' ? 'Interview-to-start calendar days for eligible hires in this period. ' : ''}${matches ? 'Matches the calculated default.' : 'Saved and manually entered values are preserved.'}${esc(eligibilityNote)}</small></span>${!matches ? `<button type="button" class="text-button" data-action="use-calculated" data-value="${m.id}">Use calculated value</button>` : ''}`;
}
function applyCalculatedField(m, calculation, defaults, explicit = false) {
  if (!calculation || !m.active) return false;
  const form = $('#entry-form'), ratio = m.kind === 'ratio', suffixes = ratio ? ['numerator', 'denominator'] : ['value'];
  const inputs = suffixes.map(key => form?.elements?.namedItem(m.id + '__' + key));
  let filled = false;
  if (!state.busy && !calculation.blocked && inputs.every(Boolean) && (explicit || (!retentionTouched.has(m.id) && inputs.every(input => input.value === '')))) {
    inputs.forEach((input, i) => input.value = calculation[suffixes[i]]);
    if (ratio) $('#result-' + m.id).textContent = calculation.denominator ? D.format(calculation.numerator / calculation.denominator, m.unit) : 'N/A';
    if (explicit) retentionTouched.add(m.id);
    filled = true;
  }
  calculatedFieldHint(m, calculation, defaults);
  return filled;
}
function updateDynamicGoals() {
  if (state.tab !== 'entry' || state.entryRole !== 'scheduling') return;
  const form = $('#entry-form'), old = state.data.entries[D.entryKey(state.entryRole, state.cadence, state.entryStart)], values = {};
  for (const id of ['census', 'billable']) {
    const value = form?.elements?.namedItem(id + '__value')?.value;
    if (value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0) values[id] = { value: Number(value) };
  }
  for (const m of state.data.config.metrics.filter(m => m.roleId === 'scheduling' && m.cadence === state.cadence && m.goal.dynamic)) {
    const label = $('#field-goal-' + m.id);
    if (label) label.textContent = 'Goal: ' + D.goalLabel(D.resolvedGoal(m, { goals: old?.goals, values }), m.unit);
  }
}
function scheduleComparisonView(comparison) {
  if (!comparison) return '';
  if (!comparison.available) return `<p>Visit-scope comparison needs valid scheduled dates for ${D.format(comparison.invalidRecords)} record(s).</p>`;
  const rows = [['Visits overlapping this week', comparison.overlappingVisits, 'count'], ['Visits starting this week', comparison.startingVisits, 'count'], ['Carry-in visits from the previous week', comparison.carryInVisits, 'count'], ['Starting visits extending into next week', comparison.carryOutVisits, 'count'], ['Scheduled hours inside week boundaries', comparison.clippedScheduledHours, 'hours'], ['Full scheduled hours for visits starting this week', comparison.startingScheduledHours, 'hours'], ['Rounded visit-duration hours for starting visits', comparison.startingRoundedHours, 'hours']];
  return `<details class="schedule-comparison"><summary>Compare with the AxisCare readout</summary><dl>${rows.map(([label, value, unit]) => `<div><dt>${label}</dt><dd>${D.format(value, unit)}${unit === 'hours' && value != null ? ' hrs' : ''}</dd></div>`).join('')}</dl><p>Billable and payroll defaults use full scheduled hours for visits starting this week. Carry-in visits only contribute to people counts. Rounded durations are a separate comparison; eligibility settings still determine which hours qualify.${comparison.missingRoundedRecords ? ` Rounded duration is unavailable for ${D.format(comparison.missingRoundedRecords)} starting visit(s).` : ''}</p></details>`;
}
function schedulingStatus(defaults, metrics) {
  const stamp = new Date(defaults.calculatedAt).toLocaleString('en-US', { timeZone: D.TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const blocked = metrics.filter(m => defaults.metrics?.[m.id]?.blocked), available = metrics.filter(m => defaults.metrics?.[m.id] && !defaults.metrics[m.id].blocked);
  const lookup = defaults.scheduleLookup;
  const classFilter = defaults.caregiverClassFilter;
  const standalone = defaults.standaloneEligibility, visitReads = defaults.visitSettingsLookup;
  const standaloneNote = standalone?.visits ? `<p>${D.format(standalone.visits)} starting visits have no usable parent schedule (reference 0). Explicit billing eligibility: ${D.format(standalone.billingFlagsAvailable)} of ${D.format(standalone.visits)} visits. Explicit payroll eligibility: ${D.format(standalone.payrollFlagsAvailable)} of ${D.format(standalone.assignedVisits)} assigned visits.${visitReads?.requested ? ` Individual visit details returned: ${D.format(visitReads.returned)} of ${D.format(visitReads.requested)}.` : ''}</p>` : '';
  const hourNote = defaults.hourVisits == null ? '' : '<p>Hour totals use ' + D.format(defaults.hourVisits) + ' visits starting this week. Each full shift belongs to its start week, including hours after Saturday midnight.</p>';
  const classNote = metrics.some(m => m.id === 'active-caregivers') && classFilter?.code === 'DNR' ? `<p>${classFilter.verified ? 'DNR class filter: ' + D.format(classFilter.excluded) + ' scheduled caregiver(s) excluded from the active count.' : 'DNR class membership could not be verified; review the active-caregiver field.'}</p>` : '';
  return `<p>${defaults.source === 'AxisCare' ? 'AxisCare' : 'Sample records'} calculated ${esc(stamp)} ET from ${D.format(defaults.includedVisits)} visits overlapping this reporting week.${lookup ? ` Found ${D.format(lookup.found)} of ${D.format(lookup.requested)} referenced schedules.` : ''}</p>${blocked.length ? `<p class="retention-warning"><strong>Needs review: ${blocked.map(m => esc(m.name)).join(', ')}.</strong></p><ul class="scheduling-review-list">${blocked.map(m => { const c = defaults.metrics[m.id]; return `<li><strong>${esc(m.name)}${c.reviewVisitCount ? ` · ${D.format(c.reviewVisitCount)} visit record${c.reviewVisitCount === 1 ? '' : 's'}` : ''}:</strong> ${esc(c.reasons?.join(' ') || 'A complete calculated default is unavailable.')}</li>`; }).join('')}</ul>` : '<p>Blank, untouched fields have been filled where a default is available.</p>'}${available.length ? `<p>Available calculated defaults: ${available.map(m => esc(m.name)).join(', ')}.</p>` : ''}${hourNote}${standaloneNote}${classNote}${scheduleComparisonView(defaults.comparison)}<p>${blocked.length ? 'Affected fields keep your saved or entered values. Enter verified values manually for any fields that remain unavailable. ' : ''}Review and save to update your KPI cards.</p>`;
}
async function loadSchedulingDefaults({ refresh = false } = {}) {
  if (state.tab !== 'entry' || state.entryRole !== 'scheduling' || state.cadence !== 'weekly') return;
  const request = ++schedulingRequest, epoch = entryEpoch, start = state.entryStart, memo = `${state.demo ? 'demo' : 'live'}/${start}`;
  const matches = () => request === schedulingRequest && state.tab === 'entry' && state.entryRole === 'scheduling' && state.cadence === 'weekly' && state.entryStart === start && entryEpoch === epoch;
  const button = $('#refresh-scheduling'); if (button) button.disabled = true;
  try {
    let defaults = !refresh ? schedulingCache.get(memo) : null;
    if (defaults && Date.now() - Date.parse(defaults.calculatedAt) >= 6 * 60 * 60 * 1000) defaults = null;
    if (!defaults) defaults = state.demo ? { ...D.demoSchedulingDefaults(start), configured: true, source: 'Sample records', calculatedAt: new Date().toISOString() } : await api(refresh ? 'scheduling' : 'scheduling?' + new URLSearchParams({ start }), refresh ? 'POST' : 'GET', refresh ? { start } : undefined);
    if (!matches()) return;
    if (!defaults.configured) { $('#scheduling-status').textContent = defaults.message; const overtime = $('#overtime-estimate-status'); if (overtime) overtime.textContent = defaults.message; return; }
    schedulingCache.set(memo, defaults);
    let filled = false;
    const metrics = state.data.config.metrics.filter(m => m.active && m.roleId === 'scheduling' && m.cadence === 'weekly' && D.SCHEDULING_IDS.includes(m.id) && m.kind === 'number');
    for (const m of metrics) if (applyCalculatedField(m, defaults.metrics[m.id], defaults)) filled = true;
    if (applyOvertimeEstimate(defaults)) filled = true;
    updateDynamicGoals();
    if (filled) markDirty();
    $('#scheduling-status').innerHTML = schedulingStatus(defaults, metrics);
  } catch (error) { if (matches()) { const message = error.message + ' Existing values are unchanged; manual entry remains available.'; $('#scheduling-status').textContent = message; const overtime = $('#overtime-estimate-status'); if (overtime) overtime.textContent = message; } }
  finally { if (matches() && button?.isConnected) button.disabled = false; }
}
function entryView() {
  entryEpoch++; retentionTouched = new Set();
  const { config, entries } = state.data, role = config.roles.find(r => r.id === state.entryRole), key = D.entryKey(role.id, state.cadence, state.entryStart), existing = entries[key];
  overtimeBasis = existing?.overtimeBasis || 'entered-report-totals';
  const fields = D.hiringFieldIds(state.cadence);
  sourceEntryState = { saved: existing?.values[fields.sources] != null, reportedEmpty: existing?.values[fields.sources]?.sources?.length === 0 };
  const metrics = config.metrics.filter(m => m.active && m.roleId === role.id && m.cadence === state.cadence);
  $('#main').innerHTML = `<div class="page-heading"><div><p class="eyebrow">SMALL INPUTS. MEANINGFUL PROGRESS.</p><h1>Make your work <span>count.</span></h1><p class="subtitle">One report at a time. A stronger picture of care.</p></div><span class="badge ${state.demo ? 'amber' : 'green'}">${state.demo ? 'Sample data' : 'Shared with your team'}</span></div>${roleTabs(state.entryRole, 'entry-role')}<div class="entry-layout"><section class="panel entry-panel"><div class="report-toolbar"><div class="segmented" role="group" aria-label="Reporting cadence"><button data-action="cadence" data-value="weekly" class="${state.cadence === 'weekly' ? 'selected' : ''}">Weekly</button><button data-action="cadence" data-value="monthly" class="${state.cadence === 'monthly' ? 'selected' : ''}">Monthly</button></div><label class="period-picker">${state.cadence === 'weekly' ? 'Week starting Sunday' : 'Reporting month'}<input id="entry-period" type="${state.cadence === 'weekly' ? 'date' : 'month'}" value="${state.cadence === 'weekly' ? state.entryStart : state.entryStart.slice(0, 7)}" max="${state.cadence === 'weekly' ? D.addDays(D.weekStart(D.today()), -7) : D.shiftMonth(D.today(), -1).slice(0, 7)}" min="${state.cadence === 'weekly' ? '2020-01-05' : '2020-01'}"/></label></div><div class="report-title"><h2>${state.cadence === 'weekly' ? D.shortDate(state.entryStart) + ' – ' + D.longDate(D.periodEnd(state.entryStart, state.cadence)) : D.monthLabel(state.entryStart)}</h2><p>Due ${D.longDate(D.dueDate(state.entryStart, state.cadence))} <span>·</span> ${existing ? 'Previously saved · edit to update' : 'Ready for your first entry'}</p></div>${retentionPanel()}${schedulingPanel()}${terminationPanel()}${marketingPanel()}<form id="entry-form" novalidate><div class="entry-fields">${metrics.map(m => entryField(m, existing?.values[m.id], existing)).join('') || '<div class="empty-state">No KPIs use this cadence for this role. Choose the other cadence or add one in Administration.</div>'}</div>${metrics.length ? `<label class="notes-label" for="notes">Context & notes <span>Optional · team-level information only</span></label><textarea id="notes" name="notes" rows="3" maxlength="2000" placeholder="What helped? What needs attention? Please keep client and caregiver names out of these notes.">${esc(existing?.notes)}</textarea><div class="save-footer"><div><span id="draft-state">${existing ? 'Saved report' : 'No changes yet'}</span><small>Blank = not reported. Enter 0 for a true zero.</small></div><button class="button primary" type="submit">${icon('check')}Save ${state.cadence === 'weekly' ? 'weekly' : 'monthly'} report</button></div><p id="entry-error" class="form-error" role="alert"></p>` : ''}</form></section><aside class="entry-aside"><div class="panel reporting-guide"><div class="guide-glyph">${icon('calendar')}</div><p class="eyebrow">A RHYTHM THAT WORKS</p><h3>Know your reporting dates.</h3><div class="guide-row"><span>01</span><div><strong>Weekly check-in</strong><p>Sunday through Saturday. Enter on the following Monday.</p></div></div><div class="guide-row"><span>02</span><div><strong>Monthly reflection</strong><p>Enter the prior calendar month on the first Monday of the new month.</p></div></div><div class="guide-note">${icon('clock')} All reporting uses Eastern Time.</div></div><div class="panel due-panel"><h3>Latest reports due</h3>${['weekly', 'monthly'].map(c => { const start = D.latestDue(c), record = entries[D.entryKey(role.id, c, start)], relevant = config.metrics.filter(m => m.active && m.roleId === role.id && m.cadence === c), filled = relevant.filter(m => D.numeric(m, record?.values[m.id]) != null).length; return `<button class="due-item" data-action="due" data-value="${c}" ${!relevant.length ? 'disabled' : ''}><div><strong>${c === 'weekly' ? 'Weekly' : 'Monthly'} <span>${filled}/${relevant.length}</span></strong><small>${c === 'weekly' ? D.shortDate(start) + ' – ' + D.shortDate(D.periodEnd(start, c)) : D.monthLabel(start)}</small></div><span class="due-state ${filled === relevant.length && relevant.length ? 'done' : ''}">${icon(filled === relevant.length && relevant.length ? 'check' : 'arrow')}</span></button>`; }).join('')}</div>${entryWeeklyAverages()}<p class="aside-note">Saving updates this role and period. Existing reports keep their original goal snapshots, even when you adjust future goals.</p></aside></div>`;
  updateDynamicGoals();
  void loadRetentionDefaults();
  void loadSchedulingDefaults();
  void loadTerminationDefaults();
  updateOvertimePreview();
  void loadMarketingDefaults();
}
function entryField(m, cell, existing) {
  const g = D.resolvedGoal(m, existing), rate = m.unit === 'percent';
  let control;
  if (m.kind === 'ratio') control = `<div class="ratio-inputs"><label>${esc(m.numeratorLabel || 'Total amount')}<input inputmode="decimal" type="number" min="0" max="10000000" step="${rate ? '1' : 'any'}" name="${m.id}__numerator" value="${cell?.numerator ?? ''}" placeholder="—"/></label><span class="ratio-slash">/</span><label>${esc(m.denominatorLabel || 'Number of observations')}<input inputmode="decimal" type="number" min="0" max="10000000" step="${rate ? '1' : 'any'}" name="${m.id}__denominator" value="${cell?.denominator ?? ''}" placeholder="—"/></label><output class="ratio-result" id="result-${m.id}">${D.format(D.numeric(m, cell), m.unit)}</output></div>`;
  else if (m.kind === 'sources') control = `<div class="source-rows" data-metric="${m.id}">${(cell?.sources?.length ? cell.sources : [{ name: '', count: '' }]).map(row => sourceRow(row)).join('')}</div><button type="button" class="text-button" data-action="add-source" data-value="${m.id}">${icon('plus')}Add recruitment channel</button>`;
  else control = `<div class="number-input"><input aria-label="${esc(m.name)}" inputmode="decimal" type="number" min="0" max="10000000" step="${m.unit === 'count' ? '1' : 'any'}" name="${m.id}__value" value="${cell?.value ?? ''}" placeholder="—"/><span>${m.unit === 'hours' ? 'hours' : m.unit === 'days' ? 'days' : 'total'}</span></div>`;
  return `<div class="entry-field" data-kpi="${m.id}"><div class="field-heading"><label>${esc(m.name)}</label><span class="field-goal" id="field-goal-${m.id}">${m.goal.dynamic === 'billable' ? 'Max: ' : 'Goal: '}${D.goalLabel(m.goal.dynamic ? m.goal : g, m.unit)}</span></div>${m.description ? `<p class="field-description">${esc(m.description)}</p>` : ''}${control}${m.id === 'overtime' && m.roleId === 'scheduling' && m.cadence === 'weekly' ? overtimeCalculator(existing) : ''}${isTimeToHireMetric(m) || (m.roleId === 'marketing' && m.cadence === 'weekly' && D.MARKETING_IDS.includes(m.id)) || (m.roleId === 'scheduling' && m.cadence === 'weekly' && [...D.SCHEDULING_IDS, 'terminations'].includes(m.id)) ? `<div class="retention-info" id="calculated-info-${m.id}"></div>` : ''}${isRetentionMetric(m) ? `<div class="retention-info" id="retention-info-${m.id}"></div>` : ''}${m.roleId === 'recruiting' && Object.values(D.hiringFieldIds(m.cadence)).includes(m.id) ? `<div class="retention-info" id="hiring-info-${m.id}"></div>` : ''}</div>`;
}
function sourceRow(row) { return `<div class="source-row"><input type="text" maxlength="${D.MAX_SOURCE_NAME_LENGTH}" aria-label="Recruitment channel" placeholder="e.g. Indeed, Employee referral" data-source="name" value="${esc(row.name)}"/><input type="number" inputmode="numeric" min="0" max="10000000" step="1" aria-label="Hires from this channel" placeholder="Hires" data-source="count" value="${esc(row.count)}"/><button type="button" class="icon-button" data-action="remove-source" aria-label="Remove channel">${icon('close')}</button></div>`; }
function markDirty() { state.dirty = true; const el = $('#draft-state'); if (el) { el.textContent = 'Unsaved changes'; el.classList.add('unsaved'); } }
function getEntryDraft() {
  const old = state.data.entries[D.entryKey(state.entryRole, state.cadence, state.entryStart)], values = { ...(old?.values ?? {}) }, form = $('#entry-form');
  const metrics = state.data.config.metrics.filter(m => m.active && m.roleId === state.entryRole && m.cadence === state.cadence);
  for (const m of metrics) {
    const get = suffix => form.elements.namedItem(m.id + '__' + suffix)?.value.trim() ?? '';
    if (m.kind === 'sources') {
      const rows = $$('.source-rows[data-metric="' + m.id + '"] .source-row').map(row => ({ name: $('[data-source="name"]', row).value.trim(), raw: $('[data-source="count"]', row).value }));
      if (rows.some(r => (r.name && r.raw === '') || (!r.name && r.raw !== ''))) throw Error(`${m.name}: enter both the channel name and number of hires, or leave both blank.`);
      const sources = rows.filter(r => r.name).map(r => ({ name: r.name, count: Number(r.raw) }));
      if (sources.length || (m.id === D.hiringFieldIds(state.cadence).sources && sourceEntryState.reportedEmpty)) values[m.id] = { sources }; else delete values[m.id];
    } else if (m.kind === 'ratio') {
      const n = get('numerator'), d = get('denominator');
      if ((n === '') !== (d === '')) throw Error(`${m.name}: enter both values, or leave both blank.`);
      if (n !== '') values[m.id] = { numerator: Number(n), denominator: Number(d) }; else delete values[m.id];
    } else { const value = get('value'); if (value !== '') values[m.id] = { value: Number(value) }; else delete values[m.id]; }
  }
  const entry = { roleId: state.entryRole, cadence: state.cadence, start: state.entryStart, values, notes: form.elements.notes?.value ?? '' };
  if (state.entryRole === 'scheduling' && state.cadence === 'weekly') {
    const inputs = readOvertimeInputs();
    if (inputs) { entry.overtimeInputs = inputs; entry.overtimeBasis = overtimeBasis; }
    else if (inputs === undefined && old?.overtimeInputs) { entry.overtimeInputs = structuredClone(old.overtimeInputs); if (old.overtimeBasis) entry.overtimeBasis = old.overtimeBasis; }
  }
  return entry;
}
async function saveEntry(form) {
  if (state.busy) return;
  const button = $('button[type="submit"]', form); state.busy = true; button.disabled = true; button.textContent = 'Saving…'; $('#entry-error').textContent = '';
  try {
    if (!form.reportValidity()) throw Error('Please check the highlighted field.');
    const entry = getEntryDraft(), key = D.entryKey(entry.roleId, entry.cadence, entry.start), old = state.data.entries[key];
    D.validateEntry(entry, state.data.config);
    let saved;
    if (state.demo) {
      const current = demoRead();
      if ((current.entries[key]?.revision ?? null) !== (old?.revision ?? null)) throw Error('This demo report changed in another tab. Copy your draft, then refresh.');
      const goals = { ...(old?.goals ?? {}) };
      for (const m of current.config.metrics.filter(m => m.roleId === entry.roleId && m.cadence === entry.cadence)) if (!(m.id in goals)) goals[m.id] = structuredClone(m.goal);
      saved = { ...entry, goals, updatedAt: new Date().toISOString(), revision: crypto.randomUUID(), retentionSources: entry.roleId === 'marketing' ? D.marketingSources(entry.values, marketingCache.get(marketingMemoKey())) : entry.roleId === 'scheduling' ? { ...D.schedulingSources(entry.values, schedulingCache.get('demo/' + entry.start)), ...D.terminationSources(entry.values, terminationCache.get('demo/' + entry.start)), ...D.overtimeSources(entry.values, entry.overtimeInputs, undefined, schedulingCache.get('demo/' + entry.start), entry.overtimeBasis) } : D.retentionSources(entry.values, retentionCache.get(recruitingMemoKey())) };
      current.entries[key] = saved; demoWrite(current); state.data = current;
    } else saved = (await api('entry', 'PUT', { entry, revision: old?.revision ?? null, configRevision: state.data.configRevision })).entry;
    state.data.entries[key] = saved; state.dirty = false; entryView(); toast('Report saved. Your dashboard is up to date.');
  } catch (e) { $('#entry-error').textContent = e.message; toast(e.message, true); } finally { state.busy = false; if (button.isConnected) { button.disabled = false; button.innerHTML = `${icon('check')}Save report`; } }
}
function integrationPanel() {
  const configured = state.demo || state.data.integrations?.axisCareRetention;
  return `<section class="panel integration-panel">${icon('refresh')}<div><h3>AxisCare recruiting calculations</h3><p>${state.demo ? 'The demo calculates retention from fictional hire and termination records.' : configured ? 'The server connection is configured. Open a weekly Recruiting report for hires and referral sources, or a monthly report for hiring and retention defaults.' : 'Connect your agency using server-only Netlify variables: <code>AXISCARE_SITE_NUMBER</code> and <code>AXISCARE_API_TOKEN</code>, with Caregivers Read permission. Redeploy after setting them.'}</p><p>Includes weekly and monthly interview-to-start averages, hires and referral sources, plus monthly workforce retention and 30-, 60-, 90-, 180-day and one-year milestones. Inactive status is ignored. Weekly Scheduling defaults use Visits Read and Schedules Read permissions for scheduled hours and unique people counts. Saved reports stay unchanged until you review and save an update.</p></div><span class="badge ${configured ? 'green' : 'amber'}">${state.demo ? 'Sample records' : configured ? 'Configured' : 'Not connected'}</span></section>`;
}
function welcomeHomeSettingsForm(settings = state.data.config.welcomeHome) {
  const choices = (name, rows, selected) => {
    const options = new Map((rows || []).map(row => [row.id, row.name]));
    for (const id of selected) if (!options.has(id)) options.set(id, 'ID ' + id);
    return [...options].map(([id, label]) => `<label class="wh-check"><input type="checkbox" name="${name}" value="${id}" ${selected.includes(id) ? 'checked' : ''}/><span>${esc(label)} <small>#${id}</small></span></label>`).join('') || '<p class="muted">Load choices to select records from your account.</p>';
  };
  return `<form id="welcomehome-settings"><div class="wh-grid"><fieldset><legend>Agency communities</legend><p>Select only your agency’s locations. No selection keeps defaults unavailable.</p><div class="wh-choices">${choices('communityIds', welcomeHomeOptions?.communities, settings.communityIds)}</div></fieldset><fieldset><legend>Interaction activity types</legend><p>No selection counts all completed activities. Select types to narrow the interaction count.</p><div class="wh-choices">${choices('interactionTypeIds', welcomeHomeOptions?.activityTypes, settings.interactionTypeIds)}</div></fieldset><fieldset><legend>Assessment activity types</legend><p>No selection detects one exact “Assessment” type automatically. Completion date determines the reporting week.</p><div class="wh-choices">${choices('assessmentTypeIds', welcomeHomeOptions?.activityTypes, settings.assessmentTypeIds)}</div></fieldset></div><label for="welcomehome-sale-column">Verified retained Sale-date export column <span class="muted">Optional</span></label><input id="welcomehome-sale-column" name="saleDateColumn" type="text" maxlength="80" value="${esc(settings.saleDateColumn)}" placeholder="e.g. sale_entered_at"/><p class="wh-note">Use a date that records reaching Sale and remains available after later stage changes. Current stage, updated_at, status_changed_at and generic stage_changed_at cannot establish weekly sales. Leave blank to enter agreements manually.</p><div class="wh-actions"><button class="button primary" type="submit">Save WelcomeHome settings</button><button class="button outline" type="button" data-action="welcomehome-choices">${icon('refresh')}Load account choices</button></div><p id="welcomehome-error" class="form-error" role="alert"></p></form>`;
}
function welcomeHomeAdminPanel() {
  const configured = state.demo || state.data.integrations?.welcomeHome;
  return `<section class="panel wh-settings"><div class="panel-heading"><div><p class="eyebrow">MARKETING DATA</p><h2>WelcomeHome</h2></div><span class="badge ${configured ? 'green' : 'amber'}">${state.demo ? 'Sample records' : configured ? 'Token configured' : 'Not configured'}</span></div><p>${configured ? 'Choose your agency’s scope and activity definitions. Saved reports keep their values until you review and save them again.' : 'Add WELCOMEHOME_API_TOKEN in Netlify Functions scope and redeploy, then load your account choices. The token stays on the server.'}</p><div id="welcomehome-settings-body">${welcomeHomeSettingsForm()}</div></section>`;
}
function readWelcomeHomeForm() {
  const form = $('#welcomehome-settings');
  return { communityIds: $$('input[name="communityIds"]:checked', form).map(input => Number(input.value)), interactionTypeIds: $$('input[name="interactionTypeIds"]:checked', form).map(input => Number(input.value)), assessmentTypeIds: $$('input[name="assessmentTypeIds"]:checked', form).map(input => Number(input.value)), saleDateColumn: form.elements.saleDateColumn.value.trim() };
}
async function loadWelcomeHomeChoices(button) {
  const data = state.data, demo = state.demo;
  button.disabled = true;
  try {
    const options = state.demo ? { configured: true, communities: [{ id: 1, name: 'Sample community' }], activityTypes: [{ id: 1, name: 'Interaction' }, { id: 2, name: 'Assessment' }] } : await api('welcomehome/options');
    if (state.tab !== 'admin' || state.data !== data || state.demo !== demo) return;
    if (!options.configured) throw Error(options.message);
    const draft = readWelcomeHomeForm(); welcomeHomeOptions = options;
    $('#welcomehome-settings-body').innerHTML = welcomeHomeSettingsForm(draft);
  } catch (error) { if (state.tab === 'admin') $('#welcomehome-error').textContent = error.message; }
  finally { if (button.isConnected) button.disabled = false; }
}
async function saveWelcomeHome(form) {
  if (state.busy) return;
  state.busy = true; const button = $('button[type="submit"]', form); button.disabled = true;
  try {
    const settings = readWelcomeHomeForm(); D.validateWelcomeHomeSettings(settings);
    const config = structuredClone(state.data.config); config.welcomeHome = settings;
    await persistConfig(config); marketingCache.clear(); adminView(); toast('WelcomeHome settings saved. Refresh the weekly Marketer report to review defaults.');
  } catch (error) { $('#welcomehome-error').textContent = error.message; }
  finally { state.busy = false; if (button.isConnected) button.disabled = false; }
}
function adminView() {
  const { config, entries } = state.data;
  $('#main').innerHTML = `<div class="page-heading"><div><p class="eyebrow">SET THE DIRECTION</p><h1>Goals that <span>grow with you.</span></h1><p class="subtitle">Shape your scorecard. Keep your whole team moving together.</p></div><button class="button primary" data-action="add-metric">${icon('plus')}Add a KPI</button></div><div class="admin-overview">${config.roles.map(r => { const ms = config.metrics.filter(m => m.roleId === r.id && m.active), ss = ms.map(m => D.summary(m, entries, state.range)), rated = ss.filter(s => ['on-track', 'behind'].includes(s.state)), met = rated.filter(s => s.state === 'on-track').length; return `<button class="panel admin-role" data-action="role-jump" data-value="${r.id}" style="--role:${r.color}"><div class="role-heading-icon">${icon(r.icon)}</div><h3>${esc(r.short)}</h3><strong>${met}<small> / ${rated.length}</small></strong><span>reported goals met</span><div class="admin-role-footer">${ms.length} active KPIs ${icon('arrow')}</div></button>`; }).join('')}</div><div class="admin-context"><span>${D.longDate(state.range.start)} — ${D.longDate(state.range.end)}</span><button class="text-button" data-action="all-dashboards">View all role dashboards ${icon('arrow')}</button></div><div class="panel admin-info">${icon('info')}<p><strong>Your goals can evolve. History stays intact.</strong> Goal changes apply when a reporting period is first saved. Existing reports retain their original goals. Archive a KPI to stop tracking it without losing its data. To change a KPI’s cadence or calculation, create a new KPI.</p></div>${integrationPanel()}${welcomeHomeAdminPanel()}<section class="panel admin-table"><div class="panel-heading"><div><p class="eyebrow">YOUR TEAM’S SCORECARD</p><h2>KPIs & targets</h2></div><button class="button outline" data-action="backup">${icon('download')}Backup JSON</button></div><div class="table-wrap"><table><thead><tr><th>KPI / Role</th><th>Cadence</th><th>Goal</th><th>Tracking</th><th><span class="sr-only">Edit KPI</span></th></tr></thead><tbody>${config.roles.map(r => config.metrics.filter(m => m.roleId === r.id).map(m => `<tr class="${m.active ? '' : 'archived'}"><td><strong>${esc(m.name)}</strong><small class="cell-meta"><span class="role-dot" style="--role:${r.color}"></span>${esc(r.name)}</small></td><td><span class="cadence">${m.cadence === 'weekly' ? 'Weekly' : 'Monthly'}</span>${m.rollup ? `<small class="cell-meta">${m.rollup === 'year' ? 'Annual' : 'Quarterly'} rollup</small>` : ''}</td><td>${D.goalLabel(m.goal, m.unit)}${m.unit !== 'percent' && m.unit !== 'count' ? `<small class="cell-meta">${esc(m.unit)}</small>` : ''}</td><td><button class="switch ${m.active ? 'on' : ''}" role="switch" aria-checked="${m.active}" aria-label="Track ${esc(m.name)}" data-action="toggle-metric" data-value="${m.id}"><span></span></button></td><td><button class="icon-button" data-action="edit-metric" data-value="${m.id}" aria-label="Edit ${esc(m.name)}">${icon('edit')}</button></td></tr>`).join('')).join('')}</tbody></table></div></section><p class="aside-note">Use this workspace for aggregate operational metrics. Shared access gives everyone the same ability to enter reports and edit settings.</p>`;
}
const formatPresets = {
  count: { kind: 'number', unit: 'count', aggregation: 'sum' },
  hours: { kind: 'number', unit: 'hours', aggregation: 'sum' },
  percentage: { kind: 'ratio', unit: 'percent', aggregation: 'rate' },
  days: { kind: 'ratio', unit: 'days', aggregation: 'average' },
  contacts: { kind: 'ratio', unit: 'contacts/day', aggregation: 'average' },
  snapshot: { kind: 'number', unit: 'count', aggregation: 'latest' },
  sources: { kind: 'sources', unit: 'count', aggregation: 'sum' }
};
function editMetric(id = null) {
  const m = id ? state.data.config.metrics.find(m => m.id === id) : { id: 'kpi-' + crypto.randomUUID().slice(0, 12), roleId: 'marketing', name: '', cadence: 'weekly', kind: 'number', unit: 'count', aggregation: 'sum', active: true, goal: { min: null, max: null }, description: '' };
  state.editor = { metric: structuredClone(m), isNew: !id };
  const targetType = m.goal.dynamic === 'census' ? 'census-match' : m.goal.dynamic ? 'dynamic' : m.goal.stretch != null ? 'stretch' : m.goal.min != null && m.goal.max != null ? 'range' : m.goal.min != null ? 'min' : m.goal.max != null ? 'max' : 'none';
  const chosenFormat = Object.entries(formatPresets).find(([, f]) => f.kind === m.kind && f.unit === m.unit && f.aggregation === m.aggregation)?.[0] || 'count';
  openModal(`<p class="eyebrow">${id ? 'REFINE YOUR SCORECARD' : 'MAKE PROGRESS VISIBLE'}</p><h2 id="modal-title">${id ? 'Edit KPI & goal' : 'Add a KPI'}</h2><form id="metric-form"><label>KPI name<input name="name" value="${esc(m.name)}" required maxlength="100" placeholder="What will you measure?"/></label><div class="form-grid"><label>Role<select name="roleId" ${id ? 'disabled' : ''}>${state.data.config.roles.map(r => `<option value="${r.id}" ${m.roleId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label><label>Reporting cadence<select name="cadence" ${id ? 'disabled' : ''}><option value="weekly" ${m.cadence === 'weekly' ? 'selected' : ''}>Weekly</option><option value="monthly" ${m.cadence === 'monthly' ? 'selected' : ''}>Monthly</option></select></label></div><div class="form-grid"><label>Value format<select name="format" ${id ? 'disabled' : ''}>${[['count', 'Count · sum'], ['hours', 'Hours · sum'], ['percentage', 'Percentage · numerator / denominator'], ['days', 'Time to hire · days / hires'], ['contacts', 'Contacts · contacts / days'], ['snapshot', 'Count · latest snapshot'], ['sources', 'Recruitment channels · hires']].map(([value, label]) => `<option value="${value}" ${chosenFormat === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>Dashboard rollup<select name="rollup" ${id ? 'disabled' : ''}><option value="">Selected date range</option><option value="quarter" ${m.rollup === 'quarter' ? 'selected' : ''}>Quarter to date · monthly totals</option><option value="year" ${m.rollup === 'year' ? 'selected' : ''}>Year to date · monthly totals</option></select></label></div><label>Goal type<select name="targetType" id="target-type">${[['none', 'No goal yet'], ['min', 'At least (minimum)'], ['max', 'At most (maximum)'], ['range', 'Within a range'], ['stretch', 'Minimum with a stretch goal'], ...(m.id === 'active-caregivers' ? [['census-match', 'Equal same-week active client census']] : m.goal.dynamic ? [['dynamic', 'Billable hours minus offset']] : [])].map(([v, text]) => `<option value="${v}" ${targetType === v ? 'selected' : ''}>${text}</option>`).join('')}</select></label><div id="goal-fields" class="form-grid"><label id="min-label">Minimum<input name="min" type="number" min="0" step="any" value="${m.goal.min ?? ''}"/></label><label id="max-label"><span id="max-title">Maximum</span><input name="max" type="number" min="0" step="any" value="${m.goal.stretch ?? m.goal.max ?? ''}"/></label><label id="offset-label">Hours below billable<input name="offset" type="number" min="0" step="any" value="${m.goal.offset ?? 160}"/></label></div><label class="checkbox-label" id="strict-label"><input name="strict" type="checkbox" ${m.goal.strict ? 'checked' : ''}/>Maximum is exclusive (strictly less than)</label><label>Help text<textarea name="description" rows="3" maxlength="600" placeholder="How should your team count this KPI?">${esc(m.description)}</textarea></label><p class="form-error" id="metric-error" role="alert"></p><div class="modal-actions"><button class="button outline" type="button" data-action="close-modal">Cancel</button><button class="button primary" type="submit">${icon('check')}Save KPI</button></div></form>`);
  // openModal does not change editor; immutable measurement fields preserve history.
  goalFields();
}
function goalFields() {
  const type = $('#target-type')?.value;
  if (!type) return;
  $('#min-label').hidden = !['min', 'range', 'stretch'].includes(type);
  $('#max-label').hidden = !['max', 'range', 'stretch'].includes(type);
  $('#offset-label').hidden = type !== 'dynamic';
  $('#max-title').textContent = type === 'stretch' ? 'Stretch target' : 'Maximum';
  $('#strict-label').hidden = !['max', 'range'].includes(type);
  $('#metric-form').elements.min.required = ['min', 'range', 'stretch'].includes(type);
  $('#metric-form').elements.max.required = ['max', 'range', 'stretch'].includes(type);
}
async function persistConfig(config) {
  D.validateConfig(config, state.data.config);
  if (state.demo) {
    const current = demoRead();
    if (JSON.stringify(current.config) !== JSON.stringify(state.data.config)) throw Error('Settings changed in another tab. Refresh before saving.');
    current.config = config; demoWrite(current); state.data = current;
  } else { const result = await api('config', 'PUT', { config, revision: state.data.configRevision }); state.data.config = result.config; state.data.configRevision = result.revision; }
}
async function saveMetric(form) {
  if (state.busy) return;
  state.busy = true; const button = $('button[type="submit"]', form); button.disabled = true;
  try {
    const f = form.elements, m = structuredClone(state.editor.metric), isNew = state.editor.isNew;
    m.name = f.name.value.trim(); m.description = f.description.value.trim();
    if (isNew) { m.roleId = f.roleId.value; m.cadence = f.cadence.value; Object.assign(m, formatPresets[f.format.value]); if (f.rollup.value) m.rollup = f.rollup.value; }
    if (isNew && m.kind === 'ratio') { m.numeratorLabel = m.unit === 'percent' ? 'Successful outcomes' : m.unit === 'days' ? 'Total days to hire' : 'Total contacts'; m.denominatorLabel = m.unit === 'percent' ? 'Eligible total' : m.unit === 'days' ? 'Completed hires' : 'Working days'; }
    const target = f.targetType.value;
    m.goal = { min: ['min', 'range', 'stretch'].includes(target) ? Number(f.min.value) : null, max: ['max', 'range'].includes(target) ? Number(f.max.value) : null };
    if (target === 'stretch') m.goal.stretch = Number(f.max.value);
    if (['max', 'range'].includes(target)) m.goal.strict = f.strict.checked;
    if (target === 'dynamic') Object.assign(m.goal, { dynamic: 'billable', offset: Number(f.offset.value) });
    if (target === 'census-match') Object.assign(m.goal, { dynamic: 'census', comparison: 'equal' });
    const config = structuredClone(state.data.config), index = config.metrics.findIndex(x => x.id === m.id);
    if (index >= 0) config.metrics[index] = m; else config.metrics.push(m);
    await persistConfig(config); closeModal(); adminView(); toast('KPI settings saved. Existing reports keep their original goals.');
  } catch (e) { $('#metric-error').textContent = e.message; } finally { state.busy = false; if (button.isConnected) button.disabled = false; }
}
function download(filename, content, mime) { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([content], { type: mime })); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function csvExport() {
  const rows = [['Role', 'KPI', 'Cadence', 'Period start', 'Period end', 'Actual', 'Unit', 'Goal minimum', 'Goal maximum', 'Maximum exclusive', 'Numerator', 'Denominator', 'Recruitment sources', 'Updated at', 'Calculated value source', 'Calculated at', 'Calculation method', 'Payroll overtime hours (entered)', 'Billable overtime hours (entered)']];
  for (const m of state.data.config.metrics.filter(m => m.active && (state.role === 'all' || m.roleId === state.role))) {
    const s = D.summary(m, state.data.entries, state.range), role = state.data.config.roles.find(r => r.id === m.roleId);
    for (const p of s.points) { const record = state.data.entries[D.entryKey(m.roleId, m.cadence, p.start)]; rows.push([role.name, m.name, m.cadence, p.start, p.end, p.value, m.unit, p.goal.min, p.goal.max, p.goal.strict ? 'yes' : 'no', p.cell?.numerator, p.cell?.denominator, p.cell?.sources?.map(r => `${r.name}: ${r.count}`).join('; '), record?.updatedAt, record?.retentionSources?.[m.id]?.source, record?.retentionSources?.[m.id]?.calculatedAt, record?.retentionSources?.[m.id]?.method, m.id === 'overtime' ? record?.overtimeInputs?.payrollHours : null, m.id === 'overtime' ? record?.overtimeInputs?.billableHours : null]); }
  }
  const csv = rows.map(row => row.map(v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; }).join(',')).join('\r\n');
  download(`amada-kpis-${state.range.start}-to-${state.range.end}.csv`, '\ufeff' + csv, 'text/csv;charset=utf-8'); toast('CSV exported with exact reporting periods and historical goals.');
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
  const { action, value } = button.dataset;
  let ownsBusy = false;
  try {
    if (state.busy) return;
    if (action === 'tab') { if (!safeNavigate()) return; state.dirty = false; state.tab = value; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    if (action === 'filter') { state.role = value; dashboard(); }
    if (action === 'role-jump' || action === 'all-dashboards') { if (!safeNavigate()) return; state.dirty = false; state.tab = 'dashboard'; state.role = action === 'all-dashboards' ? 'all' : value; render(); }
    if (action === 'role-entry') { closeModal(); state.tab = 'entry'; state.entryRole = value; state.cadence = button.dataset.cadence; state.entryStart = D.latestDue(state.cadence); render(); }
    if (action === 'entry-role') { if (!safeNavigate()) return; state.dirty = false; state.entryRole = value; entryView(); }
    if (action === 'cadence' || action === 'due') { if (!safeNavigate()) return; state.dirty = false; state.cadence = value; state.entryStart = D.latestDue(value); entryView(); }
    if (action === 'refresh-hiring-sources') await loadDashboardSources({ refresh: true });
    if (action === 'welcomehome-choices') await loadWelcomeHomeChoices(button);
    if (action === 'refresh-marketing') await loadMarketingDefaults({ refresh: true });
    if (action === 'refresh-scheduling') await loadSchedulingDefaults({ refresh: true });
    if (action === 'refresh-terminations') await loadTerminationDefaults({ refresh: true });
    if (action === 'use-scheduled-overtime') {
      if (applyOvertimeEstimate(schedulingCache.get(`${state.demo ? 'demo' : 'live'}/${state.entryStart}`), true)) markDirty();
    }
    if (action === 'use-overtime') {
      const inputs = readOvertimeInputs(), target = $('#entry-form')?.elements?.namedItem('overtime__value');
      if (inputs && target) { target.value = D.calculateUnbillableOvertime(inputs.payrollHours, inputs.billableHours); markDirty(); }
    }
    if (action === 'use-calculated') {
      const m = state.data.config.metrics.find(m => m.active && m.id === value && m.roleId === state.entryRole && m.cadence === state.cadence);
      const defaults = m?.id === 'terminations' ? terminationCache.get(`${state.demo ? 'demo' : 'live'}/${state.entryStart}`) : m?.roleId === 'scheduling' ? schedulingCache.get(`${state.demo ? 'demo' : 'live'}/${state.entryStart}`) : m?.roleId === 'marketing' ? marketingCache.get(marketingMemoKey()) : retentionCache.get(recruitingMemoKey());
      const calculation = m && isTimeToHireMetric(m) ? defaults?.timeToHire : defaults?.metrics?.[value];
      if (m && applyCalculatedField(m, calculation, defaults, true)) { updateDynamicGoals(); markDirty(); }
    }
    if (action === 'refresh-retention') await loadRetentionDefaults({ refresh: true });
    if (action === 'use-hiring') {
      const defaults = retentionCache.get(recruitingMemoKey());
      if (applyHiringDefaults(defaults, value)) markDirty();
    }
    if (action === 'use-retention') {
      const defaults = retentionCache.get(recruitingMemoKey()), c = defaults?.metrics[value];
      if (c && !c.blocked) {
        const form = $('#entry-form'); form.elements.namedItem(value + '__numerator').value = c.numerator; form.elements.namedItem(value + '__denominator').value = c.denominator;
        $('#result-' + value).textContent = c.denominator ? D.format(c.rate, 'percent') : 'N/A'; retentionTouched.add(value); markDirty(); retentionHint(value, defaults);
      }
    }
    if (action === 'metric') metricModal(value);
    if (action === 'close-modal') closeModal();
    if (action === 'add-metric') editMetric();
    if (action === 'edit-metric') editMetric(value);
    if (action === 'toggle-metric') { state.busy = true; ownsBusy = true; const config = structuredClone(state.data.config), metric = config.metrics.find(m => m.id === value); metric.active = !metric.active; await persistConfig(config); adminView(); toast(metric.active ? 'KPI tracking resumed.' : 'KPI archived. Its reporting history is preserved.'); }
    if (action === 'add-source') { const container = $('.source-rows[data-metric="' + value + '"]'); if ($$('.source-row', container).length >= D.MAX_SOURCE_CHANNELS) throw Error(`Use at most ${D.MAX_SOURCE_CHANNELS} source channels.`); container.insertAdjacentHTML('beforeend', sourceRow({ name: '', count: '' })); retentionTouched.add(value); if (value === D.hiringFieldIds(state.cadence).sources) sourceEntryState.reportedEmpty = false; markDirty(); hiringHint(retentionCache.get(recruitingMemoKey())); }
    if (action === 'remove-source') { const id = button.closest('[data-kpi]')?.dataset.kpi; button.closest('.source-row').remove(); if (id) retentionTouched.add(id); if (id === D.hiringFieldIds(state.cadence).sources) sourceEntryState.reportedEmpty = false; markDirty(); hiringHint(retentionCache.get(recruitingMemoKey())); }
    if (action === 'reload') { if (!safeNavigate()) return; await load(); toast('Workspace refreshed.'); }
    if (action === 'logout') { if (!safeNavigate()) return; await api('session', 'DELETE'); state.dirty = false; state.data = null; retentionCache.clear(); schedulingCache.clear(); terminationCache.clear(); marketingCache.clear(); welcomeHomeOptions = null; hiringRangeCache.clear(); gate({}); }
    if (action === 'demo') { state.demo = true; history.replaceState(null, '', '/?demo=1'); await load(); }
    if (action === 'live') { if (!safeNavigate()) return; state.demo = false; state.dirty = false; history.replaceState(null, '', '/'); await load(); }
    if (action === 'csv') csvExport();
    if (action === 'backup') { download(`amada-workspace-backup-${D.today()}.json`, JSON.stringify({ ...state.data, exportedAt: new Date().toISOString(), demo: state.demo }, null, 2), 'application/json'); toast('Full workspace backup exported, including archived KPIs.'); }
  } catch (e) { toast(e.message, true); } finally { if (ownsBusy) state.busy = false; }
});
document.addEventListener('submit', async event => {
  const form = event.target; event.preventDefault();
  if (form.id === 'welcomehome-settings') return saveWelcomeHome(form);
  if (form.id === 'entry-form') return saveEntry(form);
  if (form.id === 'metric-form') return saveMetric(form);
  if (form.id === 'access-form') {
    const button = $('button[type="submit"]', form); button.disabled = true;
    try { await api('session', 'POST', { code: form.elements.code.value }); await load(); } catch (e) { $('.form-error', form).textContent = e.message; button.disabled = false; }
  }
  if (form.id === 'custom-range') {
    const start = form.elements.start.value, end = form.elements.end.value;
    if (start > end || end > D.today() || start < '2020-01-01' || D.date(end) - D.date(start) > 5 * 366 * 86400000) return toast('Choose dates in order, up to today, spanning at most five years.', true);
    state.range = { start, end }; dashboard();
  }
});
document.addEventListener('change', event => {
  const el = event.target;
  if (el.id === 'range-preset') { state.preset = el.value; if (el.value !== 'custom') state.range = D.presetRange(el.value); dashboard(); }
  if (el.id === 'entry-period') {
    if (!safeNavigate()) { el.value = state.cadence === 'monthly' ? state.entryStart.slice(0, 7) : state.entryStart; return; }
    if (!el.value) return;
    const chosen = state.cadence === 'monthly' ? el.value + '-01' : D.weekStart(el.value);
    if (D.periodEnd(chosen, state.cadence) >= D.today() || chosen < '2020-01-01') { toast('Choose a completed reporting period.', true); entryView(); return; }
    if (state.cadence === 'weekly' && chosen !== el.value) toast('Adjusted to the Sunday of that week.');
    state.entryStart = chosen; state.dirty = false; entryView();
  }
  if (el.id === 'target-type') goalFields();
});
document.addEventListener('input', event => {
  if (!event.target.closest('#entry-form')) return;
  markDirty();
  const field = event.target.closest('[data-kpi]'), m = state.data.config.metrics.find(m => m.id === field?.dataset.kpi);
  if (m && isRetentionMetric(m)) { retentionTouched.add(m.id); retentionHint(m.id, retentionCache.get(recruitingMemoKey())); }
  if (m && Object.values(D.hiringFieldIds(state.cadence)).includes(m.id)) { retentionTouched.add(m.id); if (m.id === D.hiringFieldIds(state.cadence).sources) sourceEntryState.reportedEmpty = false; hiringHint(retentionCache.get(recruitingMemoKey())); }
  if (m && (isTimeToHireMetric(m) || (m.roleId === 'marketing' && D.MARKETING_IDS.includes(m.id)) || (m.roleId === 'scheduling' && [...D.SCHEDULING_IDS, 'terminations'].includes(m.id)))) {
    retentionTouched.add(m.id);
    const defaults = m.id === 'terminations' ? terminationCache.get(`${state.demo ? 'demo' : 'live'}/${state.entryStart}`) : m.roleId === 'scheduling' ? schedulingCache.get(`${state.demo ? 'demo' : 'live'}/${state.entryStart}`) : m.roleId === 'marketing' ? marketingCache.get(marketingMemoKey()) : retentionCache.get(recruitingMemoKey());
    calculatedFieldHint(m, isTimeToHireMetric(m) ? defaults?.timeToHire : defaults?.metrics?.[m.id], defaults);
    updateDynamicGoals();
  }
  if (m?.id === 'overtime') { retentionTouched.add('overtime'); if (['overtime__payrollHours', 'overtime__billableHours'].includes(event.target.name)) overtimeBasis = 'entered-report-totals'; updateOvertimePreview(); }
  if (m?.kind === 'ratio') { const form = $('#entry-form'); const n = form.elements.namedItem(m.id + '__numerator').value, d = form.elements.namedItem(m.id + '__denominator').value; $('#result-' + m.id).textContent = n === '' || d === '' ? '—' : D.format(D.numeric(m, { numerator: Number(n), denominator: Number(d) }), m.unit); }
});
document.addEventListener('keydown', event => {
  const modal = $('.modal');
  if (modal) {
    if (event.key === 'Escape' && !state.busy) closeModal();
    if (event.key === 'Tab') { const focusable = $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]', modal).filter(el => !el.closest('[hidden]')); const first = focusable[0], last = focusable.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } }
  }
  if (['Enter', ' '].includes(event.key) && event.target.matches('circle[data-action]')) { event.preventDefault(); metricModal(event.target.dataset.value); }
});
window.addEventListener('beforeunload', event => { if (state.dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('storage', event => { if (event.key === DEMO_KEY && state.demo) toast('Demo data changed in another tab. Refresh to see the latest version.'); });
load();
