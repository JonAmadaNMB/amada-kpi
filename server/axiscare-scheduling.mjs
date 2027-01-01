import { addDays, calculateSchedulingDefaults, requiredScheduleIds, periodEnd, today, validCalendarDate, weekStart } from '../public/domain.js';
import { AxisCareError, axisCareConfigured } from './axiscare.mjs';
const VERSION = '2023-10-01'; // Visits and Schedules document this version separately from Caregivers.
export const schedulingCacheKey = (env, start) => 'scheduling-defaults/v3/' + env.AXISCARE_SITE_NUMBER + '/' + VERSION + '/' + start;
// Pagination query fields belong to AxisCare. Preserve their names, order and
// opaque values; only populated record filters or changed dates alter our scope.
const scopeFilters = new Set(['assigned', 'verified', 'clientids', 'caregiverids', 'scheduleids', 'visitids', 'clientadminids', 'clientadminusernames', 'clientclasscodes', 'clientclasslabels', 'caregiveradminids', 'caregiveradminusernames', 'caregiverclasscodes', 'caregiverclasslabels', 'regionids', 'regionnames', 'servicecode', 'servicedescription', 'servicedefinition', 'updatedsincedate', 'requestedsensitivefields', 'statuses', 'filter', 'filters']);
const normalizedIds = value => [...new Set(String(value).split(',').map(id => id.trim()))].sort().join(',');
async function readCollection({ env, collection, query, fetchImpl, prune, deadline, requestBudget }) {
  const origin = 'https://' + env.AXISCARE_SITE_NUMBER + '.axiscare.com', path = '/api/' + collection;
  let next = new URL(path + '?' + new URLSearchParams(query), origin);
  const rows = [], seen = new Set();
  for (let page = 0; next; page++) {
    if (page >= 100 || Date.now() > deadline) throw new AxisCareError('AxisCare returned too much scheduling data. No partial defaults were applied.');
    if (next.origin !== origin || next.pathname !== path || next.username || next.password) throw new AxisCareError('AxisCare returned unsafe scheduling pagination. No partial defaults were applied.');
    // Compare a canonical copy for repeat detection without rewriting the URL
    // sent to AxisCare. Continuation values may be opaque or order-sensitive.
    const pageKey = new URL(next.href); pageKey.hash = ''; pageKey.searchParams.sort();
    if (seen.has(pageKey.href)) throw new AxisCareError('AxisCare returned repeating scheduling pagination. No partial defaults were applied.');
    for (const [key, value] of next.searchParams) {
      const name = key.replace(/\[\]$/, '').toLowerCase();
      const dateField = name === 'startdate' ? 'startDate' : name === 'enddate' ? 'endDate' : null;
      if (dateField && value.trim() && value !== query[dateField]) throw new AxisCareError('AxisCare changed the reporting date window during pagination.');
      const requestedSchedules = name === 'scheduleids' && collection === 'schedules' && query.scheduleIds && normalizedIds(value) === normalizedIds(query.scheduleIds);
      if (scopeFilters.has(name) && value.trim() && !requestedSchedules) throw new AxisCareError('AxisCare narrowed the scheduling results during pagination.');
    }
    seen.add(pageKey.href);
    if (requestBudget && requestBudget.remaining-- <= 0) throw new AxisCareError('Direct schedule lookups reached the per-refresh limit. Unresolved hour defaults require manual review.');
    let response;
    try {
      response = await fetchImpl(next.href, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + env.AXISCARE_API_TOKEN.trim(), 'X-AxisCare-Api-Version': VERSION }, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, Math.max(1, deadline - Date.now()))) });
    } catch { throw new AxisCareError('AxisCare scheduling could not be reached. Existing entries are unchanged.'); }
    if (response.status === 401 || response.status === 403) throw new AxisCareError('AxisCare denied ' + collection + ' access. The API token needs ' + (collection === 'visits' ? 'Visits Read' : 'Schedules Read') + ' permission.');
    if (response.status !== 200) {
      const error = new AxisCareError('AxisCare did not return complete ' + collection + ' data. No partial results were used.');
      error.upstreamStatus = response.status;
      throw error;
    }
    let body;
    try { body = await response.json(); } catch { throw new AxisCareError('AxisCare returned unreadable scheduling data.'); }
    const errors = body.errors;
    if (body.success === false || !Array.isArray(body.results?.[collection]) || (errors != null && (!Array.isArray(errors) || errors.some(error => error != null))) || (body.results.nextPage !== null && typeof body.results.nextPage !== 'string')) throw new AxisCareError('AxisCare returned incomplete ' + collection + ' data. No partial results were used.');
    for (const row of body.results[collection]) rows.push(prune(row));
    try { next = body.results.nextPage ? new URL(body.results.nextPage, next) : null; } catch { throw new AxisCareError('AxisCare returned invalid scheduling pagination.'); }
  }
  return rows;
}
const pruneVisit = row => {
  if (!row || typeof row.id !== 'string' || !row.id || (row.removed != null && typeof row.removed !== 'boolean')) throw new AxisCareError('AxisCare returned an invalid visit record.');
  const validId = id => Number.isInteger(id) && id >= 0 ? id : undefined;
  return { id: row.id, clientId: validId(row.client?.id), caregiverId: row.caregiver === null ? null : validId(row.caregiver?.id), scheduledStartDate: row.scheduledStartDate, scheduledEndDate: row.scheduledEndDate, type: row.type, removed: row.removed === true };
};
const pruneSchedule = row => {
  if (!row || !Number.isInteger(row.scheduleId) || row.scheduleId < 0) throw new AxisCareError('AxisCare returned a schedule without an identifier.');
  return { scheduleId: row.scheduleId, type: row.type, doNotBill: row.doNotBill, doNotPay: row.doNotPay };
};
async function readReferencedSchedules({ ids, env, fetchImpl, deadline }) {
  const schedules = [], requestBudget = { remaining: 32 };
  let warning = '';
  async function loadBatch(batch) {
    try {
      const rows = await readCollection({ env, collection: 'schedules', query: { scheduleIds: batch.join(',') }, fetchImpl, prune: pruneSchedule, deadline, requestBudget });
      const requested = new Set(batch);
      schedules.push(...rows.filter(row => requested.has(String(row.scheduleId))));
    } catch (error) {
      if (!(error instanceof AxisCareError)) throw error;
      if (error.upstreamStatus !== 404) throw error;
      // An unavailable/inactive client's schedule can make a whole batch 404.
      // Isolate it while keeping successful, complete lookups for other IDs.
      if (batch.length > 1) {
        const middle = Math.floor(batch.length / 2);
        await loadBatch(batch.slice(0, middle));
        await loadBatch(batch.slice(middle));
      }
    }
  }
  try {
    for (let i = 0; i < ids.length; i += 25) await loadBatch(ids.slice(i, i + 25));
  } catch (error) {
    if (!(error instanceof AxisCareError)) throw error;
    warning = error.message;
  }
  const found = new Set(schedules.map(row => String(row.scheduleId)));
  return { schedules, warning, lookup: { requested: ids.length, found: found.size, unavailable: ids.filter(id => !found.has(id)).length, requests: 32 - Math.max(0, requestBudget.remaining) } };
}
export async function getSchedulingDefaults({ store, env, start, refresh = false, fetchImpl = fetch }) {
  if (!validCalendarDate(start) || weekStart(start) !== start || start < '2020-01-01' || periodEnd(start, 'weekly') >= today()) throw new AxisCareError('Choose a completed Sunday–Saturday scheduling week.', 400);
  if (!axisCareConfigured(env)) return { configured: false, message: 'Connect AxisCare using the server-only site number and API token, with Visits Read and Schedules Read permission.' };
  const key = schedulingCacheKey(env, start), record = await store.getWithMetadata(key, { type: 'json' }), cached = record?.data;
  const age = Date.now() - Date.parse(cached?.calculatedAt);
  if (!refresh && cached?.payloadVersion === 2 && cached.start === start && cached.method === 'scheduled-visits-v1' && age >= 0 && age < 6 * 60 * 60 * 1000) return { ...cached, cached: true };
  const deadline = Date.now() + 40000;
  // One padding day captures overnight visits crossing either week boundary.
  const query = { startDate: addDays(start, -1), endDate: addDays(periodEnd(start, 'weekly'), 1) };
  const visits = await readCollection({ env, collection: 'visits', query, fetchImpl, prune: pruneVisit, deadline });
  const { schedules, warning: scheduleError, lookup } = await readReferencedSchedules({ ids: requiredScheduleIds(visits, start), env, fetchImpl, deadline });
  const result = { ...calculateSchedulingDefaults(visits, schedules, start, { scheduleError }), configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString(), scheduleLookup: lookup, warnings: scheduleError ? [scheduleError] : [] };
  await store.setJSON(key, result); // Aggregate values only. Visit/client/caregiver rows never enter storage.
  return { ...result, cached: false };
}
