// ============================================
// prefs-route.test.js — GET /prefs and POST /api/prefs end to end, against a
// fake Supabase + WhatsApp + KV (tests/helpers/fake-backend.js).
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { handlePrefsPage, handlePrefsApi } from '../src/prefs-route.js';
import { makeBackend, makeEnv, baseUser, liveSession, PHONE } from './helpers/fake-backend.js';
import { hashPhone } from '../src/utils.js';
import { EDITABLE, ROOT_KEYS, EGGS_OPTION_SINCE, EGGS_OPTION_SINCE_MS, effectiveRestrictions } from '../src/restrictions.js';

const ORIGIN = 'https://prefs.example.com';
let backend;
let env;
let pending;
let ctx;

function setup({ users = [baseUser()], sessions = [liveSession()], envOver = {} } = {}) {
  backend = makeBackend({ users, sessions });
  env = makeEnv(envOver);
  pending = [];
  ctx = { waitUntil: (p) => pending.push(p) };
  vi.stubGlobal('fetch', backend.fetchMock);
}
const flush = () => Promise.all(pending);
beforeEach(() => setup());
afterEach(() => vi.unstubAllGlobals());

const getReq = (token, headers = {}) => new Request(`${ORIGIN}/prefs?token=${encodeURIComponent(token)}`, { headers });
const postReq = (body, headers = {}) => new Request(`${ORIGIN}/api/prefs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const page = async (token, headers) => {
  const res = await handlePrefsPage(getReq(token, headers), env, ctx);
  return { res, html: await res.text() };
};
// Like the real page, a save says it comes from the current page (v: 2, which shows the
// Eggs box). Pass { v: 1 } or omit it explicitly to simulate a page opened earlier.
const save = async (body, headers) => {
  const withVersion = body && typeof body === 'object' && !Array.isArray(body) && !('v' in body) ? { v: 2, ...body } : body;
  const res = await handlePrefsApi(postReq(withVersion, headers), env, ctx);
  return { res, json: await res.json().catch(() => null) };
};
const sessionRow = () => backend.state.prefs_sessions[0];
const userRow = () => backend.state.users[0];

// ───────────────────────────────────────────── GET /prefs

describe('GET /prefs — the page', () => {
  it('404 while the switch is off', async () => {
    setup({ envOver: { PREFS_ENABLED: 'false' } });
    expect((await page('tok-live')).res.status).toBe(404);
    setup({ envOver: { PREFS_ENABLED: undefined } });
    expect((await page('tok-live')).res.status).toBe(404);
  });

  it('serves the form for a live link, with the strict security headers', async () => {
    const { res, html } = await page('tok-live');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/text\/html/);
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const csp = res.headers.get('Content-Security-Policy');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(html).toContain('name="k"');
  });

  it('the token on the page comes from the database row', async () => {
    const { html } = await page('tok-live');
    expect(html).toContain('"token":"tok-live"');
  });

  it('never puts the phone number on the page', async () => {
    const { html } = await page('tok-live');
    expect(html).not.toContain(PHONE);
    expect(html).not.toContain(await hashPhone(PHONE));
  });

  it('pre-ticks a saved list', async () => {
    setup({ users: [baseUser({ restrictions: ['potato', 'honey'] })] });
    const { html } = await page('tok-live');
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['honey', 'potato']);
  });

  it('pre-ticks a list derived from an existing user\'s level (nothing changes for them)', async () => {
    setup({ users: [baseUser({ strictness: 'moderate' })] });
    const { html } = await page('tok-live');
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['eggs', 'garlic', 'honey', 'mushroom', 'onion', 'potato', 'unclear_source']);
  });

  it('a new user\'s form opens with nothing ticked', async () => {
    const { html } = await page('tok-live');
    expect(html).not.toMatch(/ checked>/);
  });

  it('opens in the user\'s language', async () => {
    setup({ users: [baseUser({ language: 'gu' })] });
    expect((await page('tok-live')).html).toContain('<html lang="gu">');
    setup({ users: [baseUser({ language: 'klingon' })] });
    expect((await page('tok-live')).html).toContain('<html lang="en">');
  });

  it('reads the profile fresh from Supabase, not the stale KV copy', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser({ restrictions: ['honey'] })));
    userRow().restrictions = ['potato']; // changed since KV was written
    const { html } = await page('tok-live');
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked).toEqual(['potato']);
  });

  it('unknown, expired, used and malformed links all get the SAME page', async () => {
    setup({ sessions: [
      liveSession({ token: 'expired', expires_at: new Date(Date.now() - 3600 * 1000).toISOString() }),
      liveSession({ token: 'used', completed_at: new Date().toISOString() }),
    ] });
    const bodies = [];
    for (const t of ['unknown', 'expired', 'used', '', '../x', 'a'.repeat(3000)]) {
      const { res, html } = await page(t);
      expect(res.status, t).toBe(200);
      bodies.push(html);
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toContain('active any more');
    expect(bodies[0]).toContain('wa.me/19387770555?text=change%20my%20preferences');
  });

  it('a missing token still does the lookup', async () => {
    backend.fetchMock.mockClear();
    await handlePrefsPage(new Request(`${ORIGIN}/prefs`), env, ctx);
    expect(backend.state.requests.some((r) => r.table === 'prefs_sessions' && r.method === 'GET')).toBe(true);
  });

  it('a BAPS user\'s link is dead', async () => {
    setup({ users: [baseUser({ community: 'baps' })] });
    expect((await page('tok-live')).html).toContain('active any more');
  });

  it('a link for a deleted account is dead', async () => {
    setup({ users: [] });
    expect((await page('tok-live')).html).toContain('active any more');
  });

  it('opening the page changes nothing: the link is not used up (a preview bot cannot burn it)', async () => {
    await page('tok-live', { 'User-Agent': 'WhatsApp/2.23.20.0' });
    await page('tok-live');
    expect(sessionRow().leased_at).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
    expect(backend.state.requests.filter((r) => r.method !== 'GET' && r.table !== 'events')).toEqual([]);
  });

  it('logs prefs_opened for a person, but not for WhatsApp\'s preview bot', async () => {
    await page('tok-live', { 'User-Agent': 'WhatsApp/2.23.20.0 A' });
    await flush();
    expect(backend.state.events).toHaveLength(0);
    await page('tok-live', { 'User-Agent': 'Mozilla/5.0 (iPhone)' });
    await flush();
    expect(backend.state.events).toHaveLength(1);
    expect(backend.state.events[0]).toMatchObject({ journey: 'prefs_opened', message_type: 'web', community: 'jain' });
    expect(backend.state.events[0].phone_hash).toBe(await hashPhone(PHONE));
    expect(JSON.stringify(backend.state.events)).not.toContain(PHONE);
  });

  it('the dead page logs nothing', async () => {
    await page('nope');
    await flush();
    expect(backend.state.events).toHaveLength(0);
  });
});

// ───────────────────────────────────────────── POST /api/prefs

describe('POST /api/prefs — request checks', () => {
  it('404 while the switch is off', async () => {
    setup({ envOver: { PREFS_ENABLED: 'false' } });
    expect((await save({ token: 'tok-live', checked: [] })).res.status).toBe(404);
    expect(userRow().restrictions).toBeNull();
  });

  it('403 without a same-origin Origin header', async () => {
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: 'not a url' }]) {
      const { res } = await save({ token: 'tok-live', checked: ['potato'] }, headers);
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
    // no Origin at all
    const req = new Request(`${ORIGIN}/api/prefs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'tok-live', checked: ['potato'] }),
    });
    expect((await handlePrefsApi(req, env, ctx)).status).toBe(403);
    expect(userRow().restrictions).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
  });

  it('403 unless the body is JSON', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', '']) {
      const { res } = await save({ token: 'tok-live', checked: [] }, { 'Content-Type': type });
      expect(res.status, type).toBe(403);
    }
  });

  it('400 for broken JSON, a non-object, or no checked array — and the link survives', async () => {
    for (const body of ['not json', '[]', 'null', '"x"', JSON.stringify({ token: 'tok-live' }),
      JSON.stringify({ token: 'tok-live', checked: 'potato' }), JSON.stringify({ token: 'tok-live', checked: { 0: 'potato' } })]) {
      const { res, json } = await save(body);
      expect(res.status, body).toBe(400);
      expect(json.reason).toBe('bad_payload');
    }
    // a bad request must never burn a good link
    expect(sessionRow().leased_at).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
    expect(userRow().restrictions).toBeNull();
    expect((await save({ token: 'tok-live', checked: ['potato'] })).res.status).toBe(200);
  });

  it('the old wrong-key payload from the sibling app\'s bug is rejected without consuming the link', async () => {
    expect((await save({ token: 'tok-live', screen2: 'Jain' })).res.status).toBe(400);
    expect(sessionRow().completed_at).toBeNull();
  });

  it('413 for an oversized body', async () => {
    const { res } = await save({ token: 'tok-live', checked: [], pad: 'x'.repeat(9000) });
    expect(res.status).toBe(413);
    expect(sessionRow().completed_at).toBeNull();
  });

  it('410 for unknown, expired and used tokens', async () => {
    setup({ sessions: [
      liveSession({ token: 'expired', expires_at: new Date(Date.now() - 1000).toISOString() }),
      liveSession({ token: 'used', completed_at: new Date().toISOString() }),
    ] });
    for (const token of ['unknown', 'expired', 'used', undefined, null, 5]) {
      const { res, json } = await save({ token, checked: ['potato'] });
      expect(res.status, String(token)).toBe(410);
      expect(json).toEqual({ ok: false, reason: 'expired' });
    }
    expect(userRow().restrictions).toBeNull();
  });
});

