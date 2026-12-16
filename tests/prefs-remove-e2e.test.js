// ============================================
// prefs-remove-e2e.test.js — removing one item from the ingredient list in chat:
// SIGNED WhatsApp webhooks (text and button taps) through the real worker and form
// route, against the fake backend. docs/SPEC_CHAT_REMOVE_INGREDIENT_2026-12-15.md
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import worker from '../worker.js';
import { makeBackend, makeEnv, baseUser, liveSession, PHONE } from './helpers/fake-backend.js';
import { hashPhone } from '../src/utils.js';
import { effectiveRestrictions, EDITABLE, FOOD_KEYS, ROOT_KEYS, EGGS_OPTION_SINCE_MS, chatEditEnabledFor } from '../src/restrictions.js';
import { STR, LANGS, EXAMPLE_WORD, removeHint, includesText } from '../src/prefs-strings.js';
import { serializePending, readPending } from '../src/pending.js';
import { matchRestrictionKeys, detectListEdit } from '../src/list-edit.js';
import { classify } from '../src/classify.js';
import { YES_WORDS, NO_WORDS, VAGUE_WORDS, UNDO_WORDS, parseRemoveTap } from '../src/prefs-remove.js';
import { SESSION_TTL_MS } from '../src/prefs-session.js';

const SECRET = 'test-app-secret';
const ORIGIN = 'https://prefs.example.com';
const MIN = 60 * 1000;
let backend, env, pending, ctx, logs;
let counter = 0;

async function setup({ list = ['onion', 'garlic', 'honey'], user = {}, users, sessions = [], envOver = {} } = {}) {
  backend = makeBackend({ users: users ?? [baseUser({ restrictions: list, strictness_ask_count: 1, ...user })], sessions });
  env = makeEnv({ APP_SECRET: SECRET, PREFS_CHAT_EDIT: 'true', ...envOver });
  await env.KV.put('jain_calendar_events', '[]');
  pending = [];
  ctx = { waitUntil: (p) => pending.push(p) };
  vi.stubGlobal('fetch', backend.fetchMock);
}
beforeEach(() => {
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function post(message) {
  const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: PHONE, id: `wamid.rm${++counter}`, ...message }] } }] }] });
  const headers = { 'Content-Type': 'application/json' };
  if (env.APP_SECRET) headers['x-hub-signature-256'] = `sha256=${createHmac('sha256', env.APP_SECRET).update(body).digest('hex')}`;
  const res = await worker.fetch(new Request('https://worker.example/webhook', { method: 'POST', headers, body }), env, ctx);
  await Promise.all(pending); pending = [];
  return res;
}
const say = (text) => post({ type: 'text', text: { body: text } });
const tapId = (id, extra = {}) => post({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } }, ...extra });
const tap = (n, msg = question()) => tapId(msg.buttons[n].id);
const sent = () => backend.state.sent;
const last = () => sent().at(-1);
const question = () => sent().filter((m) => m.buttons?.length === 2).at(-1);
const row = () => backend.state.users[0];
const waiting = () => readPending(row().pending_action);
const events = () => backend.state.events.map((e) => e.journey);
const claudeCalls = () => backend.state.claudeCalls.length;
const later = (ms) => { const at = Date.now() + ms; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at); };

// ─────────────────────────────────────────── the main path

