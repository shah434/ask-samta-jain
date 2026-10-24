// ============================================
// worker-prefs-e2e.test.js — real WhatsApp webhook messages through the REAL
// worker, against a fake Supabase / WhatsApp / Claude (tests/helpers/fake-backend.js).
//
// This is where the feature is proven to be wired together: the per-user switch,
// the new prompt, the new-user button, "my profile", typed level words, the
// community-switch rule, language detection, and that BAPS and switched-off
// users are exactly as before.
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../worker.js';
import { makeBackend, makeEnv, baseUser, PHONE } from './helpers/fake-backend.js';
import { hashPhone } from '../src/utils.js';
import { offerText } from '../src/prefs-strings.js';

const OTHER = '15125559999';
let backend;
let env;
let pending;
let ctx;
let counter = 0;

async function setup({ users = [baseUser()], sessions = [], envOver = {} } = {}) {
  backend = makeBackend({ users, sessions });
  env = makeEnv({ APP_SECRET: undefined, ...envOver });
  await env.KV.put('jain_calendar_events', '[]'); // no network for the calendar
  pending = [];
  ctx = { waitUntil: (p) => pending.push(p) };
  vi.stubGlobal('fetch', backend.fetchMock);
}
const flush = async () => { await Promise.all(pending); pending = []; };
afterEach(() => vi.unstubAllGlobals());

