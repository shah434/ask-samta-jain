// ============================================
// prompt-restrictions.test.js — the Jain restrictions prompt (PREFS path).
// The level path is pinned separately by prompt-baseline.test.js.
// ============================================
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSystemPrompt } from '../src/utils.js';
import { swapExact } from '../src/prompts.js';
import {
  CATEGORY_TEXT, LABEL, FOOD_KEYS, WARNING_KEYS, ROOT_KEYS, LOCKED, LEVEL_DEPENDENT_FOODS,
  collapseRoots, renderUserLists, renderRestrictionRules, RESTRICTIONS_RULESET_VERSION,
} from '../src/restrictions.js';
import { MEMBERS } from '../src/strictness.js';

const baseline = JSON.parse(
  readFileSync(new URL('./fixtures/prompt-baseline.json', import.meta.url), 'utf8')
);

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(baseline.fixedTime));
});
afterAll(() => vi.useRealTimers());

// A list given here is one saved AFTER eggs became a choice, so it means exactly what it says.
const jain = (extra = {}) => ({
  community: 'jain', timezone: 'America/New_York', city: 'Austin',
  ...(Array.isArray(extra.restrictions) && !('restrictions_set_at' in extra) ? { restrictions_set_at: '2099-01-01T00:00:00.000Z' } : {}),
  ...extra,
});
const on = { prefsOn: true };
const staticOf = (user, opts = on) => buildSystemPrompt(user, '', '', null, opts)[0].text;
const dynamicOf = (user, opts = on) => buildSystemPrompt(user, '', '', null, opts)[1].text;