describe('remove one item', () => {
  beforeEach(() => setup());

  it('asks with two buttons, changes nothing yet, then a tap on Yes removes exactly that item', async () => {
    await say('I eat onion now');
    expect(last().body).toBe("Got it 🙏🏾 Should I treat *onion* as fine for you from now on?\n\nThis includes powder, extract, flakes.");
    expect(last().buttons.map((b) => b.title)).toEqual(["Yes, it's fine", 'Keep flagging']);
    expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);

    await tap(0);
    expect(row().restrictions).toEqual(['garlic', 'honey']);
    expect(last().body).toBe("Done 🙏🏾 I won't flag *onion* any more.");
    expect(last().buttons).toEqual([{ id: 'rm_undo:onion', title: 'Undo' }]);
    expect(claudeCalls()).toBe(0);
    expect(events()).toEqual(['chat_remove_asked', 'chat_remove_confirmed']);
  });

  it('"Keep flagging" keeps it and clears the question', async () => {
    await say('remove onion');
    await tap(1);
    expect(last().body).toBe("Okay, I'll keep flagging *onion* 🙏🏾");
    expect(row().restrictions).toContain('onion');
    expect(waiting()).toBeNull();
  });

  it('the next answer is judged against the new list', async () => {
    await say('remove onion');
    await tap(0);
    await say('is onion ok?');
    const profile = backend.state.claudeCalls.at(-1).system[1].text;
    expect(profile).toContain('Garlic');
    expect(profile).not.toMatch(/AVOIDS?[^\n]*Onion/i);
  });

  it('two removals in a row', async () => {
    await say('remove onion'); await tap(0);
    await say('remove garlic'); await tap(0);
    expect(row().restrictions).toEqual(['honey']);
  });

  it('the last item leaves [] ("avoids nothing"), not null ("never answered")', async () => {
    await setup({ list: ['onion'] });
    await say('remove onion'); await tap(0);
    expect(row().restrictions).toEqual([]);
  });

  it('a group says what else goes with it', async () => {
    await setup({ list: ['dairy', 'brinjal_figs'] });
    await say('I eat ghee');
    expect(last().body).toContain('Ghee comes under *dairy*');
    expect(last().body).toContain('milk, paneer');
    await say('I eat brinjal now');
    expect(last().body).toContain('*brinjal & figs*');
  });

  it('a warning gets warning wording', async () => {
    await setup({ list: ['onion', 'eating_after_sunset'] });
    await say('stop warning me about eating after sunset');
    expect(last().body).toBe('Should I stop warning you about *eating after sunset*?');
    expect(last().buttons.map((b) => b.title)).toEqual(['Yes, stop', 'Keep it on']);
    await tap(0);
    expect(row().restrictions).toEqual(['onion']);
    expect(last().body).toContain("won't warn you");
  });
});

describe('the list that gets saved', () => {
  it('an old combined key: removing garlic keeps onion', async () => {
    await setup({ list: ['onion_garlic', 'honey'] });
    await say('remove garlic'); await tap(0);
    expect(row().restrictions).toEqual(['onion', 'honey']);
  });

  it('a user with only an old level gets their whole derived list, minus the item', async () => {
    await setup({ list: null, user: { strictness: 'strict' } });
    const before = effectiveRestrictions(row()).avoided;
    await say('remove potato'); await tap(0);
    expect(row().restrictions).toEqual(EDITABLE.filter((k) => before.has(k) && k !== 'potato'));
    expect(row().restrictions.length).toBeGreaterThan(5);
  });

  it('a list from before eggs were a choice: removing onion keeps eggs; removing eggs really removes them', async () => {
    const old = { restrictions_set_at: '2026-10-01T00:00:00.000Z' };
    await setup({ list: ['onion', 'honey'], user: old });
    await say('remove onion'); await tap(0);
    expect(effectiveRestrictions(row()).avoided).toEqual(new Set(['honey', 'eggs']));

    await setup({ list: ['onion', 'honey'], user: old });
    await say('remove eggs'); await tap(0);
    expect(effectiveRestrictions(row()).avoided).toEqual(new Set(['onion', 'honey']));
    expect(Date.parse(row().restrictions_set_at)).toBeGreaterThanOrEqual(EGGS_OPTION_SINCE_MS);
  });

  it('carrot out of all the roots keeps the other ten, and does not touch the language', async () => {
    await setup({ list: ROOT_KEYS, user: { language: 'hi' } });
    await say('remove carrot'); await tap(0);
    expect(row().restrictions).toEqual(ROOT_KEYS.filter((k) => k !== 'carrot'));
    expect(row().language).toBe('hi');
  });
});

// ─────────────────────────────────────────── who and when