async function say(text, { phone = PHONE } = {}) {
  const body = {
    entry: [{ changes: [{ value: { messages: [{ from: phone, id: `wamid.${++counter}`, type: 'text', text: { body: text } }] } }] }],
  };
  const res = await worker.fetch(new Request('https://worker.example/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), env, ctx);
  await flush();
  return res;
}
const texts = () => backend.state.sent.map((m) => m.body);
const userOf = (phone = PHONE) => backend.state.users.find((u) => u.phone_number === phone);
const lastSystem = () => backend.state.claudeCalls.at(-1).system;
const claudeSaid = (reply) => backend.state.claudeReplies.push(reply);

const NEW_USER_REPLY = '⚠️ UNCERTAIN — potato: not everyone avoids this\nPREFS_OFFER:true';

// ───────────────────────────────────────────────────────── the switch

describe('the switch decides, per user, which path runs', () => {
  it('"false": a Jain user gets exactly today\'s level prompt and no button', async () => {
    await setup({ envOver: { PREFS_ENABLED: 'false' } });
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    expect(lastSystem()[0].text).toContain('STRICTNESS RULESET: jain-v6');
    expect(lastSystem()[0].text).not.toContain('RESTRICTIONS RULESET');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
    expect(backend.state.prefs_sessions).toHaveLength(0);
  });

  it('"true": a Jain user gets the new prompt', async () => {
    await setup();
    await say('is potato ok?');
    expect(lastSystem()[0].text).toContain('RESTRICTIONS RULESET: jain-v7');
    expect(lastSystem()[1].text).toContain("THIS USER'S LIST: NOT SET YET");
  });

  it('"testers": only the listed phone is on', async () => {
    const hash = await hashPhone(PHONE);
    await setup({
      users: [baseUser(), baseUser({ phone_number: OTHER })],
      envOver: { PREFS_ENABLED: 'testers', PREFS_TESTERS: hash },
    });
    await say('is rice ok?');
    expect(lastSystem()[0].text).toContain('RESTRICTIONS RULESET: jain-v7');
    await say('is rice ok?', { phone: OTHER });
    expect(lastSystem()[0].text).toContain('STRICTNESS RULESET: jain-v6');
  });

  it('a BAPS user stays on levels even when the switch is "true"', async () => {
    await setup({ users: [baseUser({ community: 'baps', strictness: 'strict' })] });
    await say('is onion ok?');
    expect(lastSystem()[0].text).toContain('STRICTNESS RULESET');
    expect(lastSystem()[1].text).toContain('Strictness: Strict');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
  });
});

// ───────────────────────────────────────────────────────── existing users

describe('existing users keep their answers', () => {
  it('a Moderate user is told their derived list, not a level', async () => {
    await setup({ users: [baseUser({ strictness: 'moderate' })] });
    claudeSaid('✅ SAFE — rice is fine 🙏🏾');
    await say('is rice ok?');
    const dyn = lastSystem()[1].text;
    expect(dyn).toContain('THIS USER AVOIDS: Onion, Garlic, Potato, Mushrooms, Honey');
    expect(dyn).toContain('WARNINGS ON: Unclear-source ingredients');
    expect(dyn).not.toContain('Strictness:');
    expect(texts()).toContain('✅ SAFE — rice is fine 🙏🏾');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false); // no offer: they have a list
  });

  it('a saved form list is what Claude is told', async () => {
    await setup({ users: [baseUser({ restrictions: ['honey'] })] });
    await say('is jaggery ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: Honey');
  });

  it('the old numbered strictness question never appears on this path', async () => {
    await setup();
    claudeSaid('⚠️ UNCERTAIN — potato\nMULTILEVEL:true'); // stray marker from old history
    await say('is potato ok?');
    expect(texts().join('\n')).not.toMatch(/Which fits|What dietary restriction|Type \*details\*/);
    expect(userOf().pending_action ?? null).toBeNull();
  });
});

// ───────────────────────────────────────────────────────── the new-user offer

describe('the new-user button', () => {
  it('after a list-dependent verdict: the verdict (marker removed), then one button to the form', async () => {
    await setup();
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    const sent = backend.state.sent.filter((m) => m.type);
    expect(sent[0].body).toBe('⚠️ UNCERTAIN — potato: not everyone avoids this');
    expect(sent[0].body).not.toMatch(/PREFS_OFFER/);
    expect(sent[1].type).toBe('interactive');
    expect(sent[1].button).toBe('Set my list');
    expect(sent[1].body).toContain("remember it for every check");
    const token = backend.state.prefs_sessions[0].token;
    expect(sent[1].url).toBe(`https://prefs.example.com/prefs?token=${token}`);
    expect(backend.state.prefs_sessions[0].phone_number).toBe(PHONE);
    expect(userOf().strictness_ask_count).toBe(1);
  });

  it('is offered at most 10 times in a life, always reusing the same link', async () => {
    await setup();
    for (let i = 0; i < 13; i++) { claudeSaid(NEW_USER_REPLY); await say('is potato ok?'); }
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(10);
    expect(backend.state.prefs_sessions).toHaveLength(1); // one live link, reused
    expect(userOf().strictness_ask_count).toBe(10);
  });

  it('every one of the 10 offers uses a DIFFERENT sentence, in order', async () => {
    await setup();
    for (let i = 0; i < 12; i++) { claudeSaid(NEW_USER_REPLY); await say('is potato ok?'); }
    const bodies = backend.state.sent.filter((m) => m.type === 'interactive').map((m) => m.body);
    expect(bodies).toHaveLength(10);
    expect(new Set(bodies).size).toBe(10);
    for (let i = 0; i < 10; i++) expect(bodies[i]).toBe(offerText('en', i));
    expect(bodies[0]).toContain('remember it for every check');
    expect(bodies[9]).toContain('Last gentle reminder');
  });

  it('the offer sentences vary in Hindi and Gujarati too', async () => {
    for (const language of ['hi', 'gu']) {
      await setup({ users: [baseUser({ language })] });
      for (let i = 0; i < 4; i++) { claudeSaid(NEW_USER_REPLY); await say('is potato ok?'); }
      const bodies = backend.state.sent.filter((m) => m.type === 'interactive').map((m) => m.body);
      expect(new Set(bodies).size, language).toBe(4);
      expect(bodies[0], language).toBe(offerText(language, 0));
    }
  });

  it('FIRST scan: always offered, even when the answer is a plain ✅ that does not depend on the list', async () => {
    await setup();
    claudeSaid('✅ SAFE — paneer is fine');
    await say('is paneer ok?');
    const buttons = backend.state.sent.filter((m) => m.type === 'interactive');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].body).toBe(offerText('en', 0));
    expect(userOf().strictness_ask_count).toBe(1);
  });

  it('FIRST scan: also offered after a definite ✋ NOT SAFE', async () => {
    await setup();
    claudeSaid('✋ NOT SAFE — gelatin is never permitted');
    await say('is gelatin ok?');
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(1);
  });

  it('FIRST scan: a non-answer ("I cannot read this") is not a scan, so no offer and nothing is counted', async () => {
    await setup();
    claudeSaid('I cannot read this clearly enough to give you a reliable answer.');
    await say('is paneer ok?');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
    expect(userOf().strictness_ask_count ?? 0).toBe(0);
    // the next real answer is then the first scan
    claudeSaid('✅ SAFE — paneer is fine');
    await say('is paneer ok?');
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(1);
  });

  it('LATER scans: no offer when the answer does not depend on the list (no marker)', async () => {
    await setup();
    claudeSaid('✅ SAFE — paneer is fine');
    await say('is paneer ok?');                       // first scan: offered
    claudeSaid('✅ SAFE — rice is fine');
    await say('is rice ok?');                         // second: nothing to ask
    claudeSaid('✅ SAFE — dal is fine');
    await say('is dal ok?');
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(1);
    expect(userOf().strictness_ask_count).toBe(1);
  });

  it('LATER scans: offered when the answer depends on the list, with the next sentence', async () => {
    await setup();
    claudeSaid('✅ SAFE — paneer is fine');
    await say('is paneer ok?');                       // 1st offer
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');                       // 2nd offer
    const bodies = backend.state.sent.filter((m) => m.type === 'interactive').map((m) => m.body);
    expect(bodies).toEqual([offerText('en', 0), offerText('en', 1)]);
  });

  it('LATER scans: never after a definite ✋ NOT SAFE, even if Claude wrongly writes the marker', async () => {
    await setup({ users: [baseUser({ strictness_ask_count: 1 })] });
    claudeSaid('✋ NOT SAFE — gelatin is never permitted\nPREFS_OFFER:true');
    await say('is gelatin ok?');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
    expect(texts().join('\n')).not.toMatch(/PREFS_OFFER/);
    expect(userOf().strictness_ask_count).toBe(1);
  });

  it('there is no minimum gap: offers can come on back-to-back scans', async () => {
    await setup();
    for (let i = 0; i < 3; i++) { claudeSaid(NEW_USER_REPLY); await say('is potato ok?'); }
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(3);
  });

  it('a fasting answer and a bare greeting never trigger an offer, and are not counted', async () => {
    await setup();
    await say('hi');
    claudeSaid('Ayambil means …');
    await say('what is ayambil?');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
    expect(userOf().strictness_ask_count ?? 0).toBe(0);
  });

  it('a failed offer (no link could be made) is not counted against the 10', async () => {
    await setup();
    const real = backend.fetchMock.getMockImplementation();
    vi.stubGlobal('fetch', vi.fn(async (url, init) => (String(url).includes('/prefs_sessions')
      ? new Response('{"message":"no such table"}', { status: 404 }) : real(url, init))));
    claudeSaid('✅ SAFE — paneer is fine');
    await say('is paneer ok?');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
    expect(userOf().strictness_ask_count ?? 0).toBe(0);
  });

  it('never for a user who already has a list, even with a stray marker', async () => {
    await setup({ users: [baseUser({ restrictions: [] })] });
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
  });

  it('sends no dead-end offer when no link can be made (migration 005 not run)', async () => {
    await setup();
    const real = backend.fetchMock.getMockImplementation();
    vi.stubGlobal('fetch', vi.fn(async (url, init) => (String(url).includes('/prefs_sessions')
      ? new Response('{"message":"no such table"}', { status: 404 }) : real(url, init))));
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    expect(texts()).toEqual(['⚠️ UNCERTAIN — potato: not everyone avoids this']);
    expect(userOf().strictness_ask_count ?? 0).toBe(0);
  });

  it('falls back to the link as plain text when WhatsApp refuses the button message', async () => {
    await setup();
    backend.state.failInteractive = true;
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    const last = backend.state.sent.at(-1);
    expect(last.type).toBe('text');
    expect(last.body).toContain('https://prefs.example.com/prefs?token=');
  });

  it('is written in Gujarati for a Gujarati user', async () => {
    await setup({ users: [baseUser({ language: 'gu' })] });
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    const button = backend.state.sent.find((m) => m.type === 'interactive');
    expect(button.button).toBe('મારી યાદી બનાવો');
    expect(button.body).toBe(offerText('gu', 0));
    expect(button.body).toContain('🙏🏾');
  });

  it('logs prefs_link_sent', async () => {
    await setup();
    claudeSaid(NEW_USER_REPLY);
    await say('is potato ok?');
    expect(backend.state.events.some((e) => e.journey === 'prefs_link_sent')).toBe(true);
  });
});

