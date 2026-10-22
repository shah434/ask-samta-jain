// ============================================
// database-prefs.test.js — the database.js / whatsapp.js changes the
// preferences feature depends on, against the fake backend.
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  fetchProfile, updateUser, updateUserVerified, deleteUser, profileSelectFields,
  PROFILE_BASE_FIELDS, PROFILE_SELECT_FIELDS,
} from '../src/database.js';
import { sendMessage } from '../src/whatsapp.js';
import { makeBackend, makeEnv, baseUser, liveSession, PHONE } from './helpers/fake-backend.js';

let backend;
let env;
function setup(opts = {}, envOver = {}) {
  backend = makeBackend({ users: [baseUser()], sessions: [], ...opts });
  env = makeEnv(envOver);
  vi.stubGlobal('fetch', backend.fetchMock);
}
beforeEach(() => setup());
afterEach(() => vi.unstubAllGlobals());

describe('profile field list', () => {
  it('the base fields are the four that always existed; the new two are added by migration 004', () => {
    expect(PROFILE_BASE_FIELDS).toEqual(['strictness', 'community', 'city', 'language']);
    expect(PROFILE_SELECT_FIELDS).toEqual([...PROFILE_BASE_FIELDS, 'restrictions', 'restrictions_set_at']);
  });

  it('the new columns are only selected when the switch is not "false"', () => {
    expect(profileSelectFields({ PREFS_ENABLED: 'false' })).toEqual(PROFILE_BASE_FIELDS);
    expect(profileSelectFields({})).toEqual(PROFILE_BASE_FIELDS);
    expect(profileSelectFields({ PREFS_ENABLED: 'testers' })).toEqual(PROFILE_SELECT_FIELDS);
    expect(profileSelectFields({ PREFS_ENABLED: 'true' })).toEqual(PROFILE_SELECT_FIELDS);
  });
});

describe('fetchProfile and the deploy-before-migration case', () => {
  it('switch off: works even though migration 004 has not been run', async () => {
    setup({}, { PREFS_ENABLED: 'false' });
    backend.state.missingColumns = ['restrictions', 'restrictions_set_at'];
    const profile = await fetchProfile(PHONE, env);
    expect(profile).toMatchObject({ exists: true, community: 'jain', language: 'en', city: 'Austin' });
    expect('restrictions' in profile).toBe(false);
  });

  it('switch on: returns the new columns', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: '2026-10-21T00:00:00Z' })] }, { PREFS_ENABLED: 'true' });
    const profile = await fetchProfile(PHONE, env);
    expect(profile.restrictions).toEqual(['potato']);
    expect(profile.restrictions_set_at).toBe('2026-10-21T00:00:00Z');
  });

  it('switch on but migration missing: undefined (the caller falls back to KV) — the failure the switch-off path avoids', async () => {
    setup({}, { PREFS_ENABLED: 'true' });
    backend.state.missingColumns = ['restrictions'];
    expect(await fetchProfile(PHONE, env)).toBeUndefined();
  });

  it('a missing row is { exists: false }', async () => {
    setup({ users: [] });
    expect(await fetchProfile(PHONE, env)).toEqual({ exists: false });
  });
});

describe('updateUser (unchanged behaviour)', () => {
  it('a profile field invalidates the cached user', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    await updateUser(PHONE, { city: 'Pune' }, env);
    expect(env.KV.store.has(`user:${PHONE}`)).toBe(false);
  });

  it('the new restrictions columns also invalidate the cache (so another edge cannot serve the old list)', async () => {
    for (const fields of [{ restrictions: ['potato'] }, { restrictions_set_at: '2026-10-21T00:00:00Z' }]) {
      await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
      await updateUser(PHONE, fields, env);
      expect(env.KV.store.has(`user:${PHONE}`), JSON.stringify(fields)).toBe(false);
    }
  });

  it('a history field is merged into the cached user instead', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    await updateUser(PHONE, { history_1_q: 'hello' }, env);
    expect(JSON.parse(env.KV.store.get(`user:${PHONE}`)).history_1_q).toBe('hello');
  });

  it('still returns nothing and does not throw on a failed write', async () => {
    backend.state.failUsersPatch = true;
    await expect(updateUser(PHONE, { city: 'Pune' }, env)).resolves.toBeUndefined();
  });
});

