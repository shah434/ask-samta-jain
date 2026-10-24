// ============================================
// prefs-session.test.js — the one-time link lifecycle, against a fake Supabase.
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createOrReuseSession, lookupSession, sessionIsLive, leaseSession, releaseSession,
  commitSession, purgeExpiredSessions, deleteSessionsForPhone, buildPrefsLink,
  SESSION_TTL_MS, PURGE_GRACE_MS,
} from '../src/prefs-session.js';
import { makeBackend, makeEnv, liveSession, PHONE } from './helpers/fake-backend.js';

let backend;
let env;
const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

function setup(sessions = []) {
  backend = makeBackend({ sessions });
  env = makeEnv();
  vi.stubGlobal('fetch', backend.fetchMock);
}
beforeEach(() => setup());
afterEach(() => vi.unstubAllGlobals());

describe('buildPrefsLink', () => {
  it('builds the ?token= link on the configured origin', () => {
    expect(buildPrefsLink({ PREFS_ORIGIN: 'https://prefs.example.com' }, 'abc')).toBe('https://prefs.example.com/prefs?token=abc');
    expect(buildPrefsLink({ PREFS_ORIGIN: 'https://prefs.example.com///' }, 'a b')).toBe('https://prefs.example.com/prefs?token=a%20b');
  });
  it('is null without an origin or a token, never a half-built URL', () => {
    expect(buildPrefsLink({}, 'abc')).toBeNull();
    expect(buildPrefsLink({ PREFS_ORIGIN: '  ' }, 'abc')).toBeNull();
    expect(buildPrefsLink({ PREFS_ORIGIN: 'https://x.test' }, '')).toBeNull();
    expect(buildPrefsLink(undefined, 'abc')).toBeNull();
  });
});

describe('sessionIsLive', () => {
  it('live only when not completed and not expired', () => {
    expect(sessionIsLive(liveSession())).toBe(true);
    expect(sessionIsLive(null)).toBe(false);
    expect(sessionIsLive(liveSession({ completed_at: new Date().toISOString() }))).toBe(false);
    expect(sessionIsLive(liveSession({ expires_at: hoursFromNow(-1) }))).toBe(false);
    expect(sessionIsLive(liveSession({ expires_at: null }))).toBe(false);
  });
  it('a leased (save in flight) link still counts as live', () => {
    expect(sessionIsLive(liveSession({ leased_at: new Date().toISOString() }))).toBe(true);
  });
});

describe('createOrReuseSession', () => {
  it('creates a random token that expires in 12 hours', async () => {
    const before = Date.now();
    const token = await createOrReuseSession(PHONE, env);
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    const row = backend.state.prefs_sessions[0];
    expect(row.token).toBe(token);
    expect(row.phone_number).toBe(PHONE);
    expect(row.completed_at).toBeNull();
    const ttl = new Date(row.expires_at).getTime() - before;
    expect(ttl).toBeGreaterThan(SESSION_TTL_MS - 5000);
    expect(ttl).toBeLessThanOrEqual(SESSION_TTL_MS + 5000);
  });

  it('REUSES a live unused link instead of replacing it (a page still being edited stays valid)', async () => {
    setup([liveSession({ token: 'first' })]);
    const token = await createOrReuseSession(PHONE, env);
    expect(token).toBe('first');
    expect(backend.state.prefs_sessions).toHaveLength(1);
  });

  it('does not extend the reused link\'s expiry', async () => {
    const expiry = hoursFromNow(1);
    setup([liveSession({ token: 'first', expires_at: expiry })]);
    await createOrReuseSession(PHONE, env);
    expect(backend.state.prefs_sessions[0].expires_at).toBe(expiry);
  });

  it('does not reuse a completed or an expired link', async () => {
    setup([
      liveSession({ token: 'used', completed_at: new Date().toISOString() }),
      liveSession({ token: 'old', expires_at: hoursFromNow(-2) }),
    ]);
    const token = await createOrReuseSession(PHONE, env);
    expect(['used', 'old']).not.toContain(token);
    expect(backend.state.prefs_sessions).toHaveLength(3);
  });

  it('does not reuse another person\'s link', async () => {
    setup([liveSession({ token: 'theirs', phone_number: '19995550000' })]);
    const token = await createOrReuseSession(PHONE, env);
    expect(token).not.toBe('theirs');
  });

  it('returns the newest live link if there are several', async () => {
    setup([
      liveSession({ token: 'older', created_at: hoursFromNow(-3) }),
      liveSession({ token: 'newer', created_at: hoursFromNow(-1) }),
    ]);
    expect(await createOrReuseSession(PHONE, env)).toBe('newer');
  });

  it('returns null (never throws) when Supabase is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down'); }));
    expect(await createOrReuseSession(PHONE, env)).toBeNull();
  });

  it('returns null when the table is missing (migration 005 not run)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"relation does not exist"}', { status: 404 })));
    expect(await createOrReuseSession(PHONE, env)).toBeNull();
  });

  it('stores only a token, a phone number and timestamps (nothing personal)', async () => {
    await createOrReuseSession(PHONE, env);
    expect(Object.keys(backend.state.prefs_sessions[0]).sort()).toEqual(
      ['completed_at', 'created_at', 'expires_at', 'leased_at', 'phone_number', 'token']
    );
  });
});