describe('the decision table', () => {
  beforeEach(() => setup());
  const isForm = (m) => !!m.url;

  it.each([
    ['remove onion and garlic', '*onion*, *garlic*'],
    ['I eat onion and potato now', '*onion*'],
  ])('several: "%s" names the ones on the list, with the form', async (text, names) => {
    await say(text);
    expect(last().body).toBe(`Tap below and untick ${names}, and I'll stop flagging that for you.`);
    expect(isForm(last())).toBe(true);
    expect(waiting()).toBeNull();
  });

  it('several, none on the list: explicit → the form; loose → answered as today', async () => {
    await say('remove potato and dairy from my list');
    expect(last().body).toContain('None of those');
    await say('I eat potato and dairy');
    expect(claudeCalls()).toBe(2); // the router, then the answer
  });

  it.each(['clear my list', 'remove all the roots', 'I eat everything now'])('"%s" → the form', async (text) => {
    await say(text);
    expect(last().body).toContain('To change a lot at once');
    expect(isForm(last())).toBe(true);
    expect(row().restrictions).toHaveLength(3);
  });

  it('nothing recognised: explicit → the form; loose → as today', async () => {
    await say('remove pasta from my list');
    expect(last().body).toContain("I'm not sure which one");
    await say('I eat pasta');
    expect(claudeCalls()).toBeGreaterThan(0);
  });

  it('one item not on the list: explicit → says so; loose → as today', async () => {
    await say('remove potato from my list');
    expect(last().body).toBe("*Potato* isn't on your list, so I'm not flagging it.");
    expect(last().button).toBe('Change my list');
    await say('I eat potato');
    expect(claudeCalls()).toBeGreaterThan(0);
  });

  it('always-flagged foods cannot be switched off', async () => {
    await say('stop flagging gelatin');
    expect(last().body).toContain('always flagged for everyone');
    expect(last().url).toBeUndefined();
  });

  it('a user with no list: explicit → set my list; loose → a normal food answer', async () => {
    await setup({ list: null });
    await say('remove onion from my list');
    expect(last().body).toBe(STR.en.profile_unset);
    expect(last().button).toBe('Set my list');
    await say('I eat onion');
    expect(claudeCalls()).toBeGreaterThan(0);
  });

  it('a list request in Hindi script gets the form, in Hindi', async () => {
    await say('मेरी सूची से प्याज़ हटा दो');
    expect(last().body).toBe(STR.hi.rm_handoff_unknown);
    expect(isForm(last())).toBe(true);
  });
});

describe('asking to add', () => {
  beforeEach(() => setup());
  const unchanged = () => expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);

  it('not on the list → the form, naming it; nothing is written', async () => {
    await say('I avoid potato now');
    expect(last().body).toBe("Tap below and tick *potato*, and I'll flag it for you.");
    expect(last().url).toContain('/prefs?token=');
    unchanged();
  });
  it('already on the list → says so', async () => {
    await say("I don't eat onion");
    expect(last().body).toBe('*onion*: already on your list 🙏🏾');
    unchanged();
  });
  it('always flagged → says so', async () => {
    await say("I don't eat meat");
    expect(last().body).toBe(STR.en.rm_always_flagged_add);
  });
  it('something we do not know, said loosely → as today', async () => {
    await say("I don't eat pasta");
    expect(claudeCalls()).toBeGreaterThan(0);
  });
  it('no list yet → the "Set my list" button', async () => {
    await setup({ list: null });
    await say('I avoid honey');
    expect(last().button).toBe('Set my list');
  });
});

// ─────────────────────────────────────────── switches and security

