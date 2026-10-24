// ============================================
// worker-prefs-routes.test.js — the REAL worker entry point.
//
// The form routes must be reached before the webhook's own checks, which answer
// 403 to any GET that is not WhatsApp's verification and 401 to any POST without
// a valid WhatsApp signature. And adding them must not change the webhook.
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../worker.js';
import { makeBackend, makeEnv, baseUser, liveSession } from './helpers/fake-backend.js';

const ORIGIN = 'https://prefs.example.com';
let backend;
let env;
const ctx = { waitUntil: () => {} };

function setup(envOver = {}, sessions = [liveSession()]) {
  backend = makeBackend({ users: [baseUser()], sessions });
  env = makeEnv({ VERIFY_TOKEN: 'vt', APP_SECRET: 'app-secret', ...envOver });
  vi.stubGlobal('fetch', backend.fetchMock);
}
beforeEach(() => setup());
afterEach(() => vi.unstubAllGlobals());

const get = (path) => worker.fetch(new Request(`${ORIGIN}${path}`), env, ctx);
const post = (path, body, headers = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
}), env, ctx);

describe('the form routes are reached before the webhook checks', () => {
  it('GET /prefs is served (not the webhook\'s 403)', async () => {
    const res = await get('/prefs?token=tok-live');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('name="k"');
  });

  it('POST /api/prefs works with NO WhatsApp signature even though APP_SECRET is set (not the webhook\'s 401)', async () => {
    const res = await post('/api/prefs', { v: 2, token: 'tok-live', checked: ['potato'] }, { Origin: ORIGIN });
    expect(res.status).toBe(200);
    expect(backend.state.users[0].restrictions).toEqual(['potato']);
  });

  it('with the switch off both routes are 404', async () => {
    setup({ PREFS_ENABLED: 'false' });
    expect((await get('/prefs?token=tok-live')).status).toBe(404);
    expect((await post('/api/prefs', { token: 'tok-live', checked: [] }, { Origin: ORIGIN })).status).toBe(404);
  });
});

describe('the webhook is untouched', () => {
  it('WhatsApp\'s verification handshake still works', async () => {
    const res = await get('/?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=abc123');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('abc123');
  });

  it('a wrong verify token, or any other GET, is still 403', async () => {
    expect((await get('/?hub.mode=subscribe&hub.verify_token=WRONG&hub.challenge=x')).status).toBe(403);
    expect((await get('/')).status).toBe(403);
    expect((await get('/anything-else')).status).toBe(403);
    expect((await get('/api/prefs')).status).toBe(403); // GET on the API path is not the form
  });

  it('an unsigned webhook POST is still 401', async () => {
    expect((await post('/', { entry: [] })).status).toBe(401);
    expect((await post('/prefs', { entry: [] })).status).toBe(401); // POST /prefs is not a form route
  });

  it('the verification handshake works with the switch off too', async () => {
    setup({ PREFS_ENABLED: 'false' });
    expect(await (await get('/?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=zz')).text()).toBe('zz');
  });
});

describe('the 15-minute job purges old form links', () => {
  const oldRow = (extra = {}) => liveSession({
    token: 'ancient', expires_at: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString(), ...extra,
  });
  const cron = () => worker.scheduled({ cron: '*/15 * * * *' }, env, ctx);

  it('purges rows 7+ days past expiry, even when the reminder lock is held (it runs first)', async () => {
    setup({}, [liveSession(), oldRow()]);
    await env.KV.put('reminder:lock', '1');
    await cron();
    expect(backend.state.prefs_sessions.map((r) => r.token)).toEqual(['tok-live']);
  });

  it('does nothing, and does not even touch the table, while the switch is off', async () => {
    setup({ PREFS_ENABLED: 'false' }, [oldRow()]);
    await env.KV.put('reminder:lock', '1');
    await cron();
    expect(backend.state.prefs_sessions).toHaveLength(1);
    expect(backend.state.requests.filter((r) => r.table === 'prefs_sessions')).toEqual([]);
  });

  it('a failing purge never blocks the job', async () => {
    setup({}, [oldRow()]);
    await env.KV.put('reminder:lock', '1');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    await expect(cron()).resolves.toBeUndefined();
  });
});