describe('lookupSession', () => {
  it('finds a row by token', async () => {
    setup([liveSession()]);
    expect((await lookupSession('tok-live', env)).phone_number).toBe(PHONE);
  });

  it('ALWAYS queries, even for a malformed token (no early return that answers faster)', async () => {
    for (const token of ['nope', '', null, undefined, '../../etc', 'a'.repeat(5000)]) {
      backend.fetchMock.mockClear();
      expect(await lookupSession(token, env)).toBeNull();
      expect(backend.fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('returns expired and used rows as they are (callers use sessionIsLive)', async () => {
    setup([liveSession({ token: 'e', expires_at: hoursFromNow(-1) })]);
    expect((await lookupSession('e', env)).token).toBe('e');
  });

  it('null on an HTTP error or a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    expect(await lookupSession('t', env)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await lookupSession('t', env)).toBeNull();
  });
});

describe('lease → commit / release', () => {
  beforeEach(() => setup([liveSession()]));

  it('the first lease succeeds and a second is refused (double tap, second tab)', async () => {
    expect((await leaseSession('tok-live', env)).leased_at).toBeTruthy();
    expect(await leaseSession('tok-live', env)).toBeNull();
  });

  it('two concurrent leases: exactly one wins', async () => {
    const [a, b] = await Promise.all([leaseSession('tok-live', env), leaseSession('tok-live', env)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });

  it('release gives the link back, so a failed save can retry on the same link', async () => {
    await leaseSession('tok-live', env);
    await releaseSession('tok-live', env);
    expect(backend.state.prefs_sessions[0].leased_at).toBeNull();
    expect(await leaseSession('tok-live', env)).toBeTruthy();
  });

  it('commit marks it used, and a used link cannot be leased again', async () => {
    await leaseSession('tok-live', env);
    expect(await commitSession('tok-live', env)).toBe(true);
    expect(backend.state.prefs_sessions[0].completed_at).toBeTruthy();
    expect(sessionIsLive(await lookupSession('tok-live', env))).toBe(false);
    expect(await leaseSession('tok-live', env)).toBeNull();
  });

  it('an expired link cannot be leased', async () => {
    setup([liveSession({ expires_at: hoursFromNow(-1) })]);
    expect(await leaseSession('tok-live', env)).toBeNull();
  });

  it('leasing an unknown token gives nothing and touches nothing', async () => {
    expect(await leaseSession('nope', env)).toBeNull();
    expect(backend.state.prefs_sessions[0].leased_at).toBeNull();
  });

  it('failures are swallowed into null / false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await leaseSession('t', env)).toBeNull();
    expect(await releaseSession('t', env)).toBe(false);
    expect(await commitSession('t', env)).toBe(false);
  });
});

describe('purge and delete', () => {
  it('purge removes only rows more than 7 days past expiry', async () => {
    const day = 24 * 3600 * 1000;
    setup([
      liveSession({ token: 'fresh' }),
      liveSession({ token: 'just-expired', expires_at: new Date(Date.now() - 3600 * 1000).toISOString() }),
      liveSession({ token: 'six-days', expires_at: new Date(Date.now() - 6 * day).toISOString() }),
      liveSession({ token: 'eight-days', expires_at: new Date(Date.now() - 8 * day).toISOString() }),
      liveSession({ token: 'ancient', expires_at: new Date(Date.now() - 400 * day).toISOString() }),
    ]);
    expect(await purgeExpiredSessions(env)).toBe(true);
    expect(backend.state.prefs_sessions.map((r) => r.token).sort()).toEqual(['fresh', 'just-expired', 'six-days']);
    expect(PURGE_GRACE_MS).toBe(7 * day);
  });

  it('deleteSessionsForPhone removes that phone\'s links (live and spent) and nobody else\'s', async () => {
    setup([
      liveSession({ token: 'a' }),
      liveSession({ token: 'b', completed_at: new Date().toISOString() }),
      liveSession({ token: 'c', phone_number: '19995550000' }),
    ]);
    expect(await deleteSessionsForPhone(PHONE, env)).toBe(true);
    expect(backend.state.prefs_sessions.map((r) => r.token)).toEqual(['c']);
  });

  it('both are false, not thrown, when Supabase fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await purgeExpiredSessions(env)).toBe(false);
    expect(await deleteSessionsForPhone(PHONE, env)).toBe(false);
  });
});