describe('POST /api/prefs — a successful save', () => {
  it('writes the list, the fallback level, the language and the time, and uses the link up', async () => {
    const { res, json } = await save({ token: 'tok-live', checked: ['onion', 'garlic', 'potato', 'mushroom', 'honey'], lang: 'hi' });
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, messageSent: true, waLink: 'https://wa.me/19387770555?text=change%20my%20preferences' });
    const u = userRow();
    expect(u.restrictions).toEqual(['onion', 'garlic', 'potato', 'mushroom', 'honey']);
    expect(u.strictness).toBe('moderate'); // the loosest level at least as strict as this list
    expect(u.language).toBe('hi');
    expect(new Date(u.restrictions_set_at).getTime()).toBeGreaterThan(Date.now() - 5000);
    expect(sessionRow().completed_at).toBeTruthy();
  });

  it('keeps catalog order, drops duplicates, unknown keys, locked foods and non-strings', async () => {
    await save({ token: 'tok-live', checked: ['honey', 'potato', 'potato', 'meat_fish', 'alcohol', 'animal_derived', 'made_up', 7, null, {}, 'ginger_turmeric'] });
    expect(userRow().restrictions).toEqual(['potato', 'honey']);
  });

  it('every editable key can be saved', async () => {
    await save({ token: 'tok-live', checked: [...EDITABLE].reverse() });
    expect(userRow().restrictions).toEqual(EDITABLE);
    expect(userRow().strictness).toBe('strict');
  });

  it('an empty list is a real answer: saved as [], fallback level flex', async () => {
    const { json } = await save({ token: 'tok-live', checked: [] });
    expect(json.ok).toBe(true);
    expect(userRow().restrictions).toEqual([]);
    expect(userRow().strictness).toBe('flex');
  });

  it('fallback level is never more lenient than the list', async () => {
    await save({ token: 'tok-live', checked: ['dairy'] }); // no level covers it
    expect(userRow().strictness).toBe('strict');
  });

  it('keeps the stored language when lang is missing or invalid', async () => {
    setup({ users: [baseUser({ language: 'gu' })] });
    await save({ token: 'tok-live', checked: [], lang: 'klingon' });
    expect(userRow().language).toBe('gu');
    setup({ users: [baseUser({ language: 'gu' })] });
    await save({ token: 'tok-live', checked: [] });
    expect(userRow().language).toBe('gu');
  });

  it('sends the WhatsApp confirmation to the user, listing both sides', async () => {
    await save({ token: 'tok-live', checked: ['onion', 'garlic', 'potato'] });
    expect(backend.state.sent).toHaveLength(1);
    const msg = backend.state.sent[0];
    expect(msg.to).toBe(PHONE);
    expect(msg.body).toContain("I'll flag: Onion, Garlic, Potato.");
    expect(msg.body).toContain("I won't flag: Mushrooms,");
    expect(msg.body).toContain('*change my preferences*');
  });

  it('tells the user what they stopped flagging', async () => {
    setup({ users: [baseUser({ restrictions: ['potato', 'honey'] })] });
    await save({ token: 'tok-live', checked: ['honey'] });
    expect(backend.state.sent[0].body).toContain('You stopped flagging: Potato.');
  });

  it('an existing user\'s level counts as their "before" (so removals from it are reported)', async () => {
    setup({ users: [baseUser({ strictness: 'moderate' })] });
    await save({ token: 'tok-live', checked: ['onion', 'garlic'] });
    const body = backend.state.sent[0].body;
    expect(body).toContain('You stopped flagging: Potato, Mushrooms, Honey, Eggs, Unclear-source ingredients.');
  });

  it('writes the confirmation in the chosen language', async () => {
    await save({ token: 'tok-live', checked: ['potato'], lang: 'gu' });
    expect(backend.state.sent[0].body).toContain('ચિહ્નિત થશે: બટાકા.');
  });

  it('invalidates the cached user so the next message sees the new list', async () => {
    await env.KV.put(`user:${PHONE}`, JSON.stringify(baseUser()));
    await save({ token: 'tok-live', checked: ['potato'] });
    expect(env.KV.store.has(`user:${PHONE}`)).toBe(false);
  });

  it('logs prefs_saved with a hashed phone only', async () => {
    await save({ token: 'tok-live', checked: ['potato'] });
    await flush();
    expect(backend.state.events).toHaveLength(1);
    expect(backend.state.events[0]).toMatchObject({ journey: 'prefs_saved', message_type: 'web' });
    expect(backend.state.events[0].phone_hash).toBe(await hashPhone(PHONE));
    expect(JSON.stringify(backend.state.events)).not.toContain(PHONE);
  });

  it('a second save with the same link is refused (used)', async () => {
    expect((await save({ token: 'tok-live', checked: ['potato'] })).res.status).toBe(200);
    const second = await save({ token: 'tok-live', checked: [] });
    expect(second.res.status).toBe(410);
    expect(userRow().restrictions).toEqual(['potato']);
    expect(backend.state.sent).toHaveLength(1);
  });

  it('two saves at the same instant: one wins, one confirmation, one write', async () => {
    const [a, b] = await Promise.all([
      save({ token: 'tok-live', checked: ['potato'] }),
      save({ token: 'tok-live', checked: ['honey'] }),
    ]);
    expect([a.res.status, b.res.status].sort()).toEqual([200, 410]);
    expect(backend.state.sent).toHaveLength(1);
    expect(backend.state.requests.filter((r) => r.table === 'users' && r.method === 'PATCH')).toHaveLength(1);
    expect(userRow().restrictions).toHaveLength(1);
  });

  it('never loosens a protection the user did not untick (locked foods are not on the form, so cannot be removed)', async () => {
    await save({ token: 'tok-live', checked: [] });
    // the row never grows a key for locked foods, in either direction
    expect(userRow().restrictions).toEqual([]);
  });
});