describe('off means off', () => {
  const PHRASES = ['remove onion', 'I avoid potato now', 'clear my list', 'stop warning me about eating after sunset', 'I eat onion'];
  const run = async (opts) => {
    await setup(opts);
    for (const p of PHRASES) await say(p);
    const { last_message_at, ...user } = row();
    return { user, sent: sent().map((m) => m.body), events: events(), claude: backend.state.claudeCalls };
  };

  it.each([
    ['the switch is "false"', { envOver: { PREFS_CHAT_EDIT: 'false' } }],
    ['the switch is missing', { envOver: { PREFS_CHAT_EDIT: undefined } }],
    ['the user is not a tester', { envOver: { PREFS_CHAT_EDIT: 'testers', PREFS_TESTERS: 'deadbeef' } }],
    ['APP_SECRET is missing', { envOver: { APP_SECRET: undefined } }],
    ['the list feature itself is off', { envOver: { PREFS_ENABLED: 'false' } }],
    ['the user is on BAPS', { user: { community: 'baps', strictness: 'strict' } }],
  ])('%s: no question, no button, list untouched', async (_, opts) => {
    const r = await run(opts);
    expect(sent().some((m) => m.buttons)).toBe(false);
    expect(r.events.some((e) => e.startsWith('chat_'))).toBe(false);
    expect(r.user.restrictions).toEqual(['onion', 'garlic', 'honey']);
    expect(JSON.stringify(r.user)).not.toContain('list_edit');
    expect(r.claude.length).toBeGreaterThan(0);
  });

  it('a tester is on', async () => {
    const hash = await hashPhone(PHONE);
    expect(chatEditEnabledFor({ APP_SECRET: 'x', PREFS_ENABLED: 'true', PREFS_CHAT_EDIT: 'testers', PREFS_TESTERS: hash }, hash)).toBe(true);
    expect(chatEditEnabledFor({ APP_SECRET: ' ', PREFS_ENABLED: 'true', PREFS_CHAT_EDIT: 'true' }, hash)).toBe(false);
  });

  it('turned off while a question waits: neither the old button nor a typed yes changes anything', async () => {
    await setup();
    await say('remove onion');
    env.PREFS_CHAT_EDIT = 'false';
    await tap(0);
    expect(row().restrictions).toContain('onion');
    expect(last().url).toContain('/prefs?token=');
    await say('yes');
    expect(row().restrictions).toContain('onion');
    expect(waiting()).toBeNull();
  });

  it('an unsigned message is refused', async () => {
    await setup();
    const res = await worker.fetch(new Request('https://worker.example/webhook', { method: 'POST', body: '{}' }), env, ctx);
    expect(res.status).toBe(401);
  });

  it('the logs never name an ingredient, a button id or the message', async () => {
    await setup();
    await say('remove onion'); await tap(0); await tapId('rm_undo:onion');
    backend.state.failInteractive = true;
    await say('remove honey'); await say('yes');
    backend.state.failUsersPatch = true;
    await say('remove garlic');
    expect(logs.length).toBeGreaterThan(5);
    for (const l of logs) expect(l).not.toMatch(/onion|garlic|honey|rm_(yes|no|undo)/i);
  });

  it('events hold only columns the table has', async () => {
    await setup();
    await say('remove onion'); await tap(0); await say('clear my list');
    const cols = new Set(['phone_hash', 'journey', 'message_type', 'community', 'strictness_set', 'is_new_user']);
    for (const e of backend.state.events) for (const k of Object.keys(e)) expect(cols.has(k), k).toBe(true);
  });
});

// ─────────────────────────────────────────── taps

