import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { defaultConfig, upgradeConfig, validateConfig, validateEntry, entryKey, periodEnd, retentionSources, schedulingSources, marketingSources, terminationSources, overtimeSources } from '../public/domain.js';
import { AxisCareError, axisCareConfigured, getRetentionDefaults, retentionCacheKey, getHiringDefaults, hiringCacheKey, getTerminationDefaults, terminationCacheKey } from './axiscare.mjs';
import { getSchedulingDefaults, schedulingCacheKey } from './axiscare-scheduling.mjs';
import { WelcomeHomeError, welcomeHomeConfigured, getMarketingDefaults, getWelcomeHomeOptions, welcomeHomeCacheKey } from './welcomehome.mjs';
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });
const safeEqual = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('base64url');
const cookieName = 'amada_team_session';
function authenticated(req, secret) {
  const cookie = (req.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (!cookie) return false;
  const parts = cookie.split('.');
  if (parts.length !== 2 || !/^\d+$/.test(parts[0])) return false;
  return Number(parts[0]) > Date.now() && safeEqual(parts[1], sign(parts[0], secret));
}
async function readBody(req) {
  if (!req.headers.get('content-type')?.includes('application/json')) throw Error('Send JSON data.');
  const raw = await req.text();
  if (Buffer.byteLength(raw) > 150000) throw Error('Request is too large.');
  try { return JSON.parse(raw); } catch { throw Error('Invalid JSON.'); }
}
export function createHandler({ getStore, env = process.env, fetchImpl = fetch }) {
  return async req => {
    try {
      const url = new URL(req.url), route = url.pathname;
      const configurationIssues = [];
      if (typeof env.APP_ACCESS_CODE !== 'string' || !env.APP_ACCESS_CODE.trim()) configurationIssues.push({ key: 'APP_ACCESS_CODE', reason: 'missing or blank' });
      if (typeof env.SESSION_SECRET !== 'string' || !env.SESSION_SECRET.trim()) configurationIssues.push({ key: 'SESSION_SECRET', reason: 'missing or blank' });
      else if (env.SESSION_SECRET.length < 32) configurationIssues.push({ key: 'SESSION_SECRET', reason: 'must contain at least 32 characters' });
      if (configurationIssues.length) return json({ error: `Workspace setup needed: ${configurationIssues.map(issue => `${issue.key} ${issue.reason}`).join('; ')}. Check the values for this deploy context and Functions scope in Netlify, then redeploy.`, setup: true, configurationIssues }, 503);
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) return json({ error: 'Method not allowed.' }, 405);
      if (req.method !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'This request must come from your workspace.' }, 403);
      if (route === '/api/session' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.code !== 'string' || !safeEqual(body.code, env.APP_ACCESS_CODE)) return json({ error: 'That team access code is incorrect.' }, 401);
        const expiry = String(Date.now() + 8 * 60 * 60 * 1000);
        return json({ ok: true }, 200, { 'Set-Cookie': `${cookieName}=${expiry}.${sign(expiry, env.SESSION_SECRET)}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=28800` });
      }
      if (route === '/api/session' && req.method === 'DELETE') return json({ ok: true }, 200, { 'Set-Cookie': `${cookieName}=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0` });
      if (!authenticated(req, env.SESSION_SECRET)) return json({ error: 'Enter the shared team access code to open this workspace.' }, 401);
      const store = getStore({ name: env.KPI_STORE_NAME || 'amada-kpi-v1', consistency: 'strong' });
      const configRecord = await store.getWithMetadata('configuration', { type: 'json' });
      const config = upgradeConfig(configRecord?.data ?? defaultConfig());
      if (route === '/api/welcomehome/options' && req.method === 'GET') return json(await getWelcomeHomeOptions({ env, fetchImpl }));
      if (route === '/api/marketing' && ['GET', 'POST'].includes(req.method)) {
        const start = req.method === 'POST' ? (await readBody(req)).start : url.searchParams.get('start');
        return json(await getMarketingDefaults({ store, env, start, settings: config.welcomeHome, refresh: req.method === 'POST', fetchImpl }));
      }
      if (route === '/api/retention' && ['GET', 'POST'].includes(req.method)) {
        const month = req.method === 'POST' ? (await readBody(req)).month : url.searchParams.get('month');
        return json(await getRetentionDefaults({ store, env, month, refresh: req.method === 'POST', fetchImpl }));
      }
      if (route === '/api/hiring' && ['GET', 'POST'].includes(req.method)) {
        const query = req.method === 'POST' ? await readBody(req) : Object.fromEntries(url.searchParams);
        return json(await getHiringDefaults({ store, env, start: query.start, end: query.end, cadence: query.cadence || 'range', refresh: req.method === 'POST', fetchImpl }));
      }
      if (route === '/api/scheduling' && ['GET', 'POST'].includes(req.method)) {
        const start = req.method === 'POST' ? (await readBody(req)).start : url.searchParams.get('start');
        return json(await getSchedulingDefaults({ store, env, start, refresh: req.method === 'POST', fetchImpl }));
      }
      if (route === '/api/terminations' && ['GET', 'POST'].includes(req.method)) {
        const start = req.method === 'POST' ? (await readBody(req)).start : url.searchParams.get('start');
        return json(await getTerminationDefaults({ store, env, start, refresh: req.method === 'POST', fetchImpl }));
      }
      if (route === '/api/state' && req.method === 'GET') {
        const keys = [];
        for await (const page of store.list({ prefix: 'entries/', paginate: true })) keys.push(...page.blobs.map(b => b.key));
        if (keys.length > 5000) return json({ error: 'This workspace exceeds 5,000 reporting records. Add date-paginated loading before importing more records.' }, 422);
        const entries = {};
        for (let i = 0; i < keys.length; i += 12) {
          const records = await Promise.all(keys.slice(i, i + 12).map(async key => ({ key, record: await store.getWithMetadata(key, { type: 'json' }) })));
          for (const { key, record } of records) if (record) entries[key.slice('entries/'.length)] = { ...record.data, revision: record.etag };
        }
        return json({ schemaVersion: 1, config, configRevision: configRecord?.etag ?? null, entries, integrations: { axisCareRetention: axisCareConfigured(env), axisCareScheduling: axisCareConfigured(env), welcomeHome: welcomeHomeConfigured(env) } });
      }
      if (route === '/api/config' && req.method === 'PUT') {
        const body = await readBody(req);
        if ((body.revision ?? null) !== (configRecord?.etag ?? null)) return json({ error: 'Another person changed these settings. Reload the workspace before saving.' }, 409);
        validateConfig(body.config, config);
        const result = await store.setJSON('configuration', body.config, configRecord ? { onlyIfMatch: configRecord.etag } : { onlyIfNew: true });
        if (!result.modified) return json({ error: 'Settings changed while you were editing. Reload and try again.' }, 409);
        return json({ config: body.config, revision: result.etag });
      }
      if (route === '/api/entry' && req.method === 'PUT') {
        const body = await readBody(req);
        if ((body.configRevision ?? null) !== (configRecord?.etag ?? null)) return json({ error: 'KPI settings changed. Reload before saving this report.' }, 409);
        validateEntry(body.entry, config);
        const key = 'entries/' + entryKey(body.entry.roleId, body.entry.cadence, body.entry.start);
        const existing = await store.getWithMetadata(key, { type: 'json' });
        if ((body.revision ?? null) !== (existing?.etag ?? null)) return json({ error: 'Someone updated this report. Your draft is still on screen. Copy it before reloading.' }, 409);
        const goals = { ...(existing?.data.goals ?? {}) };
        for (const m of config.metrics.filter(m => m.roleId === body.entry.roleId && m.cadence === body.entry.cadence)) if (!(m.id in goals)) goals[m.id] = structuredClone(m.goal);
        let sources = {}, schedulingDefaults;
        if (body.entry.roleId === 'recruiting' && axisCareConfigured(env)) {
          const cacheKey = body.entry.cadence === 'monthly' ? retentionCacheKey(env, body.entry.start.slice(0, 7)) : hiringCacheKey(env, body.entry.start, periodEnd(body.entry.start, 'weekly'), 'weekly');
          const cachedDefaults = await store.getWithMetadata(cacheKey, { type: 'json' });
          sources = retentionSources(body.entry.values, cachedDefaults?.data);
        }
        if (body.entry.roleId === 'scheduling' && body.entry.cadence === 'weekly' && axisCareConfigured(env)) {
          const cachedDefaults = await store.getWithMetadata(schedulingCacheKey(env, body.entry.start), { type: 'json' });
          schedulingDefaults = cachedDefaults?.data;
          sources = schedulingSources(body.entry.values, schedulingDefaults);
          const cachedTerminations = await store.getWithMetadata(terminationCacheKey(env, body.entry.start), { type: 'json' });
          sources = { ...sources, ...terminationSources(body.entry.values, cachedTerminations?.data) };
        }
        if (body.entry.roleId === 'scheduling' && body.entry.cadence === 'weekly') sources = { ...sources, ...overtimeSources(body.entry.values, body.entry.overtimeInputs, undefined, schedulingDefaults, body.entry.overtimeBasis) };
        if (body.entry.roleId === 'marketing' && body.entry.cadence === 'weekly' && welcomeHomeConfigured(env)) {
          const cachedDefaults = await store.getWithMetadata(welcomeHomeCacheKey(env, body.entry.start, config.welcomeHome), { type: 'json' });
          sources = marketingSources(body.entry.values, cachedDefaults?.data);
        }
        const entry = { roleId: body.entry.roleId, cadence: body.entry.cadence, start: body.entry.start, values: body.entry.values, notes: body.entry.notes, goals, updatedAt: new Date().toISOString(), retentionSources: sources };
        if (body.entry.overtimeInputs != null) entry.overtimeInputs = { payrollHours: body.entry.overtimeInputs.payrollHours, billableHours: body.entry.overtimeInputs.billableHours };
        if (body.entry.overtimeBasis != null) entry.overtimeBasis = body.entry.overtimeBasis;
        const result = await store.setJSON(key, entry, existing ? { onlyIfMatch: existing.etag } : { onlyIfNew: true });
        if (!result.modified) return json({ error: 'Someone saved this report first. Copy your draft, reload, and reconcile the changes.' }, 409);
        return json({ entry: { ...entry, revision: result.etag } });
      }
      return json({ error: 'Endpoint not found.' }, 404);
    } catch (error) {
      if (error instanceof AxisCareError || error instanceof WelcomeHomeError) return json({ error: error.message }, error.status);
      if (error instanceof SyntaxError || /Invalid|must|cannot|need|check|use |Use |Enter |Archive|archive|Source|Keep |For a |Percentage|Send |too large|KPI|Goal|Description|Ratio|Quarterly|Percentages|Weeks|Source-of-hire/.test(error.message)) return json({ error: error.message }, 400);
      console.error('KPI API failed', error);
      return json({ error: 'The shared database is temporarily unavailable. Your draft is still on screen. Please try again.' }, 500);
    }
  };
}