describe('POST /api/prefs — the split, old pages, and what changed', () => {
  it('a page opened BEFORE the split can still post the old combined keys: they are translated, never dropped', async () => {
    const { res } = await save({ token: 'tok-live', checked: ['onion_garlic', 'other_root_veg', 'potato'] });
    expect(res.status).toBe(200);
    const saved = userRow().restrictions;
    expect(saved).toContain('onion');
    expect(saved).toContain('garlic');
    expect(saved).toContain('carrot');
    expect(saved).toContain('water_chestnut');
    expect(saved).toContain('potato');
    expect(saved).not.toContain('onion_garlic');
    expect(saved).not.toContain('other_root_veg');
    expect(saved).toHaveLength(2 + 11 + 1);
  });

  it('each root vegetable can be saved on its own', async () => {
    await save({ token: 'tok-live', checked: ['beetroot', 'radish'] });
    expect(userRow().restrictions).toEqual(['beetroot', 'radish']);
    expect(userRow().strictness).toBe('strict'); // a root vegetable needs the strictest fallback
  });

  it('onion and garlic can be chosen separately', async () => {
    await save({ token: 'tok-live', checked: ['garlic'] });
    expect(userRow().restrictions).toEqual(['garlic']);
    expect(userRow().strictness).toBe('moderate');
  });

  it('a list saved before the split reads back as both onion and garlic on the next form', async () => {
    setup({ users: [baseUser({ restrictions: ['onion_garlic'] })] });
    const { html } = await page('tok-live');
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['garlic', 'onion']);
  });

  it('reports what changed against the list they had (a new user: everything ticked is "added")', async () => {
    const { json } = await save({ token: 'tok-live', checked: ['potato', 'honey'] });
    expect(json.changes).toEqual({ added: ['potato', 'honey'], removed: [] });
  });

  it('reports additions AND removals against a saved list', async () => {
    setup({ users: [baseUser({ restrictions: ['potato', 'honey'] })] });
    const { json } = await save({ token: 'tok-live', checked: ['honey', 'garlic', 'unclear_source'] });
    expect(json.changes).toEqual({ added: ['garlic', 'unclear_source'], removed: ['potato'] });
  });

  it('measures change against the list derived from an existing user\'s level', async () => {
    setup({ users: [baseUser({ strictness: 'moderate' })] });
    const { json } = await save({ token: 'tok-live', checked: ['onion', 'garlic', 'potato', 'mushroom', 'honey', 'eggs', 'unclear_source'] });
    expect(json.changes).toEqual({ added: [], removed: [] }); // saving what they already had changes nothing
  });

  it('folds all eleven root vegetables into one entry in the change list', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'] })] });
    const { json } = await save({ token: 'tok-live', checked: ['potato', ...ROOT_KEYS] });
    expect(json.changes.added).toEqual(['all_roots']);
    setup({ users: [baseUser({ restrictions: ROOT_KEYS })] });
    const second = await save({ token: 'tok-live', checked: [] });
    expect(second.json.changes.removed).toEqual(['all_roots']);
  });

  it('a partial change is listed by name', async () => {
    setup({ users: [baseUser({ restrictions: ['carrot', 'turnip'] })] });
    const { json } = await save({ token: 'tok-live', checked: ['carrot', 'yam'] });
    expect(json.changes).toEqual({ added: ['yam'], removed: ['turnip'] });
  });

  it('the WhatsApp confirmation names what was newly flagged as well as what was stopped', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'] })] });
    await save({ token: 'tok-live', checked: ['honey'] });
    const body = backend.state.sent[0].body;
    expect(body).toContain('Newly flagged: Honey.');
    expect(body).toContain('You stopped flagging: Potato.');
  });

  it('the answer carries nothing but keys and the wa.me link (no personal text)', async () => {
    const { json } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(Object.keys(json).sort()).toEqual(['changes', 'messageSent', 'ok', 'waLink']);
  });
});