// ───────────────────────────────────────────────────────── my profile / change

describe('"my profile" and "change my preferences"', () => {
  it('shows the profile with a Change button, and never calls Claude', async () => {
    await setup({ users: [baseUser({ restrictions: ['onion', 'garlic', 'honey'], restrictions_set_at: '2026-10-18T10:00:00Z' })] });
    await say('my profile');
    expect(backend.state.claudeCalls).toHaveLength(0);
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain("Here's what I flag for you");
    expect(m.body).toContain('• Onion');
    expect(m.body).toContain('• Garlic');
    expect(m.body).toContain('• Honey');
    expect(m.body).not.toContain('Potato');
    expect(m.body).toContain('Updated Oct 18');
    expect(m.button).toBe('Change my list');
    expect(m.url).toContain('/prefs?token=');
  });

  it('a user with no list is told so', async () => {
    await setup();
    await say('what do I avoid');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain("You haven't set your list yet");
  });

  it('"change my preferences" sends just the button', async () => {
    await setup();
    await say('change my preferences');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toBe('Tap below to change what I flag for you.');
    expect(m.button).toBe('Change my list');
    expect(backend.state.claudeCalls).toHaveLength(0);
  });

  it('says so plainly when a link cannot be made', async () => {
    await setup();
    const real = backend.fetchMock.getMockImplementation();
    vi.stubGlobal('fetch', vi.fn(async (url, init) => (String(url).includes('/prefs_sessions')
      ? new Response('x', { status: 500 }) : real(url, init))));
    await say('change my preferences');
    expect(texts()).toEqual(["I couldn't make your link just now. Please try again in a moment 🙏🏾"]);
  });

  it('works in Hindi', async () => {
    await setup({ users: [baseUser({ language: 'hi', restrictions: ['potato'] })] });
    await say('my profile');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain('आपके लिए यह चिह्नित है');
    expect(m.body).toContain('• आलू');
    expect(m.button).toBe('सूची बदलें');
  });

  it('a BAPS user\'s "my profile" is not ours: it goes to Claude as it always did', async () => {
    await setup({ users: [baseUser({ community: 'baps', strictness: 'strict' })] });
    await say('my profile');
    expect(backend.state.claudeCalls).toHaveLength(1);
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
  });

  it('with the switch off, "my profile" also goes to Claude as before', async () => {
    await setup({ envOver: { PREFS_ENABLED: 'false' } });
    await say('my profile');
    expect(backend.state.claudeCalls).toHaveLength(1);
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
  });
});