describe('button taps', () => {
  beforeEach(() => setup());

  it('Yes after 10 minutes asks again and removes nothing; the new button then works', async () => {
    await say('remove onion');
    later(11 * MIN);
    await tap(0);
    expect(last().body).toContain('That was a while ago');
    expect(row().restrictions).toContain('onion');
    await tap(0);
    expect(row().restrictions).not.toContain('onion');
  });

  it('the Yes of a replaced question asks again about ITS item', async () => {
    await say('remove onion');
    const old = question();
    await say('remove garlic');
    await tap(0, old);
    expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);
    expect(last().body).toContain('*onion*');
  });

  it('a made-up nonce, or none, never removes', async () => {
    await say('remove onion');
    await tapId('rm_yes:onion:abc123');
    expect(row().restrictions).toContain('onion');
    await tapId('rm_yes:onion');
    expect(row().restrictions).toContain('onion');
  });

  it('a second tap on Yes says it is already off, and keeps the undo', async () => {
    await say('remove onion');
    const q = question();
    await tap(0, q); await tap(0, q);
    expect(last().body).toBe("I'm already not flagging *onion* 🙏🏾");
    expect(waiting().need).toBe('prefs_remove_undo');
  });

  it('the same webhook delivered twice acts once', async () => {
    await say('remove onion');
    const id = question().buttons[0].id;
    await tapId(id, { id: 'wamid.dup' });
    const n = sent().length;
    await tapId(id, { id: 'wamid.dup' });
    expect(sent()).toHaveLength(n);
  });

  it('"Keep flagging" after Yes does not silently put it back: it offers Undo', async () => {
    await say('remove onion');
    const q = question();
    await tap(0, q); await tap(1, q);
    expect(row().restrictions).not.toContain('onion');
    expect(last().buttons[0].id).toBe('rm_undo:onion');
  });

  it('any other interactive message is still dropped in silence', async () => {
    for (const interactive of [
      { type: 'list_reply', list_reply: { id: 'rm_yes:onion:x' } },
      { type: 'button_reply', button_reply: { id: 'rm_yes:meat_fish:x' } },
      { type: 'button_reply', button_reply: { id: 'rm_yes:__proto__:x' } },
      { type: 'button_reply', button_reply: { id: 'other' } },
      { type: 'button_reply' }, null,
    ]) {
      expect(parseRemoveTap({ type: 'interactive', interactive })).toBeNull();
      await post({ type: 'interactive', interactive });
    }
    expect(sent()).toHaveLength(0);
  });

  it('a tap from someone who switched to BAPS changes nothing', async () => {
    await say('remove onion');
    const q = question();
    row().community = 'baps';
    await tap(0, q);
    expect(row().restrictions).toContain('onion');
  });

  it('when WhatsApp refuses buttons, the text version goes out and typed answers work', async () => {
    backend.state.failInteractive = true;
    await say('remove onion');
    expect(last().body).toContain('Reply *Yes* or *No*.');
    await say('Yes');
    expect(row().restrictions).not.toContain('onion');
    expect(last().body).toContain('Reply *undo*');
    await say('undo');
    expect(row().restrictions).toContain('onion');
  });
});

// ─────────────────────────────────────────── typed answers

