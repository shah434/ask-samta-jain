// ============================================
// list-edit.test.js — which messages ask to change the ingredient list
// (docs/SPEC_CHAT_REMOVE_INGREDIENT_2026-12-15.md §3). Every phrase in the spec's
// tables is a row here. Adding a phrasing = one pattern + one row.
// ============================================
import { describe, it, expect } from 'vitest';
import { detectListEdit, matchRestrictionKeys, MAX_EDIT_LENGTH } from '../src/list-edit.js';
import { classify } from '../src/classify.js';
import { EDITABLE, CATEGORY_TEXT } from '../src/restrictions.js';

const edit = (t) => classify(t).params.list_edit ?? null;

const ONE_ONION = [
  // direct command
  'remove onion', 'remove onion from my list', 'delete onion from my profile', 'take onion off my list',
  'take onion out', 'drop onion', 'unflag onion', 'untick onion', 'uncheck onion', 'cross off onion', 'clear onion',
  // stop flagging / avoiding
  'stop flagging onion', 'stop avoiding onion', "don't flag onion", 'do not flag onion any more', 'no longer flag onion',
  'stop warning me about onion', 'stop alerting me about onion', "don't warn me about onion", 'don’t flag onion',
  // polite
  'can you remove onion from my list?', 'could you please take onion off', 'please remove onion', 'pls remove onion',
  'would you remove onion from my restrictions?', "I'd like to remove onion", 'I want to remove onion from my list',
  'I want to stop avoiding onion', 'I need to take onion off my list', 'Hi Samta, please remove onion',
  // first person
  'I eat onion', 'I eat onion now', 'I can eat onion', 'I do eat onion', "I'm okay with onion", "I'm fine with onion",
  "I don't avoid onion", 'I do not avoid onion any more', 'I no longer avoid onion', "I don't mind onion",
  'onion is fine for me', 'onion is okay for me now',
  // changed circumstances
  'I started eating onion', "I've started eating onion", 'I eat onion these days', 'we eat onion now',
  'my family eats onion now', 'my doctor said I can have onion', "I'm allowed onion now",
  // mistake
  'I ticked onion by mistake', "onion shouldn't be on my list", 'onion was added by mistake', "I don't need onion on my list",
  'I never avoided onion', "onion isn't something I avoid", 'onion is not on my avoid list',
  // allow
  'allow onion', 'allow me onion', 'let me eat onion', 'okay onion', 'onion is allowed for me',
  // short
  'no onion flag', 'no more onion warning', 'onion ok', 'onion ok now', 'remove onion pls',
  // romanized
  'onion remove karo', 'pyaz hata do', 'ab pyaz khata hu', 'pyaz khata hoon', 'dungri kadhi nakho',
  // extra words are fine
  'remove onion because my wife cooks it', "I eat onion now, my doctor said it's fine", 'REMOVE ONIONS!!', 'remove the onions 🙏🏾',
];

describe('one item to remove', () => {
  it.each(ONE_ONION)('%s', (t) => {
    expect(edit(t)).toMatchObject({ action: 'remove', keys: ['onion'], bulk: false });
  });

  it.each([
    ['lehsun nikaal do', 'garlic'], ['aloo hata do', 'potato'],
    ['stop warning me about eating after sunset', 'eating_after_sunset'],
    ['turn off the milk and pulses warning', 'milk_with_pulses'],
    ["don't flag milk with pulses", 'milk_with_pulses'],
    ['stop warning me about unclear ingredients', 'unclear_source'],
    ['remove eating after sunset from my list', 'eating_after_sunset'],
  ])('%s → %s', (t, key) => {
    expect(edit(t)).toMatchObject({ action: 'remove', keys: [key] });
  });

  it('explicit means it is about the list or the flagging; the rest are loose', () => {
    for (const t of ['remove onion from my list', 'unflag onion', 'stop flagging onion', "don't flag onion", "I don't avoid onion", 'no onion flag']) {
      expect(edit(t).explicit, t).toBe(true);
    }
    for (const t of ['remove onion', 'I eat onion', 'onion ok', 'allow onion', 'pyaz hata do']) expect(edit(t).explicit, t).toBe(false);
  });
});

