import { requiredStandaloneVisits, scheduledInstant } from '../public/domain.js';
import { AxisCareError } from './axiscare.mjs';

// Individual visit reads are read-only and bounded separately from parent
// schedule lookups. Names, notes, rates and response bodies never leave here.
export async function readStandaloneVisitSettings({ visits, start, env, fetchImpl, deadline }) {
  const needed = requiredStandaloneVisits(visits, start), settings = [], errors = Object.create(null);
  const lookup = { requested: needed.length, returned: 0, unavailable: 0, requests: 0, limited: Math.max(0, needed.length - 32) };
  const origin = 'https://' + env.AXISCARE_SITE_NUMBER + '.axiscare.com';
  const queue = needed.slice(0, 32);
  let cursor = 0, stop = '';
  const prunedIdentity = row => [row.id, row.clientId, row.caregiverId, scheduledInstant(row.scheduledStartDate), scheduledInstant(row.scheduledEndDate), row.type, row.removed === true];
  async function read(row) {
    const url = new URL('/api/visits/' + encodeURIComponent(row.id), origin);
    lookup.requests++;
    let response;
    try {
      response = await fetchImpl(url.href, { method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + env.AXISCARE_API_TOKEN.trim(), 'X-AxisCare-Api-Version': '2023-10-01' }, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, Math.max(1, deadline - Date.now()))) });
    } catch { throw new AxisCareError('The individual visit read could not be completed.'); }
    if (response.status !== 200) {
      const message = 'AxisCare individual visit read returned HTTP ' + response.status + '.';
      if ([401, 403, 429].includes(response.status)) stop = message + ' Further individual visit reads were stopped.';
      throw new AxisCareError(message);
    }
    let body;
    try { body = await response.json(); } catch { throw new AxisCareError('AxisCare returned unreadable individual visit data.'); }
    // GET /api/visits/{visitId} documents the visit in results, not a list.
    if (body.success === false || !body.results || Array.isArray(body.results) || (body.errors != null && (!Array.isArray(body.errors) || body.errors.some(error => error != null)))) throw new AxisCareError('AxisCare returned incomplete individual visit data.');
    const detail = body.results;
    if (detail.removed != null && typeof detail.removed !== 'boolean') throw new AxisCareError('AxisCare returned an invalid individual visit removal flag.');
    const id = value => Number.isInteger(value) && value >= 0 ? value : undefined;
    const identity = { id: detail.id, clientId: id(detail.client?.id), caregiverId: detail.caregiver === null ? null : id(detail.caregiver?.id), scheduledStartDate: detail.scheduledStartDate, scheduledEndDate: detail.scheduledEndDate, type: detail.type, removed: detail.removed === true };
    if (JSON.stringify(prunedIdentity(identity)) !== JSON.stringify(prunedIdentity(row))) throw new AxisCareError('The individual visit no longer matches the weekly visit data. Refresh and review the report.');
    lookup.returned++;
    // These flags are accepted only when returned explicitly as booleans.
    // GET documentation does not guarantee them; absence is not a false value.
    return { id: row.id, doNotBill: typeof detail.doNotBill === 'boolean' ? detail.doNotBill : undefined, doNotPay: typeof detail.doNotPay === 'boolean' ? detail.doNotPay : undefined };
  }
  async function worker() {
    while (cursor < queue.length && !stop && Date.now() < deadline) {
      const row = queue[cursor++];
      try { settings.push(await read(row)); }
      catch (error) { if (!(error instanceof AxisCareError)) throw error; errors[row.id] = error.message; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  for (const row of needed) if (!settings.some(value => value.id === row.id) && !errors[row.id]) errors[row.id] = stop || (Date.now() >= deadline ? 'Individual visit reads reached the refresh time limit.' : 'Individual visit reads reached the per-refresh limit.');
  lookup.unavailable = needed.length - lookup.returned;
  return { settings, errors, lookup };
}