describe('POST /api/prefs — eggs are a choice, and nobody is silently loosened', () => {
  const OLD = new Date(EGGS_OPTION_SINCE_MS - 2 * 24 * 3600 * 1000).toISOString();
  const eggsAvoidedNow = () => effectiveRestrictions(userRow()).foods.has('eggs');

  it('the form shows an Eggs box, in the "tick what you avoid" group, with an example', async () => {
    const { html } = await page('tok-live');
    expect(html).toContain('value="eggs"');
    expect(html).toContain('including egg white, yolk, powder, mayonnaise');
    // not in the always-flagged note any more
    expect(html).not.toMatch(/Meat &amp; fish, eggs/);
    expect(html).toContain('Meat &amp; fish, alcohol, and animal-made ingredients');
  });

  it('a list saved before eggs were a choice opens with Eggs ticked (they were always banned)', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: OLD })] });
    const { html } = await page('tok-live');
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['eggs', 'potato']);
  });

  it('the current page can tick Eggs, and it is saved', async () => {
    await save({ v: 2, token: 'tok-live', checked: ['eggs', 'potato'] });
    expect(userRow().restrictions).toEqual(['potato', 'eggs']);
    expect(eggsAvoidedNow()).toBe(true);
  });

  it('the current page can UNtick Eggs, and that choice is respected (the person eats eggs)', async () => {
    setup({ users: [baseUser({ restrictions: ['potato', 'eggs'], restrictions_set_at: OLD })] });
    await save({ v: 2, token: 'tok-live', checked: ['potato'] });
    expect(userRow().restrictions).toEqual(['potato']);
    expect(eggsAvoidedNow()).toBe(false);
  });

  it('...and it shows in what changed, in the page answer and in the WhatsApp summary', async () => {
    setup({ users: [baseUser({ restrictions: ['potato', 'eggs'], restrictions_set_at: OLD })] });
    const { json } = await save({ v: 2, token: 'tok-live', checked: ['potato'] });
    expect(json.changes).toEqual({ added: [], removed: ['eggs'] });
    expect(backend.state.sent[0].body).toContain('You stopped flagging: Eggs.');
  });

  it('a page opened BEFORE the deploy (no v) cannot loosen anyone: an old list keeps avoiding eggs', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: OLD })] });
    const { res } = await save({ v: undefined, token: 'tok-live', checked: ['potato', 'honey'] });
    expect(res.status).toBe(200);
    expect(userRow().restrictions).toEqual(['potato', 'honey', 'eggs']);
    expect(eggsAvoidedNow()).toBe(true);
  });

  it('...a payload with no version field at all behaves the same', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: OLD })] });
    const body = { token: 'tok-live', checked: ['potato'] };
    const res = await handlePrefsApi(postReq(body), env, ctx);
    expect(res.status).toBe(200);
    expect(userRow().restrictions).toContain('eggs');
  });

  it('...an old page cannot add eggs for someone who had chosen to eat them either (their choice is kept)', async () => {
    setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: new Date(EGGS_OPTION_SINCE_MS + 60000).toISOString() })] });
    await save({ v: 1, token: 'tok-live', checked: ['potato', 'honey'] });
    expect(userRow().restrictions).toEqual(['potato', 'honey']);
    expect(eggsAvoidedNow()).toBe(false);
  });

  it('...an old page for a user with a LEVEL (who avoided eggs) keeps eggs avoided', async () => {
    setup({ users: [baseUser({ strictness: 'flex' })] });
    await save({ v: 1, token: 'tok-live', checked: [] });
    expect(userRow().restrictions).toEqual(['eggs']);
  });

  it('...an old page for a brand-new user avoids eggs (the protective default)', async () => {
    await save({ v: 1, token: 'tok-live', checked: ['potato'] });
    expect(userRow().restrictions).toEqual(['potato', 'eggs']);
  });

  it('...and an old page never loosens even when it posts the old combined keys', async () => {
    setup({ users: [baseUser({ restrictions: ['onion_garlic'], restrictions_set_at: OLD })] });
    await save({ v: 1, token: 'tok-live', checked: ['onion_garlic'] });
    const saved = userRow().restrictions;
    expect(saved).toEqual(expect.arrayContaining(['onion', 'garlic', 'eggs']));
  });

  it('the save time is never earlier than the cutoff, so a choice made in the first minute after deploy is respected', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(EGGS_OPTION_SINCE_MS - 90 * 1000)); // 90 seconds BEFORE the cutoff
      setup({ users: [baseUser({ restrictions: ['potato', 'eggs'], restrictions_set_at: OLD })] });
      vi.setSystemTime(new Date(EGGS_OPTION_SINCE_MS - 90 * 1000));
      await save({ v: 2, token: 'tok-live', checked: ['potato'] }); // the person unticks eggs
      expect(userRow().restrictions_set_at).toBe(EGGS_OPTION_SINCE);
      expect(eggsAvoidedNow()).toBe(false); // their choice stands: it was not mistaken for an old list
    } finally {
      vi.useRealTimers();
    }
  });

  it('after the cutoff the save time is simply the time of the save', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const later = new Date(EGGS_OPTION_SINCE_MS + 5 * 3600 * 1000);
      vi.setSystemTime(later);
      setup();
      vi.setSystemTime(later);
      await save({ v: 2, token: 'tok-live', checked: ['potato'] });
      expect(userRow().restrictions_set_at).toBe(later.toISOString());
    } finally {
      vi.useRealTimers();
    }
  });

  it('an existing user\'s level counts eggs as avoided, so unticking them is reported as a change', async () => {
    setup({ users: [baseUser({ strictness: 'moderate' })] });
    const { json } = await save({ v: 2, token: 'tok-live', checked: ['onion', 'garlic', 'potato', 'mushroom', 'honey', 'unclear_source'] });
    expect(json.changes).toEqual({ added: [], removed: ['eggs'] });
  });

  it('the cutoff constant is in the past or future relative to nothing in particular: it is a real ISO time', () => {
    expect(EGGS_OPTION_SINCE).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('POST /api/prefs — failures do not lie, and the link stays usable', () => {
  it('Supabase write fails → 500, link released, nothing confirmed; retry works', async () => {
    backend.state.failUsersPatch = true;
    const first = await save({ token: 'tok-live', checked: ['potato'] });
    expect(first.res.status).toBe(500);
    expect(first.json).toEqual({ ok: false, reason: 'write_failed' });
    expect(sessionRow().leased_at).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
    expect(backend.state.sent).toHaveLength(0);
    expect(userRow().restrictions).toBeNull();

    backend.state.failUsersPatch = false;
    expect((await save({ token: 'tok-live', checked: ['potato'] })).res.status).toBe(200);
    expect(userRow().restrictions).toEqual(['potato']);
  });

  it('Supabase says OK but returns a row that is not what we sent → 500, released, no "Saved"', async () => {
    backend.state.corruptUsersPatch = true;
    const { res } = await save({ token: 'tok-live', checked: ['honey', 'mushroom'] });
    expect(res.status).toBe(500);
    expect(sessionRow().leased_at).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
    expect(backend.state.sent).toHaveLength(0);
  });

  it('the PATCH matches no row (account vanished) → 500, released', async () => {
    backend.state.emptyUsersPatch = true;
    const { res } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(res.status).toBe(500);
    expect(sessionRow().leased_at).toBeNull();
    expect(backend.state.sent).toHaveLength(0);
  });

  it('WhatsApp refuses the confirmation → still saved, messageSent false so the page shows the fallback receipt', async () => {
    backend.state.failSend = true;
    const { res, json } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.messageSent).toBe(false);
    expect(userRow().restrictions).toEqual(['potato']);
    expect(sessionRow().completed_at).toBeTruthy();
  });

  it('WhatsApp is unreachable (throws) → same: saved, messageSent false', async () => {
    backend.state.throwSend = true;
    const { res, json } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(res.status).toBe(200);
    expect(json.messageSent).toBe(false);
    expect(userRow().restrictions).toEqual(['potato']);
  });

  it('omits waLink from the response when no WhatsApp number is configured', async () => {
    setup({ envOver: { PREFS_WA_NUMBER: undefined } });
    const { json } = await save({ token: 'tok-live', checked: [] });
    expect(json.ok).toBe(true);
    expect('waLink' in json).toBe(false);
  });
});

describe('POST /api/prefs — BAPS and deleted accounts', () => {
  it('a BAPS user\'s link cannot overwrite their level', async () => {
    setup({ users: [baseUser({ community: 'baps', strictness: 'strict' })] });
    const { res } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(res.status).toBe(410);
    expect(userRow().strictness).toBe('strict');
    expect(userRow().restrictions).toBeNull();
    expect(sessionRow().completed_at).toBeNull();
    expect(backend.state.sent).toHaveLength(0);
  });

  it('a link whose account is gone is dead and writes nothing', async () => {
    setup({ users: [] });
    const { res } = await save({ token: 'tok-live', checked: ['potato'] });
    expect(res.status).toBe(410);
    expect(backend.state.users).toHaveLength(0);
  });
});

describe('responses never leak', () => {
  it('no response, header or event ever contains the raw phone number', async () => {
    const g = await page('tok-live');
    const p = await save({ token: 'tok-live', checked: ['potato'] });
    await flush();
    const everything = JSON.stringify([g.html, p.json, [...g.res.headers], [...p.res.headers], backend.state.events]);
    expect(everything).not.toContain(PHONE);
  });
});