describe('lists saved before the split (this is live: real users may already have one)', () => {
  it('a saved "onion & garlic" still protects: Claude is told to avoid onion AND garlic', async () => {
    await setup({ users: [baseUser({ restrictions: ['onion_garlic'] })] });
    await say('is onion powder ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: Onion, Garlic');
    expect(lastSystem()[1].text).toContain('THIS USER EATS FREELY: Potato');
  });

  it('a saved "other root vegetables" protects every root vegetable', async () => {
    await setup({ users: [baseUser({ restrictions: ['other_root_veg'] })] });
    await say('is carrot ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: All root vegetables');
  });

  it('"my profile" shows an old list in the new words', async () => {
    await setup({ users: [baseUser({ restrictions: ['onion_garlic', 'other_root_veg'], restrictions_set_at: '2026-10-18T10:00:00Z' })] });
    await say('my profile');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain('• Onion');
    expect(m.body).toContain('• Garlic');
    expect(m.body).toContain('• All root vegetables');
    expect(m.body).not.toContain('Carrot');
  });

  it('a user who avoids only some root vegetables sees them by name', async () => {
    await setup({ users: [baseUser({ restrictions: ['beetroot', 'radish'] })] });
    await say('my profile');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain('• Beetroot');
    expect(m.body).toContain('• Radish (mooli)');
    expect(m.body).not.toContain('All root vegetables');
  });
});

