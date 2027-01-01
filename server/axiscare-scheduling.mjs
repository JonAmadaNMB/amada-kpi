import { addDays, calculateSchedulingDefaults, requiredScheduleIds, requiredCaregiverIds, scheduleComparison, periodEnd, today, validCalendarDate, weekStart, SCHEDULING_METHOD, OVERTIME_METHOD } from '../public/domain.js';
import { AxisCareError, axisCareConfigured } from './axiscare.mjs';
import { readStandaloneVisitSettings } from './axiscare-visit-settings.mjs';
const VERSION = '2023-10-01'; // Visits and Schedules document this version separately from Caregivers.
export const schedulingCacheKey = (env, start) => 'scheduling-defaults/v7/' + env.AXISCARE_SITE_NUMBER + '/' + VERSION + '/exclude-dnr/shift-start/' + start;
// Pagination query fields belong to AxisCare. Preserve their names, order and
// opaque values; only populated record filters or changed dates alter our scope.
const scopeFilters = new Set(['assigned', 'verified', 'clientids', 'caregiverids', 'scheduleids', 'visitids', 'classcodes', 'classlabels', 'clientadminids', 'clientadminusernames', 'clientclasscodes', 'clientclasslabels', 'caregiveradminids', 'caregiveradminusernames', 'caregiverclasscodes', 'caregiverclasslabels', 'regionids', 'regionnames', 'servicecode', 'servicedescription', 'servicedefinition', 'updatedsincedate', 'requestedsensitivefields', 'statuses', 'filter', 'filters']);
const normalizedIds = value => [...new Set(String(value).split(',').map(id => id.trim()))].sort().join(',');
async function readCollection({ env, collection, query, fetchImpl, prune, deadline, requestBudget, apiVersion = VERSION }) {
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
      const requestedClass = name === 'classcodes' && collection === 'caregivers' && query.classCodes === 'DNR' && value.trim() === 'DNR';
      if (scopeFilters.has(name) && value.trim() && !requestedSchedules && !requestedClass) throw new AxisCareError('AxisCare narrowed the scheduling results during pagination.');
    }
    seen.add(pageKey.href);
    if (requestBudget && requestBudget.remaining-- <= 0) throw new AxisCareError(requestBudget.message || 'Direct schedule lookups reached the per-refresh limit. Unresolved hour defaults require manual review.');
    let response;
    try {
      response = await fetchImpl(next.href, { headers: { Accept: 'application/json', Authorization: 'Bearer ' + env.AXISCARE_API_TOKEN.trim(), 'X-AxisCare-Api-Version': apiVersion }, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, Math.max(1, deadline - Date.now()))) });
    } catch { throw new AxisCareError('AxisCare scheduling could not be reached. Existing entries are unchanged.'); }
    if (response.status === 401 || response.status === 403) {
      const error = new AxisCareError('AxisCare denied ' + collection + ' access (HTTP ' + response.status + '). The API token needs ' + ({ visits: 'Visits Read', schedules: 'Schedules Read', caregivers: 'Caregivers Read' }[collection]) + ' permission.');
      error.upstreamStatus = response.status; throw error;
    }
    if (response.status !== 200) {
      const mode = query.scheduleIds ? 'by schedule ID' : query.classCodes ? 'by caregiver class' : 'by date range';
      let validation = '';
      if (response.status === 422 && collection === 'schedules') {
        // Inspect documented error strings only for known parameter names. Never
        // expose arbitrary upstream text, identifiers or values to the browser.
        try {
          const body = await response.json();
          const messages = Array.isArray(body.errors) ? body.errors.filter(value => typeof value === 'string').join(' ').slice(0, 8192) : '';
          const fields = ['scheduleIds', 'startDate', 'endDate', 'clientIds', 'caregiverIds', 'serviceCode', 'serviceDescription'].filter(field => new RegExp('\\b' + field + '\\b', 'i').test(messages));
          if (fields.length) validation = ' Validation mentions: ' + fields.join(', ') + '.';
        } catch { /* The HTTP status remains useful without a readable body. */ }
      }
      const error = new AxisCareError('AxisCare ' + collection + ' request (' + mode + ') returned HTTP ' + response.status + '.' + validation + ' No complete defaults were taken from that response.');
      error.upstreamStatus = response.status;
      throw error;
    }
    let body;
    try { body = await response.json(); } catch { throw new AxisCareError('AxisCare returned unreadable scheduling data.'); }
    const errors = body.errors;
    if (body.success === false || (collection === 'caregivers' && body.success !== true) || !Array.isArray(body.results?.[collection]) || (errors != null && (!Array.isArray(errors) || errors.some(error => error != null))) || (body.results.nextPage !== null && typeof body.results.nextPage !== 'string')) throw new AxisCareError('AxisCare returned incomplete ' + collection + ' data. No partial results were used.');
    for (const row of body.results[collection]) rows.push(prune(row));
    try { next = body.results.nextPage ? new URL(body.results.nextPage, next) : null; } catch { throw new AxisCareError('AxisCare returned invalid scheduling pagination.'); }
  }
  return rows;
}
const pruneVisit = row => {
  if (!row || typeof row.id !== 'string' || !row.id || (row.removed != null && typeof row.removed !== 'boolean')) throw new AxisCareError('AxisCare returned an invalid visit record.');
  const validId = id => Number.isInteger(id) && id >= 0 ? id : undefined;
  return { id: row.id, clientId: validId(row.client?.id), caregiverId: row.caregiver === null ? null : validId(row.caregiver?.id), scheduledStartDate: row.scheduledStartDate, scheduledEndDate: row.scheduledEndDate, roundedStartDate: row.startDate, roundedEndDate: row.endDate, doNotBill: typeof row.doNotBill === 'boolean' ? row.doNotBill : undefined, doNotPay: typeof row.doNotPay === 'boolean' ? row.doNotPay : undefined, type: row.type, removed: row.removed === true };
};
const pruneSchedule = row => {
  if (!row || !Number.isInteger(row.scheduleId) || row.scheduleId < 0) throw new AxisCareError('AxisCare returned a schedule without an identifier.');
  return { scheduleId: row.scheduleId, type: row.type, doNotBill: row.doNotBill, doNotPay: row.doNotPay };
};
async function readReferencedSchedules({ ids, env, fetchImpl, deadline, fallbackQuery }) {
  const schedules = [], requestBudget = { remaining: 32 };
  const errors = new Set();
  let mayUseCatalog = false, fallbackRequests = 0;
  async function loadBatch(batch) {
    try {
      const rows = await readCollection({ env, collection: 'schedules', query: { scheduleIds: batch.join(',') }, fetchImpl, prune: pruneSchedule, deadline, requestBudget });
      const requested = new Set(batch);
      schedules.push(...rows.filter(row => requested.has(String(row.scheduleId))));
    } catch (error) {
      if (!(error instanceof AxisCareError)) throw error;
      const rejectedBatch = [400, 413, 414, 422].includes(error.upstreamStatus);
      if (rejectedBatch || [500, 502, 503, 504].includes(error.upstreamStatus)) mayUseCatalog = true;
      if (error.upstreamStatus !== 404) errors.add(error.message);
      if (error.upstreamStatus !== 404 && !rejectedBatch) throw error;
      if (batch.length === 1 && [400, 422].includes(error.upstreamStatus) && fallbackQuery) {
        try {
          // Both date and ID filters are documented. Some responses reject ID
          // mode alone. Never accept catalog rows for a different reference.
          const rows = await readCollection({ env, collection: 'schedules', query: { ...fallbackQuery, scheduleIds: batch[0] }, fetchImpl, prune: pruneSchedule, deadline, requestBudget });
          schedules.push(...rows.filter(row => String(row.scheduleId) === batch[0]));
        } catch (retryError) {
          if (!(retryError instanceof AxisCareError)) throw retryError;
          if ([401, 403, 429].includes(retryError.upstreamStatus)) throw retryError;
          errors.add(retryError.message);
        }
      }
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
    if ([401, 403, 429].includes(error.upstreamStatus)) mayUseCatalog = false;
    errors.add(error.message);
  }
  let found = new Set(schedules.map(row => String(row.scheduleId)));
  if (mayUseCatalog && ids.some(id => !found.has(id)) && fallbackQuery) {
    const budget = { remaining: 8, message: 'The schedule catalog fallback reached its page limit. Unresolved hour defaults require manual review.' }, requested = new Set(ids);
    try {
      // Date-mode metadata is a compatibility fallback. Use only rows matching
      // the actual visit references; never expand schedules into past visits.
      const rows = await readCollection({ env, collection: 'schedules', query: fallbackQuery, fetchImpl, prune: pruneSchedule, deadline, requestBudget: budget });
      schedules.push(...rows.filter(row => requested.has(String(row.scheduleId)) && !found.has(String(row.scheduleId))));
      found = new Set(schedules.map(row => String(row.scheduleId)));
    } catch (error) {
      if (!(error instanceof AxisCareError)) throw error;
      errors.add(error.message);
    }
    fallbackRequests = 8 - Math.max(0, budget.remaining);
  }
  const unavailable = ids.filter(id => !found.has(id)).length;
  return { schedules, warning: unavailable ? [...errors].join(' ') : '', lookup: { requested: ids.length, found: found.size, unavailable, requests: 32 - Math.max(0, requestBudget.remaining), fallbackRequests } };
}
async function readDnrCaregivers({ needed, env, fetchImpl, deadline }) {
  if (!needed) return { ids: [], error: '' };
  try {
    // The class-code filter is authoritative; omit status filters so inactive
    // caregivers carrying DNR are also excluded from the scheduled count.
    const rows = await readCollection({ env, collection: 'caregivers', query: { classCodes: 'DNR', limit: '100' }, fetchImpl, deadline, apiVersion: env.AXISCARE_API_VERSION || '2026-02-06', prune: row => {
      if (!row || !Number.isInteger(row.id) || row.id < 0) throw new AxisCareError('AxisCare returned incomplete caregiver class data. The DNR exclusion needs review.');
      if (Array.isArray(row.classes) && !row.classes.some(c => typeof c?.code === 'string' && c.code.trim().toUpperCase() === 'DNR')) throw new AxisCareError('AxisCare returned a caregiver outside the requested DNR class. The active-caregiver default needs review.');
      return { id: String(row.id) }; // No caregiver names, class labels or employment rows retained.
    } });
    return { ids: [...new Set(rows.map(row => row.id))], error: '' };
  } catch (error) {
    if (!(error instanceof AxisCareError)) throw error;
    return { ids: [], error: error.message + ' The active-caregiver default is withheld until the DNR class filter can be verified.' };
  }
}
export async function getSchedulingDefaults({ store, env, start, refresh = false, fetchImpl = fetch }) {
  if (!validCalendarDate(start) || weekStart(start) !== start || start < '2020-01-01' || periodEnd(start, 'weekly') >= today()) throw new AxisCareError('Choose a completed Sunday–Saturday scheduling week.', 400);
  if (!axisCareConfigured(env)) return { configured: false, message: 'Connect AxisCare using the server-only site number and API token, with Visits Read and Schedules Read permission.' };
  const key = schedulingCacheKey(env, start), record = await store.getWithMetadata(key, { type: 'json' }), cached = record?.data;
  const age = Date.now() - Date.parse(cached?.calculatedAt);
  if (!refresh && cached?.payloadVersion === 6 && cached.caregiverClassFilter?.code === 'DNR' && cached.overtimeEstimate?.method === OVERTIME_METHOD && cached.start === start && cached.method === SCHEDULING_METHOD && age >= 0 && age < 6 * 60 * 60 * 1000) return { ...cached, cached: true };
  const deadline = Date.now() + 40000;
  // One padding day captures overnight visits crossing either week boundary.
  const query = { startDate: addDays(start, -1), endDate: addDays(periodEnd(start, 'weekly'), 1) };
  const visits = await readCollection({ env, collection: 'visits', query, fetchImpl, prune: pruneVisit, deadline });
  const [{ schedules, warning: scheduleError, lookup }, classFilter, visitFlags] = await Promise.all([
    readReferencedSchedules({ ids: requiredScheduleIds(visits, start), env, fetchImpl, deadline, fallbackQuery: query }),
    readDnrCaregivers({ needed: requiredCaregiverIds(visits, start).length > 0, env, fetchImpl, deadline }),
    readStandaloneVisitSettings({ visits, start, env, fetchImpl, deadline })
  ]);
  const calculation = calculateSchedulingDefaults(visits, schedules, start, { scheduleError, excludedCaregiverIds: classFilter.ids, caregiverClassError: classFilter.error, visitSettings: visitFlags.settings, visitSettingsErrors: visitFlags.errors });
  const result = { ...calculation, configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString(), scheduleLookup: lookup, visitSettingsLookup: visitFlags.lookup, comparison: scheduleComparison(visits, start), caregiverClassFilter: { code: 'DNR', label: 'Exclude from all shift recommendations', verified: !classFilter.error, excluded: calculation.excludedCaregiverCount }, warnings: [scheduleError, classFilter.error].filter(Boolean) };
  await store.setJSON(key, result); // Aggregate values only. Visit/client/caregiver rows never enter storage.
  return { ...result, cached: false };
}