describe('Jain restrictions static block — nothing from the old rules is lost', () => {
  const text = staticOf(jain());

  it('is versioned jain-v7 and no longer carries the level ruleset line', () => {
    expect(RESTRICTIONS_RULESET_VERSION).toBe('jain-v7');
    expect(text).toContain('RESTRICTIONS RULESET: jain-v7');
    expect(text).not.toContain('STRICTNESS RULESET');
  });

  it('every food category and its members are in the rendered rules', () => {
    for (const key of FOOD_KEYS) expect(text, key).toContain(CATEGORY_TEXT[key]);
    // leafy vegetables and multi-seeded fruits keep their member lists whole
    expect(text).toContain(MEMBERS.leafy_veg);
    expect(text).toContain(MEMBERS.multi_seed_fruit);
  });

  it('every vegetable the old combined "other root vegetables" list named is still in the rules, each as its own choice', () => {
    // "radish/mooli", "yam/suran", "spring-onion whites" ... -> carrot, beetroot, radish, mooli, ..., spring onion
    const tokens = MEMBERS.other_root_veg.split(/[\/,]/).map((t) => t.trim().replace('-', ' ').replace(/ whites$/, '').toLowerCase());
    expect(tokens.length).toBeGreaterThanOrEqual(11);
    const lower = text.toLowerCase();
    for (const t of tokens) expect(lower, t).toContain(t);
    // and the rules say each one is a separate choice
    expect(text).toContain('each one below is its OWN choice');
    for (const k of ROOT_KEYS) expect(text, k).toContain(`  - ${CATEGORY_TEXT[k]}`);
  });

  it('onion and garlic are separate categories in the rules', () => {
    expect(text).toContain('- Onion (all forms');
    expect(text).toContain('- Garlic (all forms');
    expect(text).not.toContain('Onion & garlic');
  });

  it('the always-not-permitted foods and their members are all named', () => {
    for (const word of [
      'Meat & fish', 'fish sauce', 'oyster sauce', 'anchovy', 'lard', 'tallow', 'suet',
      'gelatin', 'rennet', 'isinglass', 'cochineal/carmine', 'shellac', 'bone phosphate',
      'Alcohol',
    ]) expect(text, word).toContain(word);
    expect(LOCKED).toHaveLength(3);
  });

  it('eggs are a choice now: listed with the categories a user may avoid, NOT in the always-not-permitted list', () => {
    const always = text.slice(text.indexOf('ALWAYS NOT PERMITTED — every user'), text.indexOf('CATEGORIES A USER MAY AVOID'));
    expect(always).not.toMatch(/\beggs?\b/i);
    const categories = text.slice(text.indexOf('CATEGORIES A USER MAY AVOID'), text.indexOf('WARNINGS A USER MAY TURN ON'));
    expect(categories).toContain(CATEGORY_TEXT.eggs);
    expect(categories).toContain('egg white');
    expect(categories).toContain('mayonnaise');
  });

  it('the "always flag" list in the label rules no longer says eggs, and eggs are flagged by the user\'s list', () => {
    const block = text.slice(text.indexOf('ALWAYS FLAG:'), text.indexOf('COMMUNITY SPECIFIC'));
    const notPermitted = block.slice(0, block.indexOf('(not permitted for any user)'));
    expect(notPermitted).not.toMatch(/\beggs\b/i);
    expect(block).toMatch(/Flag these ONLY by the user's list: honey, eggs,/);
  });

  it('the protein-powder line follows the user\'s list for egg white', () => {
    expect(text).toContain('egg white is NOT SAFE only if this user avoids eggs');
    expect(text).not.toContain('egg white NOT SAFE;');
  });

  it('keeps the derivatives rule and the dried ginger/turmeric exception', () => {
    expect(text).toContain('DERIVATIVES RULE');
    expect(text).toContain('potato starch = potato');
    expect(text).toContain('dried ginger/turmeric powder');
  });

  it('keeps the E-number tiers (lists untouched)', () => {
    expect(text).toContain('E120 — Cochineal');
    expect(text).toContain('E542 — Edible bone phosphate');
    expect(text).toContain('E153 E270 E322 E325 E326 E327 E422 E430 E431 E432');
    expect(text).toContain('E471 — mono and diglycerides');
    expect(text).toContain('E631 — disodium inosinate');
    expect(text).toContain('E920 — L-cysteine');
  });

  it('describes all three warnings', () => {
    for (const key of WARNING_KEYS) expect(text, key).toContain(LABEL[key]);
  });

  it('states the new-user rule with the PREFS_OFFER marker, and has no MULTILEVEL marker', () => {
    expect(text).toContain('NEW USER');
    expect(text).toContain('PREFS_OFFER:true');
    expect(text).not.toContain('MULTILEVEL');
  });

  it('keeps unrelated sections (cosmetics, unclear image, fasting, calendar)', () => {
    expect(text).toContain('COSMETICS AND SKINCARE');
    expect(text).toContain('UNCLEAR IMAGE:');
    expect(text).toContain('USE CASE: FASTING');
    expect(text).toContain('PARYUSHANA OVERRIDE');
  });
});

describe('Jain restrictions static block — no level wording survives', () => {
  // The one place level words are allowed is the instruction telling Claude NEVER
  // to use them. Cut that section out before scanning.
  const full = staticOf(jain());
  const a = full.indexOf('RESTRICTIONS HANDLING:');
  const b = full.indexOf('PROFILE UPDATES — CRITICAL:');
  const scanned = full.slice(0, a) + full.slice(b);
  const LEVEL_WORDS = /\bModerate\b|\bFlexible\b|\bFlex\b|\bStrict\b(?!er|est)|strictness|STRICTNESS|MULTILEVEL|\blevels?\b|\bLevel\b/;

  it('the section markers exist', () => {
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
  });

  it('no Strict / Moderate / Flexible / "level" / strictness anywhere else', () => {
    const offenders = scanned.split('\n').filter((l) => LEVEL_WORDS.test(l));
    expect(offenders).toEqual([]);
  });
});

describe('static block is shared (cache) and differs from the level path', () => {
  it('identical for every Jain user on the restrictions path, whatever their list', () => {
    const a = staticOf(jain({ restrictions: ['potato'] }));
    const b = staticOf(jain({ strictness: 'strict' }));
    const c = staticOf(jain({}));
    expect(a === b && b === c).toBe(true);
  });

  it('differs from the pre-restrictions Jain block', () => {
    expect(staticOf(jain()) === baseline.static.jain).toBe(false);
  });

  it('keeps the cache_control shape', () => {
    const sys = buildSystemPrompt(jain(), '', '', null, on);
    expect(sys).toHaveLength(2);
    expect(sys[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(sys[1].cache_control).toBeUndefined();
  });
});

describe('the level path is untouched when the switch is off or the user is BAPS', () => {
  const cases = baseline.cases;
  for (const c of cases) {
    for (const opts of [{}, { prefsOn: false }, undefined]) {
      it(`${c.name} with opts=${JSON.stringify(opts)} is byte-identical`, () => {
        const sys = buildSystemPrompt(c.user, c.calendar, c.sun, c.search, opts);
        expect(sys[0].text === baseline.static[c.user.community]).toBe(true);
        expect(sys[1].text).toBe(c.dynamic);
      });
    }
  }

  it('BAPS users stay on levels even with prefsOn: true', () => {
    for (const c of cases.filter((x) => x.user.community === 'baps')) {
      const sys = buildSystemPrompt(c.user, c.calendar, c.sun, c.search, on);
      expect(sys[0].text === baseline.static.baps).toBe(true);
      expect(sys[1].text).toBe(c.dynamic);
    }
  });

  it('prefsOn must be exactly true', () => {
    const c = cases.find((x) => x.name === 'jain-strict');
    for (const prefsOn of ['true', 1, 'yes']) {
      const sys = buildSystemPrompt(c.user, '', '', null, { prefsOn });
      expect(sys[0].text === baseline.static.jain).toBe(true);
    }
  });
});

describe('dynamic block — the per-user list', () => {
  it('a saved list is rendered as avoided / eats freely / warnings', () => {
    const d = dynamicOf(jain({ restrictions: ['potato', 'honey', 'unclear_source'] }));
    expect(d).toContain('THIS USER AVOIDS: Potato, Honey');
    expect(d).toContain('THIS USER EATS FREELY: Onion, Garlic, Mushrooms,');
    expect(d).toContain('WARNINGS ON: Unclear-source ingredients');
    expect(d).toContain('WARNINGS OFF: Eating after sunset, Milk mixed with pulses');
    expect(d).toContain('ALWAYS NOT PERMITTED (everyone):');
  });

  it('an existing user is rendered from their level (nothing changes on deploy)', () => {
    const strict = dynamicOf(jain({ strictness: 'strict' }));
    expect(strict).toContain('THIS USER AVOIDS: Onion, Garlic, Potato, Mushrooms, Honey, Eggs, Brinjal/eggplant & figs, Yeast & fermented foods, Sprouted pulses, Fresh ginger & turmeric root, All root vegetables');
    expect(strict).toContain('WARNINGS ON: Unclear-source ingredients, Eating after sunset, Milk mixed with pulses');
    const moderate = dynamicOf(jain({ strictness: 'moderate' }));
    expect(moderate).toContain('THIS USER AVOIDS: Onion, Garlic, Potato, Mushrooms, Honey, Eggs\n');
    expect(moderate).toContain('THIS USER EATS FREELY: Brinjal/eggplant & figs, Yeast & fermented foods, Sprouted pulses, Fresh ginger & turmeric root, All root vegetables, Dairy,');
    expect(moderate).toContain('WARNINGS ON: Unclear-source ingredients\n');
    const flex = dynamicOf(jain({ strictness: 'flex' }));
    expect(flex).toContain('THIS USER AVOIDS: Eggs\n'); // a level always avoided eggs, and still does
    expect(flex).toContain('WARNINGS ON: none');
  });

  it('an empty saved list is an answer, not a new user', () => {
    const d = dynamicOf(jain({ restrictions: [], strictness: 'strict' }));
    expect(d).toContain('THIS USER AVOIDS: nothing beyond the always-not-permitted foods');
    expect(d).not.toContain('NOT SET YET');
  });

  it('a new user is told the list is not set', () => {
    const d = dynamicOf(jain({}));
    expect(d).toContain("THIS USER'S LIST: NOT SET YET");
    expect(d).not.toContain('THIS USER AVOIDS');
  });

  it('carries the two fixed instruction lines', () => {
    const d = dynamicOf(jain({ restrictions: [] }));
    expect(d).toContain('Judge ONLY against the lists above. Do not apply rules the user has not ticked');
    expect(d).toContain('Ignore any level names (Strict, Moderate, Flexible) in earlier messages');
    // the new-user variant still says to ignore level names
    expect(dynamicOf(jain({}))).toContain('Ignore any level names');
  });

  it('has no Strictness line and no MULTILEVEL override on this path', () => {
    for (const user of [jain({}), jain({ strictness: 'flex' }), jain({ restrictions: ['potato'] })]) {
      const d = dynamicOf(user);
      expect(d).not.toContain('Strictness:');
      expect(d).not.toContain('STRICTNESS OVERRIDE');
      expect(d).not.toContain('MULTILEVEL');
    }
  });

  it('noList leaves the list out but keeps the rest of the profile', () => {
    const d = dynamicOf(jain({ restrictions: ['potato'] }), { prefsOn: true, noList: true });
    expect(d).not.toContain('THIS USER AVOIDS');
    expect(d).not.toContain('WARNINGS ON');
    expect(d).toContain('CURRENT USER PROFILE:');
    expect(d).toContain('Community: jain');
    expect(d).toContain('Language: en');
  });

  it('noList does not change the static block (cache stays shared)', () => {
    expect(staticOf(jain(), { prefsOn: true, noList: true }) === staticOf(jain())).toBe(true);
  });

  it('other dynamic parts still appear (calendar, sun, search)', () => {
    const sys = buildSystemPrompt(jain({ restrictions: [] }), 'CAL-DATA', 'SUN-DATA', 'SEARCH-SNIPPETS', on);
    expect(sys[1].text).toContain('JAIN CALENDAR — NEXT 30 DAYS:\nCAL-DATA');
    expect(sys[1].text).toContain('SUN-DATA');
    expect(sys[1].text).toContain('SEARCH-SNIPPETS');
  });
});

describe('renderUserLists / renderRestrictionRules', () => {
  it('lists every food exactly once between AVOIDS and EATS FREELY (root vegetables shown as one entry when all or none are avoided)', () => {
    const r = renderUserLists({ restrictions_set_at: '2099-01-01T00:00:00.000Z', restrictions: ['potato', 'dairy'] });
    const avoids = r.match(/THIS USER AVOIDS: (.*)/)[1].split(', ');
    const eats = r.match(/THIS USER EATS FREELY: (.*)/)[1].split(', ');
    expect(avoids.sort()).toEqual(['Dairy', 'Potato']);
    const expectedEats = collapseRoots(FOOD_KEYS.filter((k) => !['potato', 'dairy'].includes(k))).map((k) => LABEL[k]);
    expect(eats.sort()).toEqual(expectedEats.sort());
    expect(eats).toContain('All root vegetables');
    expect(eats).not.toContain('Carrot');
  });

  it('when only SOME root vegetables are avoided, each is named on its side', () => {
    const r = renderUserLists({ restrictions_set_at: '2099-01-01T00:00:00.000Z', restrictions: ['beetroot', 'radish'] });
    expect(r).toContain('THIS USER AVOIDS: Beetroot, Radish (mooli)');
    const eats = r.match(/THIS USER EATS FREELY: (.*)/)[1];
    expect(eats).toContain('Carrot');
    expect(eats).toContain('Yam (suran)');
    expect(eats).not.toContain('Beetroot');
    expect(eats).not.toContain('All root vegetables');
  });

  it('when ALL root vegetables are avoided they are one entry on the avoid side', () => {
    const r = renderUserLists({ restrictions_set_at: '2099-01-01T00:00:00.000Z', restrictions: ROOT_KEYS });
    expect(r).toContain('THIS USER AVOIDS: All root vegetables');
    expect(r.match(/THIS USER EATS FREELY: (.*)/)[1]).not.toContain('Carrot');
  });

  it('an old saved list (onion_garlic) is told to Claude as onion AND garlic', () => {
    expect(renderUserLists({ restrictions_set_at: '2099-01-01T00:00:00.000Z', restrictions: ['onion_garlic'] })).toContain('THIS USER AVOIDS: Onion, Garlic');
  });

  it('the new-user rule names onion, garlic and the root vegetables', () => {
    const text = staticOf(jain());
    expect(text).toContain('An ingredient that some users avoid gets a ⚠️ line');
    expect(text).toMatch(/onion, garlic, potato,\s+mushrooms, honey, eggs, any root vegetable \(carrot, beetroot/);
  });

  it('the new-user foods are the level-dependent ones: everything but dairy, leafy vegetables and multi-seeded fruit', () => {
    expect(LEVEL_DEPENDENT_FOODS).toHaveLength(21);
    expect(LEVEL_DEPENDENT_FOODS).toContain('eggs');
    expect(LEVEL_DEPENDENT_FOODS).not.toContain('dairy');
    expect(LEVEL_DEPENDENT_FOODS).toContain('onion');
    expect(LEVEL_DEPENDENT_FOODS).toContain('garlic');
  });

  it('rules text never says level', () => {
    expect(renderRestrictionRules()).not.toMatch(/\blevels?\b|Strict|Moderate|Flexible/);
  });
});

describe('swapExact', () => {
  it('replaces exactly one occurrence, literally ($ patterns are not special)', () => {
    expect(swapExact('a b c', [['b', '$& $1']], 't')).toBe('a $& $1 c');
  });

  it('throws when the target is missing', () => {
    expect(() => swapExact('a b c', [['x', 'y']], 'label')).toThrow(/label.*found 0/);
  });

  it('throws when the target appears twice', () => {
    expect(() => swapExact('a b b', [['b', 'y']], 'label')).toThrow(/found 2/);
  });

  it('applies swaps in order', () => {
    expect(swapExact('a', [['a', 'b'], ['b', 'c']], 't')).toBe('c');
  });
});
