import { createHash } from 'node:crypto';
import { calculateMarketingDefaults, normalizeExportColumn, validateWelcomeHomeSettings, welcomeHomeSettings, welcomeHomeTimestamp, validCalendarDate, weekStart, periodEnd, today, zonedMidnight, addDays } from '../public/domain.js';
const ORIGIN = 'https://crm.welcomehomesoftware.com';
export class WelcomeHomeError extends Error { constructor(message, status = 502) { super(message); this.status = status; } }
export const welcomeHomeConfigured = env => typeof env.WELCOMEHOME_API_TOKEN === 'string' && Boolean(env.WELCOMEHOME_API_TOKEN.trim()) && !/[\r\n]/.test(env.WELCOMEHOME_API_TOKEN);
export function welcomeHomeCacheKey(env, start, settings) {
  const scope = { ...settings, communityIds: [...settings.communityIds].sort((a, b) => a - b), interactionTypeIds: [...settings.interactionTypeIds].sort((a, b) => a - b), assessmentTypeIds: [...settings.assessmentTypeIds].sort((a, b) => a - b), saleDateColumn: normalizeExportColumn(settings.saleDateColumn) };
  const hash = value => createHash('sha256').update(value).digest('hex');
  return 'welcomehome-defaults/v1/' + hash(env.WELCOMEHOME_API_TOKEN.trim()) + '/' + hash(JSON.stringify(scope)) + '/' + start;
}
export function parseWelcomeHomeCSV(text) {
  text = text.replace(/^\ufeff/, '');
  const rows = []; let row = [], field = '', quoted = false, closed = false;
  const finishField = () => { row.push(field); field = ''; closed = false; };
  const finishRow = () => { finishField(); if (row.some(value => value !== '')) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; closed = true; } } else field += c; continue; }
    if (c === '"' && field === '' && !closed) quoted = true;
    else if (c === ',') finishField();
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; finishRow(); }
    else if (closed) { if (c !== ' ' && c !== '\t') throw new WelcomeHomeError('WelcomeHome returned malformed CSV quoting. No partial defaults were used.'); }
    else if (c === '"') throw new WelcomeHomeError('WelcomeHome returned malformed CSV quoting. No partial defaults were used.');
    else field += c;
  }
  if (quoted) throw new WelcomeHomeError('WelcomeHome returned an incomplete CSV field. No partial defaults were used.');
  if (field || row.length || closed) finishRow();
  if (!rows.length) throw new WelcomeHomeError('WelcomeHome returned CSV without column headers.');
  const headers = rows.shift().map(normalizeExportColumn);
  if (headers.some(value => !value) || new Set(headers).size !== headers.length || headers.length > 1000 || rows.some(values => values.length !== headers.length)) throw new WelcomeHomeError('WelcomeHome returned inconsistent CSV columns. No partial defaults were used.');
  return { headers, rows };
}
function nextLink(header) {
  if (!header) return null;
  const parts = [...header.matchAll(/<([^>]+)>\s*([^<]*?)(?=,\s*<|$)/g)];
  if (!parts.length) throw new WelcomeHomeError('WelcomeHome returned unreadable pagination.');
  const next = parts.filter(match => /\brel\s*=\s*"?[^";,]*\bnext\b/.test(match[2]));
  if (next.length > 1) throw new WelcomeHomeError('WelcomeHome returned ambiguous pagination.');
  return next[0]?.[1] || null;
}
async function bodyText(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new WelcomeHomeError('WelcomeHome returned an empty response.');
  const parts = []; let size = 0;
  try {
    while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 10 * 1024 * 1024) { await reader.cancel(); throw new WelcomeHomeError('WelcomeHome returned too much data in one page. No partial defaults were used.'); } parts.push(value); }
  } catch (error) { if (error instanceof WelcomeHomeError) throw error; throw new WelcomeHomeError('WelcomeHome returned an incomplete response.'); }
  return Buffer.concat(parts).toString('utf8');
}
async function readPages({ path, query = {}, env, fetchImpl, context, page }) {
  const first = new URL(path + '?' + new URLSearchParams(query), ORIGIN), seen = new Set(); let next = first;
  for (let n = 0; next; n++) {
    if (n >= 100 || context.requests++ >= 200 || Date.now() >= context.deadline) throw new WelcomeHomeError('WelcomeHome reached the refresh limit. No partial defaults were used.');
    if (next.origin !== ORIGIN || next.pathname !== path || next.username || next.password) throw new WelcomeHomeError('WelcomeHome returned unsafe pagination.');
    const canonical = new URL(next); canonical.hash = ''; canonical.searchParams.sort();
    if (seen.has(canonical.href)) throw new WelcomeHomeError('WelcomeHome returned repeating pagination.');
    for (const [key, value] of next.searchParams) if (value.trim() && (key.startsWith('filters[') || key === 'sort_by') && value !== String(query[key] ?? '')) throw new WelcomeHomeError('WelcomeHome changed the reporting scope during pagination.');
    seen.add(canonical.href);
    let response;
    try { response = await fetchImpl(next.href, { method: 'GET', headers: { Authorization: 'Token token=' + env.WELCOMEHOME_API_TOKEN.trim(), Accept: path.includes('/exports/') ? 'text/csv' : 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, Math.max(1, context.deadline - Date.now()))) }); }
    catch { throw new WelcomeHomeError('WelcomeHome could not be reached. Your report is unchanged.'); }
    if (response.status !== 200) throw new WelcomeHomeError('WelcomeHome read request returned HTTP ' + response.status + (response.status === 401 || response.status === 403 ? '. Check the server-only token and its community/export read access.' : '. No partial defaults were used.'));
    await page(await bodyText(response));
    const link = nextLink(response.headers.get('link'));
    try { next = link ? new URL(link, next) : null; } catch { throw new WelcomeHomeError('WelcomeHome returned invalid pagination.'); }
  }
}
async function choices(path, args) {
  const rows = new Map();
  await readPages({ ...args, path, page: text => {
    let body; try { body = JSON.parse(text); } catch { throw new WelcomeHomeError('WelcomeHome returned unreadable choices.'); }
    if (!Array.isArray(body)) throw new WelcomeHomeError('WelcomeHome returned incomplete choices.');
    for (const row of body) {
      if (!Number.isSafeInteger(row?.id) || row.id <= 0 || typeof row.name !== 'string' || row.name.length > 200) throw new WelcomeHomeError('WelcomeHome returned invalid choice metadata.');
      const name = row.name.trim(); if (rows.has(row.id) && rows.get(row.id) !== name) throw new WelcomeHomeError('WelcomeHome returned conflicting choices.');
      rows.set(row.id, name);
    }
  } });
  return [...rows].map(([id, name]) => ({ id, name }));
}
export async function getWelcomeHomeOptions({ env, fetchImpl = fetch }) {
  if (!welcomeHomeConfigured(env)) return { configured: false, message: 'Set WELCOMEHOME_API_TOKEN in Netlify Functions scope and redeploy.' };
  const context = { deadline: Date.now() + 40000, requests: 0 }, args = { env, fetchImpl, context };
  const [communities, activityTypes] = await Promise.all([choices('/api/communities', args), choices('/api/activity_types', args)]);
  return { configured: true, communities, activityTypes };
}
const csvId = value => /^\d+$/.test(String(value ?? '')) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined;
async function readExport(table, settings, start, args) {
  const result = []; let saleDateMissing = false;
  for (const communityId of settings.communityIds) {
    const query = { limit: '1000' };
    if (table === 'Prospects' && !settings.saleDateColumn) {
      query['filters[created_at_after]'] = new Date(zonedMidnight(start) - 1000).toISOString();
      query['filters[created_at_before]'] = new Date(zonedMidnight(addDays(start, 7)) + 1000).toISOString();
    }
    await readPages({ ...args, path: '/api/exports/community/' + communityId + '/table/' + table, query, page: text => {
      const { headers, rows } = parseWelcomeHomeCSV(text), index = new Map(headers.map((key, n) => [key, n]));
      const required = table === 'Activities' ? ['id', 'completed_at', 'activity_type_id', 'discarded_at'] : ['id', 'created_at', 'status', 'discarded_at', 'merged_into_prospect_id'];
      if (required.some(key => !index.has(key))) throw new WelcomeHomeError('The WelcomeHome ' + table + ' export lacks required columns: ' + required.filter(key => !index.has(key)).join(', ') + '. Verify the export schema; manual entry remains available.');
      const saleColumn = normalizeExportColumn(settings.saleDateColumn);
      if (table === 'Prospects' && saleColumn && !index.has(saleColumn)) saleDateMissing = true;
      for (const values of rows) {
        const get = key => index.has(key) ? values[index.get(key)].trim() : undefined;
        const id = csvId(get('id')); if (!id) throw new WelcomeHomeError('WelcomeHome returned export records without valid IDs.');
        if (index.has('community_id') && csvId(get('community_id')) !== communityId) throw new WelcomeHomeError('WelcomeHome returned records outside the requested community.');
        const discarded = get('discarded_at'), mergedInto = get('merged_into_prospect_id');
        if (discarded && !validCalendarDate(discarded) && !Number.isFinite(welcomeHomeTimestamp(discarded))) throw new WelcomeHomeError('WelcomeHome returned an invalid discarded-record timestamp. No partial defaults were used.');
        if (table === 'Prospects' && mergedInto && mergedInto !== '0' && !csvId(mergedInto)) throw new WelcomeHomeError('WelcomeHome returned an unreadable merged-prospect reference. No partial defaults were used.');
        const base = { id, communityId, discarded: Boolean(discarded) };
        result.push(table === 'Activities' ? { ...base, completedAt: get('completed_at'), typeId: csvId(get('activity_type_id')) } : { ...base, createdAt: get('created_at'), status: normalizeExportColumn(get('status') ?? ''), merged: Boolean(mergedInto) && mergedInto !== '0', saleDate: saleColumn ? get(saleColumn) : undefined });
      }
    } });
  }
  return { rows: result, saleDateMissing };
}
export async function getMarketingDefaults({ store, env, start, settings = welcomeHomeSettings(), refresh = false, fetchImpl = fetch }) {
  if (!validCalendarDate(start) || weekStart(start) !== start || start < '2020-01-01' || periodEnd(start, 'weekly') >= today()) throw new WelcomeHomeError('Choose a completed Sunday–Saturday marketing week.', 400);
  validateWelcomeHomeSettings(settings);
  if (!welcomeHomeConfigured(env)) return { configured: false, message: 'Connect WelcomeHome using WELCOMEHOME_API_TOKEN in Netlify Functions scope, then redeploy.' };
  const key = welcomeHomeCacheKey(env, start, settings), cached = (await store.getWithMetadata(key, { type: 'json' }))?.data;
  const age = Date.now() - Date.parse(cached?.calculatedAt);
  if (!refresh && cached?.payloadVersion === 1 && cached.start === start && cached.method === 'welcomehome-weekly-v1' && age >= 0 && age < 6 * 60 * 60 * 1000) return { ...cached, cached: true };
  const failures = {}, context = { deadline: Date.now() + 40000, requests: 0 }, args = { env, fetchImpl, context };
  let activities = [], prospects = [], assessmentTypeIds = settings.assessmentTypeIds;
  if (settings.communityIds.length) {
    const results = await Promise.allSettled([readExport('Activities', settings, start, args), readExport('Prospects', settings, start, args), assessmentTypeIds.length ? Promise.resolve([]) : choices('/api/activity_types', args)]);
    for (const [index, result] of results.entries()) {
      if (result.status === 'rejected') { if (!(result.reason instanceof WelcomeHomeError)) throw result.reason; failures[['activities', 'prospects', 'assessmentTypes'][index]] = result.reason.message; continue; }
      if (index === 0) activities = result.value.rows;
      if (index === 1) { prospects = result.value.rows; if (result.value.saleDateMissing) failures.saleDate = 'The configured Sale-date column is absent from at least one community export. Enter verified weekly totals manually.'; }
      if (index === 2 && !assessmentTypeIds.length) { const matching = result.value.filter(type => type.name.toLowerCase() === 'assessment'); if (matching.length === 1) assessmentTypeIds = [matching[0].id]; }
    }
  }
  const calculation = calculateMarketingDefaults({ activities, prospects, start, settings, assessmentTypeIds, failures });
  const result = { ...calculation, configured: true, source: 'WelcomeHome', calculatedAt: new Date().toISOString() };
  await store.setJSON(key, result); // Aggregate counts only; raw exports and personal data are discarded.
  return { ...result, cached: false };
}