describe('several items, or all', () => {
  it.each([
    'remove onion and garlic', 'I eat onion and garlic now', 'take off onion & garlic', 'remove onion, garlic',
  ])('%s', (t) => expect(edit(t).keys.sort()).toEqual(['garlic', 'onion']));

  it('three', () => expect(edit('remove onion, garlic and potato').keys).toHaveLength(3));

  it.each(['remove all the roots', 'I eat all root vegetables'])('%s → roots', (t) => {
    expect(edit(t)).toMatchObject({ action: 'remove', bulk: 'roots', keys: [] });
  });
  it.each([
    'remove everything from my list', 'clear my list', 'remove all my restrictions', "I don't avoid anything", 'I eat everything now',
  ])('%s → all', (t) => expect(edit(t)).toMatchObject({ action: 'remove', bulk: 'all' }));
});

// ─────────────────────────────────────────── never a removal

const NOTHING = [
  // questions
  'can I eat onion', 'can i eat onion?', 'is onion allowed?', 'is onion allowed', 'can Jains eat onion', 'should I avoid onion', 'onion ok?',
  'I eat onion sometimes, is this ok', 'I eat onion, can I have it', 'is onion ok for me',
  // double negatives
  "don't remove onion", "don't stop flagging onion",
  // one-off
  'I ate onion by mistake', 'I ate onion yesterday', 'I eat onion today',
  // limited
  'I eat onion only when travelling', 'I eat onion but not at home', 'I eat everything except onion',
  // free from
  'I eat eggless cake', 'I eat egg-free cake', 'I eat onion-free food', 'I eat dairy-free', 'I eat food without onion', 'I eat no onion',
  // recipe, restaurant
  'remove onion from this recipe', 'remove onion from the dish', 'make it without onion', 'replace onion with something',
  'what can I use instead of onion', 'no onion no garlic', 'no onion in the curry please', 'can you make it without onion?', 'remove onion from this',
  // fasting
  'I eat onion on ekadashi', 'what should I avoid on ekadashi',
  // reminders
  'stop the sunset reminder', 'no more sunset reminders', 'stop reminding me about sunset', 'stop warning me about sunset',
  // account
  'I want to stop using the onion flag', 'delete my account', 'delete my profile',
  // someone else, or just chat
  'my husband eats onion', 'my kid eats eggs', 'okay thanks for the potato tip', "my doctor said I can't have onion",
  "I'm not okay with onion", 'onion is not ok for me', "don't allow onion", 'I hardly eat onion', "don't let me eat onion",
  // vague, and existing commands
  'start over', 'remove everything', 'my profile', 'change my list', 'reset my list', 'strict', 'hello', 'yes', 'ok', 'thanks', '',
  'what time is sunset in Austin', 'veg restaurants near me',
];
describe('nothing to do with the list', () => {
  it.each(NOTHING)('"%s"', (t) => expect(edit(t)).toBeNull());

  it('a photo caption is never a list edit', () => {
    expect(classify('remove onion', true).params.list_edit).toBeUndefined();
  });

  it(`a message over ${MAX_EDIT_LENGTH} characters is never one`, () => {
    const t = 'remove onion ';
    expect(detectListEdit(t + 'x'.repeat(MAX_EDIT_LENGTH - t.length))).not.toBeNull();
    expect(detectListEdit(t + 'x'.repeat(MAX_EDIT_LENGTH - t.length + 1))).toBeNull();
  });

  it('is quick on text made to be slow', () => {
    const t0 = performance.now();
    for (const t of ['is '.repeat(66), 'a '.repeat(100), 'my my '.repeat(33), 'onion '.repeat(33), 'from my '.repeat(25)]) detectListEdit(t);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('the opposite meaning is a request to ADD, never to remove', () => {
  it.each([
    "I don't eat onion", "I can't eat onion", 'I never eat onion', 'I stopped eating onion', 'we no longer eat onion',
    'main pyaz nahi khata', 'I avoid onion', 'I avoid onion now', 'add onion to my list', 'start flagging onion', 'flag onion',
    'I no longer eat onion', "my family doesn't matter, I avoid onion".slice(27), 'hu dungri nathi khato',
  ])('%s', (t) => expect(edit(t)).toMatchObject({ action: 'add', keys: ['onion'] }));

  it('"add honey" alone could be a recipe step', () => expect(edit('add honey')).toBeNull());
});

describe('classify only adds a note', () => {
  it('journey, blocks and every other param are what they would be without it', () => {
    for (const t of [...ONE_ONION, 'stop warning me about eating after sunset', 'I avoid honey now', 'clear my list']) {
      const { journey, params: { list_edit, ...params } } = classify(t);
      expect(list_edit, t).toBeTruthy();
      expect(['food', 'sunset'], t).toContain(journey);
      expect(Object.keys(params).every((k) => ['food_text', 'sun_kind'].includes(k)), t).toBe(true);
    }
  });
});

// ─────────────────────────────────────────── the words

describe('matchRestrictionKeys', () => {
  const keys = (t) => matchRestrictionKeys(t).keys;

  it('every option can be named by its own catalog name', () => {
    for (const key of EDITABLE) {
      const name = (CATEGORY_TEXT[key] || key.replace(/_/g, ' ')).split(/ \(| \/ |\//)[0];
      expect(keys(name), `${key}: "${name}"`).toContain(key);
    }
  });

  it('the longest name wins', () => {
    expect(keys('spring onion')).toEqual(['spring_onion']);
    expect(keys('sweet potatoes')).toEqual(['sweet_potato']);
    expect(keys('milk with pulses')).toEqual(['milk_with_pulses']);
    expect(keys('eggplant')).toEqual(['brinjal_figs']);
    expect(keys('brinjal and figs')).toEqual(['brinjal_figs']);
    expect(keys('spring onion and onion').sort()).toEqual(['onion', 'spring_onion']);
  });

  it('a food inside a bigger option is returned as the member', () => {
    for (const [t, key, member] of [
      ['ghee', 'dairy', 'ghee'], ['paneer', 'dairy', 'paneer'], ['milk', 'dairy', 'milk'], ['pickles', 'yeast', 'pickle'],
      ['soy sauce', 'yeast', 'soy sauce'], ['mayonnaise', 'eggs', 'mayonnaise'], ['tomatoes', 'multi_seed_fruit', 'tomato'],
      ['palak', 'leafy_veg', 'palak'],
    ]) expect(matchRestrictionKeys(t), t).toMatchObject({ keys: [key], member });
    expect(matchRestrictionKeys('dairy').member).toBeNull();
    expect(matchRestrictionKeys('onion powder')).toMatchObject({ keys: ['onion'], member: null });
  });

  it('look-alikes and always-allowed powders match nothing', () => {
    for (const t of ['almond milk', 'soy milk', 'coconut milk', 'peanut butter', 'cocoa butter', 'ginger ale', 'dried ginger',
      'ginger powder', 'turmeric powder', 'brussels sprouts', 'pasta', 'beetle', 'legging']) expect(keys(t), t).toEqual([]);
  });

  it('always-flagged foods are marked locked', () => {
    for (const t of ['meat', 'fish', 'gelatin', 'rennet', 'alcohol', 'wine', 'chicken']) {
      expect(matchRestrictionKeys(t), t).toMatchObject({ keys: [], locked: true });
    }
  });
});

describe('Hindi and Gujarati script: the form, not silence', () => {
  it.each(['मेरी सूची से प्याज़ हटा दो', 'મારી યાદીમાંથી ડુંગળી કાઢી નાખો'])('%s', (t) => {
    expect(edit(t)).toMatchObject({ action: 'remove', keys: [], explicit: true });
  });
  it('a food question in script is left alone', () => expect(edit('क्या मैं प्याज़ खा सकता हूँ')).toBeNull());
});