describe('eggs (a choice since the cutoff): old lists keep avoiding them', () => {
  const OLD = '2026-10-01T00:00:00.000Z';

  it('Claude is told an OLD saved list avoids eggs, though the list never mentioned them', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: OLD })] });
    await say('is mayonnaise ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: Potato, Eggs');
  });

  it('Claude is told a list saved AFTER the cutoff avoids eggs only if it says so', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'] })] });  // seeded as a recent save
    await say('is mayonnaise ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: Potato\n');
    expect(lastSystem()[1].text).toContain('THIS USER EATS FREELY: Onion, Garlic, Mushrooms, Honey, Eggs');
  });

  it('a user with a level (Flexible too) is told eggs are avoided', async () => {
    await setup({ users: [baseUser({ strictness: 'flex' })] });
    await say('is mayonnaise ok?');
    expect(lastSystem()[1].text).toContain('THIS USER AVOIDS: Eggs\n');
  });

  it('eggs are no longer in the "always not permitted" line Claude sees', async () => {
    await setup({ users: [baseUser({ restrictions: [] })] });
    await say('is mayonnaise ok?');
    const line = lastSystem()[1].text.split('\n').find((l) => l.startsWith('ALWAYS NOT PERMITTED'));
    expect(line).toBeTruthy();
    expect(line).not.toMatch(/\beggs?\b/i);
    expect(lastSystem()[0].text).toContain('Eggs (egg, egg white, yolk');
  });

  it('"my profile" lists Eggs for an old list, and not for a recent list that left it out', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: OLD })] });
    await say('my profile');
    expect(backend.state.sent.find((m) => m.type === 'interactive').body).toContain('• Eggs');
    await setup({ users: [baseUser({ restrictions: ['potato'] })] });
    await say('my profile');
    expect(backend.state.sent.find((m) => m.type === 'interactive').body).not.toContain('Eggs');
  });

  it('a new user\'s first reply, then eggs on the label, get the "depends on you" treatment (no list = eggs not assumed)', async () => {
    await setup();
    await say('is mayonnaise ok?');
    expect(lastSystem()[1].text).toContain("THIS USER'S LIST: NOT SET YET");
    expect(lastSystem()[0].text).toMatch(/honey, eggs, any root vegetable/);
  });
});

// ───────────────────────────────────────────────────────── typed level words

describe('typed level words on the restrictions path', () => {
  it('"moderate" changes nothing; the user gets the profile and a button', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'], strictness: 'moderate' })] });
    await say('moderate');
    expect(userOf().strictness).toBe('moderate'); // untouched
    expect(userOf().restrictions).toEqual(['potato']);
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain("I don't use levels any more");
    expect(m.body).toContain('• Potato');
    expect(m.button).toBe('Change my list');
    expect(backend.state.claudeCalls).toHaveLength(0);
  });

  it('"I\'m strict" and "make me flexible" do the same', async () => {
    await setup({ users: [baseUser({ restrictions: [] })] });
    await say("I'm strict");
    await say('make me flexible');
    expect(backend.state.sent.filter((m) => m.type === 'interactive')).toHaveLength(2);
    expect(userOf().restrictions).toEqual([]);
    expect(userOf().strictness).toBeNull();
  });

  it('a user with no list gets the short version', async () => {
    await setup();
    await say('strict');
    const m = backend.state.sent.find((x) => x.type === 'interactive');
    expect(m.body).toContain("I don't use levels any more");
    expect(m.body).toContain("You haven't set your list yet");
    expect(m.body).not.toContain("Here's what I flag for you now");
  });

  it('a reply "2" to a stale numbered question clears it and writes no level', async () => {
    const pendingStrictness = JSON.stringify({ need: 'strictness', intent: { journey: 'food', params: {} }, ts: Date.now() });
    await setup({ users: [baseUser({ pending_action: pendingStrictness })] });
    await say('2');
    expect(userOf().pending_action).toBeNull();
    expect(userOf().strictness).toBeNull();
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(true);
  });

  it('a BAPS user\'s level word still sets their level, exactly as before', async () => {
    await setup({ users: [baseUser({ community: 'baps' })] });
    await say('moderate');
    expect(userOf().strictness).toBe('moderate');
    expect(texts().at(-1)).toContain('set you to *Moderate*');
    expect(backend.state.sent.some((m) => m.type === 'interactive')).toBe(false);
  });

  it('with the switch off, a Jain user\'s level word still sets their level', async () => {
    await setup({ envOver: { PREFS_ENABLED: 'false' } });
    await say('flexible');
    expect(userOf().strictness).toBe('flex');
    expect(texts().at(-1)).toContain('set you to *Flexible*');
  });
});

