import { calculateRecruitingDefaults, calculateWeeklyHiringDefaults, calculateHiring, calculateTimeToHire, calculateWeeklyTerminations, TERMINATION_METHOD, periodEnd, weekStart, monthEnd, monthStart, today, validCalendarDate, TIME_TO_HIRE_METHOD } from '../public/domain.js';
export class AxisCareError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}
export function axisCareConfigured(env) {
  return /^\d{1,12}$/.test(env.AXISCARE_SITE_NUMBER || '') && Boolean(env.AXISCARE_API_TOKEN?.trim());
}
export const retentionCacheKey = (env, month) => `retention-defaults/with-dates-v4/${env.AXISCARE_SITE_NUMBER}/${env.AXISCARE_API_VERSION || '2026-02-06'}/${month}`;
export const hiringCacheKey = (env, start, end, cadence = 'range') => `hiring-defaults/v3/${env.AXISCARE_SITE_NUMBER}/${env.AXISCARE_API_VERSION || '2026-02-06'}/${cadence}/${start}/${end}`;
export const terminationCacheKey = (env, start) => `termination-defaults/v1/${env.AXISCARE_SITE_NUMBER}/${env.AXISCARE_API_VERSION || '2026-02-06'}/${start}`;
const freshCache = (data, ttl) => Number.isFinite(Date.parse(data?.calculatedAt)) && Date.parse(data.calculatedAt) <= Date.now() && Date.now() - Date.parse(data.calculatedAt) < ttl;
export async function fetchCaregivers(env, fetchImpl = fetch) {
  const origin = `https://${env.AXISCARE_SITE_NUMBER}.axiscare.com`;
  let next = new URL('/api/caregivers?limit=100', origin);
  const visited = new Set(), caregivers = [], deadline = Date.now() + 40000;
  for (let page = 0; next; page++) {
    if (page >= 100 || Date.now() > deadline) throw new AxisCareError('AxisCare returned too much data for one request. No partial defaults were applied.');
    if (next.origin !== origin || next.pathname !== '/api/caregivers' || next.username || next.password || next.searchParams.has('statuses') || next.searchParams.has('requestedSensitiveFields')) throw new AxisCareError('AxisCare returned an unexpected pagination URL. No partial defaults were applied.');
    if (visited.has(next.href)) throw new AxisCareError('AxisCare pagination repeated a page. No partial defaults were applied.');
    visited.add(next.href);
    let res;
    try {
      res = await fetchImpl(next.href, { headers: { Accept: 'application/json', Authorization: `Bearer ${env.AXISCARE_API_TOKEN.trim()}`, 'X-AxisCare-Api-Version': env.AXISCARE_API_VERSION || '2026-02-06' }, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, Math.max(1, deadline - Date.now()))) });
    } catch { throw new AxisCareError('AxisCare could not be reached. Your report has not changed. Try again or enter the counts manually.'); }
    if (res.status === 401 || res.status === 403) throw new AxisCareError('AxisCare denied access. Check the API token and Caregivers Read permission in Netlify.', 502);
    if (res.status !== 200) throw new AxisCareError('AxisCare did not return a complete result. No partial defaults were applied.');
    let body;
    try { body = await res.json(); } catch { throw new AxisCareError('AxisCare returned an unreadable response. No defaults were applied.'); }
    if (body.success !== true || body.errors?.length || !Array.isArray(body.results?.caregivers)) throw new AxisCareError('AxisCare returned incomplete caregiver data. No defaults were applied.');
    // Keep employment dates, class codes and the requested referral label; omit hire names,
    // contact details, and payroll data. Only aggregate labels/counts are cached.
    for (const c of body.results.caregivers) {
      if (c?.id == null || typeof c !== 'object') throw new AxisCareError('AxisCare returned a caregiver without an identifier. No defaults were applied.');
      caregivers.push({ id: c.id, hireDate: c.hireDate, interviewDate: c.interviewDate, startDate: c.startDate, classCodes: Array.isArray(c.classes) ? c.classes.map(item => typeof item?.code === 'string' ? item.code.trim().toUpperCase() : null) : null, terminationDate: c.terminationDate, status: { label: c.status?.label }, referredBy: c.referredBy ? { name: c.referredBy.name, type: c.referredBy.type } : null });
    }
    const following = body.results.nextPage;
    if (following !== null && typeof following !== 'string') throw new AxisCareError('AxisCare pagination was incomplete. No partial defaults were applied.');
    try { next = following ? new URL(following, next) : null; } catch { throw new AxisCareError('AxisCare returned an invalid pagination URL. No partial defaults were applied.'); }
  }
  return caregivers;
}
export async function getTerminationDefaults({ store, env, start, refresh = false, fetchImpl = fetch }) {
  if (!validCalendarDate(start) || weekStart(start) !== start || start < '2020-01-05' || periodEnd(start, 'weekly') >= today()) throw new AxisCareError('Choose a completed Sunday–Saturday reporting week for termination defaults.', 400);
  if (!axisCareConfigured(env)) return { configured: false, message: 'Automatic terminations are not connected. Set AXISCARE_SITE_NUMBER and AXISCARE_API_TOKEN in Netlify, then redeploy. Manual entry remains available.' };
  const key = terminationCacheKey(env, start), existing = await store.getWithMetadata(key, { type: 'json' });
  const cached = existing?.data;
  if (!refresh && cached?.payloadVersion === 1 && cached.method === TERMINATION_METHOD && freshCache(cached, 6 * 60 * 60 * 1000)) return { ...cached, cached: true };
  const caregivers = await fetchCaregivers(env, fetchImpl);
  const result = { ...calculateWeeklyTerminations(caregivers, start), configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString() };
  await store.setJSON(key, result); // Counts and review reasons only; never caregiver records.
  return { ...result, cached: false };
}
export async function getRetentionDefaults({ store, env, month, refresh = false, fetchImpl = fetch }) {
  const start = typeof month === 'string' ? month + '-01' : '';
  if (!/^\d{4}-\d{2}$/.test(month || '') || !validCalendarDate(start) || monthStart(start) !== start || start < '2020-01-01' || monthEnd(start) >= today()) throw new AxisCareError('Choose a completed reporting month for retention defaults.', 400);
  if (!axisCareConfigured(env)) return { configured: false, message: 'Automatic retention is not connected. Set AXISCARE_SITE_NUMBER and AXISCARE_API_TOKEN in Netlify, then redeploy. You can still enter counts manually.' };
  const key = retentionCacheKey(env, month), existing = await store.getWithMetadata(key, { type: 'json' });
  const cached = existing?.data;
  if (!refresh && cached?.payloadVersion === 3 && cached.hiring && cached.timeToHire?.method === TIME_TO_HIRE_METHOD && cached.method === 'formal-termination-v1' && freshCache(cached, 6 * 60 * 60 * 1000)) return { ...cached, cached: true };
  const caregivers = await fetchCaregivers(env, fetchImpl);
  let calculation;
  try { calculation = calculateRecruitingDefaults(caregivers, month); } catch { throw new AxisCareError('AxisCare contains conflicting employment dates. Review rehire records or enter counts manually.'); }
  const result = { ...calculation, configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString() };
  await store.setJSON(key, result); // Aggregate-only disposable cache, not a reporting record.
  return { ...result, cached: false };
}
export async function getHiringDefaults({ store, env, start, end, cadence = 'range', refresh = false, fetchImpl = fetch }) {
  if (!['range', 'weekly'].includes(cadence) || !validCalendarDate(start) || !validCalendarDate(end) || start < '2020-01-01' || start > end || end > today()) throw new AxisCareError('Choose a valid hiring date range from 2020 through today.', 400);
  if (cadence === 'weekly' && (weekStart(start) !== start || periodEnd(start, 'weekly') !== end || end >= today())) throw new AxisCareError('Choose a completed Sunday–Saturday reporting week.', 400);
  if (!axisCareConfigured(env)) return { configured: false, message: 'AxisCare is not connected. Enter counts manually or connect AXISCARE_SITE_NUMBER and AXISCARE_API_TOKEN in Netlify.' };
  const key = hiringCacheKey(env, start, end, cadence), existing = await store.getWithMetadata(key, { type: 'json' });
  const cached = existing?.data, ttl = end === today() ? 15 * 60 * 1000 : 6 * 60 * 60 * 1000;
  if (!refresh && cached?.payloadVersion === 2 && cached.timeToHire?.method === TIME_TO_HIRE_METHOD && cached.cadence === cadence && cached.start === start && cached.end === end && cached.hiring && cached.method === 'hire-date-referrals-v1' && freshCache(cached, ttl)) return { ...cached, cached: true };
  const caregivers = await fetchCaregivers(env, fetchImpl);
  let calculation;
  try {
    calculation = cadence === 'weekly' ? calculateWeeklyHiringDefaults(caregivers, start) : { payloadVersion: 2, cadence, start, end, method: 'hire-date-referrals-v1', metrics: {}, hiring: calculateHiring(caregivers, { start, end }), timeToHire: calculateTimeToHire(caregivers, { start, end }) };
  } catch { throw new AxisCareError('AxisCare contains conflicting hiring records. Review the records or enter counts manually.'); }
  const result = { ...calculation, configured: true, source: 'AxisCare', calculatedAt: new Date().toISOString() };
  await store.setJSON(key, result); // Aggregate counts only; no caregiver rows are persisted.
  return { ...result, cached: false };
}