describe('typed answers', () => {
  beforeEach(() => setup());

  it.each(['yes', 'Yes!', 'YES 🙏🏾', 'yes please', 'haan', 'हाँ', 'હા', "Yes, it's fine", 'yes, it’s fine', 'हाँ, ठीक है'])('yes: "%s"', async (a) => {
    await say('remove onion'); await say(a);
    expect(row().restrictions).toEqual(['garlic', 'honey']);
  });

  it.each(['no', 'No.', 'nope', 'keep it', 'nahi', 'नहीं', 'ના', 'Keep flagging', '👎'])('no: "%s"', async (a) => {
    await say('remove onion'); await say(a);
    expect(row().restrictions).toContain('onion');
    expect(waiting()).toBeNull();
    expect(claudeCalls()).toBe(0);
  });

  it.each(['ok', 'okay', 'sure', '👍', '👍🏾', '🙏🏾', 'thanks'])('not a yes: "%s" changes nothing, and the question stays with its original time', async (a) => {
    await say('remove onion');
    const at = waiting().created_at;
    await say(a);
    expect(row().restrictions).toContain('onion');
    expect(last().body).toBe(STR.en.rm_need_yes);
    expect(waiting().created_at).toBe(at);
  });

  it('"cancel" means no, and the reminders survive', async () => {
    const reminders = [{ type: 'sunset', send_at: '2099-01-01T00:00:00Z', sun_time: '2099-01-01T00:30:00Z', display: '6 PM', city: 'Austin' }];
    await setup({ user: { scheduled_reminders: reminders } });
    await say('remove onion'); await say('cancel');
    expect(last().body).toContain("I'll keep flagging");
    expect(row().scheduled_reminders).toEqual(reminders);
    await say('cancel'); // nothing waiting: the keyword is back to normal
    expect(last().body).toMatch(/reminder/i);
  });

  it('a longer sentence that starts with yes is a new message, not an answer', async () => {
    await say('remove onion'); await say('yes but is paneer safe');
    expect(row().restrictions).toContain('onion');
    expect(waiting()).toBeNull();
    expect(claudeCalls()).toBeGreaterThan(0);
  });

  it('a late yes: after 11 minutes asks again; after 25 hours is an ordinary message', async () => {
    await say('remove onion');
    later(11 * MIN);
    await say('yes');
    expect(last().body).toContain('That was a while ago');
    later(25 * 60 * MIN);
    await say('yes');
    expect(last().body).toContain('What can I help you with');
    expect(row().restrictions).toContain('onion');
  });

  it('only the cache remembers the question → yes removes nothing', async () => {
    await say('remove onion');
    const cached = JSON.stringify(row());
    row().pending_action = null;
    await env.KV.put(`user:${PHONE}`, cached);
    await say('yes');
    expect(row().restrictions).toContain('onion');
  });

  it('every answer word reaches the handler: classified as food, so the question is re-read', () => {
    for (const w of [...YES_WORDS, ...NO_WORDS, ...VAGUE_WORDS, ...UNDO_WORDS, 'put onion back']) {
      expect(classify(w).journey, w).toBe('food');
    }
  });

  it('no word is in two lists', () => {
    const all = [...YES_WORDS, ...NO_WORDS, ...VAGUE_WORDS];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('undo', () => {
  beforeEach(async () => { await setup(); await say('remove onion'); await tap(0); });

  it.each(['undo', 'Undo.', 'put it back', 'put onion back', 'wapas', 'वापस करें'])('typed "%s" puts it back', async (a) => {
    await say(a);
    expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);
    expect(last().body).toBe("Okay, I'm flagging *onion* again 🙏🏾".replace(/.*/, (m) => (a === 'वापस करें' ? STR.hi.rm_undone.replace('{item}', STR.hi.cat_onion) : m)));
    expect(waiting()).toBeNull();
  });

  it('tapped works a day later too, and twice is harmless', async () => {
    later(24 * 60 * MIN);
    await tapId('rm_undo:onion'); await tapId('rm_undo:onion');
    expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);
  });

  it('typed stops working after 10 minutes', async () => {
    later(11 * MIN);
    await say('undo');
    expect(row().restrictions).not.toContain('onion');
  });

  it('a tapped undo leaves an unrelated question alone', async () => {
    const city = serializePending({ need: 'city', intent: { journey: 'sunset', params: {} } });
    row().pending_action = city;
    await tapId('rm_undo:onion');
    expect(row().restrictions).toContain('onion');
    expect(row().pending_action).toBe(city);
  });

  it('"cancel" keeps its usual meaning here', async () => {
    await say('cancel');
    expect(last().body).toMatch(/reminder/i);
    expect(row().restrictions).not.toContain('onion');
  });
});

// ─────────────────────────────────────────── when things fail

describe('failures never say it worked', () => {
  beforeEach(() => setup());

  it('the question could not be saved → it is not asked', async () => {
    backend.state.failUsersPatch = true;
    await say('remove onion');
    expect(sent().map((m) => m.body)).toEqual([STR.en.rm_failed]);
  });

  it('the save fails → says so, nothing removed', async () => {
    await say('remove onion');
    backend.state.failUsersPatch = true;
    await tap(0);
    expect(last().body).toBe(STR.en.rm_failed);
    expect(row().restrictions).toContain('onion');
  });

  it('the fresh profile cannot be read → nothing is written from the cached copy', async () => {
    await say('remove onion');
    backend.state.failUsersSelect = 'restrictions';
    await tap(0);
    expect(last().body).toBe(STR.en.rm_failed);
    expect(row().restrictions).toEqual(['onion', 'garlic', 'honey']);
  });
});

// ─────────────────────────────────────────── together with the form

describe('together with the form', () => {
  const savePage = async (token, checked) => {
    const res = await worker.fetch(new Request(`${ORIGIN}/api/prefs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ token, checked, lang: 'en', v: 2 }),
    }), env, ctx);
    return { status: res.status, json: await res.json() };
  };
  const open = async (token) => (await worker.fetch(new Request(`${ORIGIN}/prefs?token=${token}`), env, ctx)).text();
  const full = () => liveSession({ expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString() });

  it('a page opened before the removal cannot undo it, and says why; a new link shows the new list', async () => {
    await setup({ sessions: [full()] });
    await open('tok-live');
    await say('remove onion'); await tap(0);

    const r = await savePage('tok-live', ['onion', 'garlic', 'honey']);
    expect(r).toMatchObject({ status: 410, json: { reason: 'list_changed' } });
    expect(row().restrictions).toEqual(['garlic', 'honey']);
    const dead = await open('tok-live');
    for (const l of LANGS) expect(dead).toContain(STR[l].dead_heading_changed);

    await say('change my list');
    const html = await open(new URL(last().url).searchParams.get('token'));
    expect(html).toMatch(/value="garlic" checked/);
    expect(html).not.toMatch(/value="onion" checked/);
  });

  it('a link that simply ran out still shows the usual text', async () => {
    await setup({ sessions: [liveSession({ created_at: new Date(Date.now() - SESSION_TTL_MS - 1000).toISOString(), expires_at: new Date(Date.now() - 1000).toISOString() })] });
    expect((await savePage('tok-live', [])).json.reason).toBe('expired');
    expect(await open('tok-live')).toContain('active any more');
  });

  it('saving the form retires a waiting question, so a later yes does nothing', async () => {
    await setup({ sessions: [full()] });
    await say('remove onion');
    const q = question();
    expect((await savePage('tok-live', ['onion', 'potato'])).status).toBe(200);
    expect(waiting()).toBeNull();
    await say('yes');
    expect(row().restrictions).toEqual(['onion', 'potato']);
    await tap(0, q); // the old button asks again rather than acting
    expect(row().restrictions).toEqual(['onion', 'potato']);
    expect(last().body).toContain('That was a while ago');
  });

  it('saving the form leaves a city question alone', async () => {
    const city = serializePending({ need: 'city', intent: { journey: 'sunset', params: {} } });
    await setup({ sessions: [full()], user: { pending_action: city } });
    await savePage('tok-live', ['onion']);
    expect(row().pending_action).toBe(city);
  });

  it('the receipt and "my profile" teach the phrase, only when it works', async () => {
    await setup({ sessions: [full()] });
    await savePage('tok-live', ['garlic', 'potato']);
    expect(last().body).toContain('just type *remove garlic*');
    await say('my profile');
    expect(last().body).toContain('just type *remove garlic*');

    await setup({ sessions: [full()], envOver: { PREFS_CHAT_EDIT: 'false' } });
    await savePage('tok-live', ['garlic']);
    expect(last().body).not.toContain('just type');
    await say('my profile');
    expect(last().body).not.toContain('just type');

    await setup({ list: [] });
    await say('my profile');
    expect(last().body).not.toContain('just type');
  });
});

// ─────────────────────────────────────────── stored record and words

describe('the pending record', () => {
  const intent = { journey: 'profile_update', params: {} };
  it('round-trips, and refuses anything that is not a list option', () => {
    const rec = serializePending({ need: 'prefs_remove_confirm', intent, remove_key: 'onion', nonce: 'abc' });
    expect(readPending(rec)).toMatchObject({ need: 'prefs_remove_confirm', remove_key: 'onion', nonce: 'abc' });
    for (const bad of ['meat_fish', 'onion_garlic', '', undefined, null, 5]) {
      expect(serializePending({ need: 'prefs_remove_confirm', intent, remove_key: bad }), String(bad)).toBeNull();
      expect(readPending(JSON.stringify({ ...JSON.parse(rec), remove_key: bad })), String(bad)).toBeNull();
    }
    expect(readPending(JSON.stringify({ ...JSON.parse(rec), created_at: undefined }))).toBeNull();
  });
});

describe('the words', () => {
  it('button labels fit 20 characters in every language', () => {
    for (const l of LANGS) for (const k of ['rm_yes', 'rm_no', 'rm_yes_warning', 'rm_no_warning', 'rm_undo']) {
      expect(STR[l][k].length, `${l}.${k}`).toBeLessThanOrEqual(20);
    }
  });

  it('the hint for every food, in every language, is a phrase that works', () => {
    for (const key of FOOD_KEYS) for (const l of LANGS) {
      const typed = removeHint(l, new Set([key])).match(/\*(.+)\*/)[1];
      expect(detectListEdit(typed), `${l} ${typed}`).toMatchObject({ action: 'remove', keys: [key] });
      expect(matchRestrictionKeys(EXAMPLE_WORD[key]).keys).toEqual([key]);
    }
  });

  it('"This includes …" reads as a list', () => {
    for (const key of FOOD_KEYS) expect(includesText(key), key).not.toMatch(/^including|^all forms/);
  });
});