// ───────────────────────────────────────────────────────── community switch

describe('switching community', () => {
  it('BAPS → Jain clears the BAPS level (it means something different), on the restrictions path', async () => {
    await setup({ users: [baseUser({ community: 'baps', strictness: 'strict' })], envOver: { PREFS_ENABLED: 'testers', PREFS_TESTERS: await hashPhone(PHONE) } });
    await say("I'm Jain");
    expect(userOf().community).toBe('jain');
    expect(userOf().strictness).toBeNull();
  });

  it('…but not when the switch is off (the old path is unchanged)', async () => {
    await setup({ users: [baseUser({ community: 'baps', strictness: 'strict' })], envOver: { PREFS_ENABLED: 'false' } });
    await say("I'm Jain");
    expect(userOf().community).toBe('jain');
    expect(userOf().strictness).toBe('strict');
  });

  it('Jain → BAPS drops the personal list', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'], restrictions_set_at: '2026-10-18T10:00:00Z' })] });
    await say("I'm BAPS");
    expect(userOf().community).toBe('baps');
    expect(userOf().restrictions).toBeNull();
    expect(userOf().restrictions_set_at).toBeNull();
  });

  it('Jain → BAPS with no list writes no restrictions column (safe before migration 004)', async () => {
    await setup({ users: [baseUser()] });
    backend.state.missingColumns = ['restrictions', 'restrictions_set_at'];
    await say("I'm BAPS");
    expect(userOf().community).toBe('baps'); // the update was not rejected whole
  });
});

// ───────────────────────────────────────────────────────── language

describe('language detection', () => {
  it('Gujarati script sets the language; the offer comes in Gujarati', async () => {
    await setup();
    // A sentence with no extractable food word is "ambiguous", so the worker first
    // asks Claude to route it (that call takes the first queued reply).
    claudeSaid('{"journey":"food"}');
    claudeSaid(NEW_USER_REPLY);
    await say('શું બટાકા ખાવા સુરક્ષિત છે');
    expect(userOf().language).toBe('gu');
    expect(backend.state.sent.find((m) => m.type === 'interactive')?.button).toBe('મારી યાદી બનાવો');
  });

  it('Devanagari sets Hindi', async () => {
    await setup();
    await say('क्या आलू खा सकते हैं');
    expect(userOf().language).toBe('hi');
  });

  it('English, romanized Hindi and a short "ok" never change it', async () => {
    await setup({ users: [baseUser({ language: 'gu' })] });
    await say('is rice ok?');
    await say('kya yeh safe hai');
    await say('ok');
    expect(userOf().language).toBe('gu');
  });

  it('is not written at all while the switch is off', async () => {
    await setup({ envOver: { PREFS_ENABLED: 'false' } });
    await say('क्या आलू खा सकते हैं');
    expect(userOf().language).toBe('en');
  });
});

// ───────────────────────────────────────────────────────── events and details

describe('events and the "details" keyword', () => {
  it('strictness_set means "has a list" for a user on the restrictions path', async () => {
    await setup({ users: [baseUser({ restrictions: [] })] });
    await say('is rice ok?');
    await setup({ users: [baseUser()] });
    await say('is rice ok?');
    const rows = backend.state.events.filter((e) => e.journey === 'food');
    expect(rows[0].strictness_set).toBe(false); // new user, no list
  });

  it('a user with a list reports strictness_set true', async () => {
    await setup({ users: [baseUser({ restrictions: ['potato'] })] });
    await say('is rice ok?');
    expect(backend.state.events.find((e) => e.journey === 'food').strictness_set).toBe(true);
  });

  it('"details" is the level explainer only on the level path', async () => {
    await setup({ envOver: { PREFS_ENABLED: 'false' } });
    await say('details');
    expect(texts().at(-1)).toContain('Here\'s what each level means');
    await setup();
    await say('details');
    expect(texts().join('\n')).not.toContain("what each level means");
  });
});