describe('updateUserVerified', () => {
  it('returns { ok: true, row } with the stored row, and writes it', async () => {
    const result = await updateUserVerified(PHONE, { restrictions: ['potato'], language: 'hi' }, env);
    expect(result.ok).toBe(true);
    expect(result.row).toMatchObject({ phone_number: PHONE, restrictions: ['potato'], language: 'hi' });
    expect(backend.state.users[0].restrictions).toEqual(['potato']);
  });

  it('asks Supabase for the stored row back', async () => {
    await updateUserVerified(PHONE, { city: 'Pune' }, env);
    const [, init] = backend.fetchMock.mock.calls[0];
    expect(init.headers.Prefer).toBe('return=representation');
    expect(init.method).toBe('PATCH');
  });

  it('invalidates the cached user after a good write', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    await updateUserVerified(PHONE, { restrictions: [] }, env);
    expect(env.KV.store.has(`user:${PHONE}`)).toBe(false);
  });

  it('not ok on an HTTP error, and the cache is left alone', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    backend.state.failUsersPatch = true;
    expect(await updateUserVerified(PHONE, { restrictions: [] }, env)).toEqual({ ok: false, row: null });
    expect(env.KV.store.has(`user:${PHONE}`)).toBe(true);
  });

  it('not ok when no row matched (nothing was written)', async () => {
    backend.state.emptyUsersPatch = true;
    expect(await updateUserVerified(PHONE, { restrictions: [] }, env)).toEqual({ ok: false, row: null });
  });

  it('not ok, never throws, when the network is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await updateUserVerified(PHONE, { restrictions: [] }, env)).toEqual({ ok: false, row: null });
  });

  it('not ok when the column does not exist (migration 004 not run)', async () => {
    backend.state.missingColumns = ['restrictions'];
    expect(await updateUserVerified(PHONE, { restrictions: [] }, env)).toEqual({ ok: false, row: null });
  });
});

describe('deleteUser removes the form links too', () => {
  it('deletes the user, their live AND spent links, and leaves other people\'s alone', async () => {
    setup({ sessions: [
      liveSession({ token: 'mine-live' }),
      liveSession({ token: 'mine-used', completed_at: new Date().toISOString() }),
      liveSession({ token: 'theirs', phone_number: '19995550000' }),
    ] });
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    await deleteUser(PHONE, env);
    expect(backend.state.users).toHaveLength(0);
    expect(backend.state.prefs_sessions.map((r) => r.token)).toEqual(['theirs']);
    expect(env.KV.store.has(`user:${PHONE}`)).toBe(false);
  });

  it('keeps the links if the account could not be deleted (the account still exists)', async () => {
    setup({ sessions: [liveSession({ token: 'mine' })] });
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      if (init.method === 'DELETE' && String(url).includes('/users')) return new Response('boom', { status: 500 });
      return backend.fetchMock(url, init);
    }));
    await deleteUser(PHONE, env);
    expect(backend.state.prefs_sessions.map((r) => r.token)).toEqual(['mine']);
  });

  it('does not break deletion when the sessions table is missing (migration 005 not run)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
      if (String(url).includes('/prefs_sessions')) return new Response('{"message":"no such table"}', { status: 404 });
      return backend.fetchMock(url, init);
    }));
    await deleteUser(PHONE, env);
    expect(backend.state.users).toHaveLength(0);
  });
});

describe('sendMessage reports whether WhatsApp accepted it', () => {
  it('true when accepted', async () => {
    expect(await sendMessage(PHONE, 'hello', env)).toBe(true);
    expect(backend.state.sent[0]).toMatchObject({ to: PHONE, body: 'hello' });
  });
  it('false when WhatsApp refuses', async () => {
    backend.state.failSend = true;
    expect(await sendMessage(PHONE, 'hello', env)).toBe(false);
  });
  it('false, and nothing sent, for an empty message', async () => {
    expect(await sendMessage(PHONE, '   ', env)).toBe(false);
    expect(await sendMessage(PHONE, '', env)).toBe(false);
    expect(backend.state.sent).toHaveLength(0);
  });
});
