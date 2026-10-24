// ============================================
// restrictions.test.js — pure-logic tests for the Jain restrictions model.
// The headline promise: an existing user's level maps to a list that gives
// EXACTLY the verdicts the old nested-level rule gave.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  LOCKED, EDITABLE, FOOD_KEYS, WARNING_KEYS, ROOT_KEYS, LEGACY_KEYS, ALL_ROOTS, LEVEL_DEPENDENT_FOODS,
  EGGS_OPTION_SINCE, EGGS_OPTION_SINCE_MS,
  isEditable, expandLegacyKeys, collapseRoots, LEVEL_PRESET_THRESHOLD, deriveFromLevel,
  effectiveRestrictions, fallbackLevel, prefsEnabledFor, usesRestrictions,
  shouldOfferForm, PREFS_OFFER_MAX,
} from '../src/restrictions.js';
import { THRESHOLD, MEMBERS, LEVELS, ORDINAL } from '../src/strictness.js';

// What each OLD combined category became (written out here, not read from the
// module under test, so the test is an independent check).
const SPLIT = {
  onion_garlic: ['onion', 'garlic'],
  other_root_veg: ['carrot', 'beetroot', 'radish', 'turnip', 'yam', 'sweet_potato', 'taro', 'leek', 'spring_onion', 'lotus_root', 'water_chestnut'],
};

// A list saved AFTER eggs became a choice (means exactly what it says); and one saved BEFORE.
const FRESH = { restrictions_set_at: '2099-01-01T00:00:00.000Z' };

describe('catalog', () => {
  it('has 24 food keys + 3 warning keys = 27 editable, and 3 locked, no overlap, no duplicates', () => {
    expect(FOOD_KEYS).toHaveLength(24);
    expect(ROOT_KEYS).toHaveLength(11);
    expect(WARNING_KEYS).toEqual(['unclear_source', 'eating_after_sunset', 'milk_with_pulses']);
    expect(EDITABLE).toEqual([...FOOD_KEYS, ...WARNING_KEYS]);
    expect(new Set(EDITABLE).size).toBe(27);
    expect(LOCKED).toEqual(['meat_fish', 'animal_derived', 'alcohol']);
    expect(EDITABLE.filter((k) => LOCKED.includes(k))).toEqual([]);
  });

  it('every locked key is never-permitted (99) in the old threshold table', () => {
    for (const key of LOCKED) expect(THRESHOLD[key]).toBe(99);
  });

  it('every editable key has a preset threshold from strictness.js', () => {
    for (const key of EDITABLE) {
      expect(typeof LEVEL_PRESET_THRESHOLD[key]).toBe('number');
    }
    // ginger_turmeric splits: only the fresh root is editable.
    expect(LEVEL_PRESET_THRESHOLD.fresh_ginger_turmeric).toBe(THRESHOLD.ginger_turmeric.fresh);
    expect(EDITABLE).not.toContain('ginger_turmeric');
  });

  it('every food key copies its THRESHOLD entry exactly (no retyping drift); the split keys use their old combined category', () => {
    const plain = FOOD_KEYS.filter((k) => !['fresh_ginger_turmeric', 'onion', 'garlic', ...ROOT_KEYS].includes(k));
    for (const key of plain) expect(LEVEL_PRESET_THRESHOLD[key], key).toBe(THRESHOLD[key]);
    for (const key of SPLIT.onion_garlic) expect(LEVEL_PRESET_THRESHOLD[key], key).toBe(THRESHOLD.onion_garlic);
    for (const key of SPLIT.other_root_veg) expect(LEVEL_PRESET_THRESHOLD[key], key).toBe(THRESHOLD.other_root_veg);
  });

  it('warning keys are not in strictness.js; their thresholds come from the old prompt text', () => {
    for (const key of WARNING_KEYS) expect(THRESHOLD[key]).toBeUndefined();
    expect(LEVEL_PRESET_THRESHOLD.unclear_source).toBe(3);
    expect(LEVEL_PRESET_THRESHOLD.eating_after_sunset).toBe(2);
    expect(LEVEL_PRESET_THRESHOLD.milk_with_pulses).toBe(2);
  });

  it('isEditable', () => {
    expect(isEditable('potato')).toBe(true);
    expect(isEditable('meat_fish')).toBe(false);
    expect(isEditable('ginger_turmeric')).toBe(false);
    expect(isEditable('nonsense')).toBe(false);
  });
});

describe('deriveFromLevel — the table in spec §5', () => {
  it('Strict avoids every level-dependent food (onion, garlic and every root vegetable included) and turns on all three warnings', () => {
    expect([...deriveFromLevel('strict')].sort()).toEqual([
      'brinjal_figs', 'eating_after_sunset', 'eggs', 'fresh_ginger_turmeric', 'honey', 'milk_with_pulses',
      'mushroom', 'onion', 'garlic', 'potato', 'sprouted_pulses', 'unclear_source', 'yeast',
      ...SPLIT.other_root_veg,
    ].sort());
    expect(deriveFromLevel('strict').size).toBe(24);
  });

  it('Moderate avoids onion, garlic, potato, mushroom, honey and warns on unclear sources only (no root vegetable)', () => {
    expect([...deriveFromLevel('moderate')].sort()).toEqual(
      ['eggs', 'garlic', 'honey', 'mushroom', 'onion', 'potato', 'unclear_source']
    );
    for (const k of SPLIT.other_root_veg) expect(deriveFromLevel('moderate').has(k), k).toBe(false);
  });

  it('Flexible avoids only eggs (which every level has always avoided)', () => {
    expect([...deriveFromLevel('flex')]).toEqual(['eggs']);
  });

  it('levels nest: strict ⊇ moderate ⊇ flex', () => {
    const [strict, moderate, flex] = ['strict', 'moderate', 'flex'].map(deriveFromLevel);
    for (const k of moderate) expect(strict.has(k)).toBe(true);
    for (const k of flex) expect(moderate.has(k)).toBe(true);
  });

  it('unknown level → empty set', () => {
    expect(deriveFromLevel('nope').size).toBe(0);
    expect(deriveFromLevel(undefined).size).toBe(0);
  });

  it('old prompt behaviour per level for the warnings (RULES_JAIN)', () => {
    // unclear source: flagged at Strict and Moderate, permitted at Flexible
    expect(deriveFromLevel('strict').has('unclear_source')).toBe(true);
    expect(deriveFromLevel('moderate').has('unclear_source')).toBe(true);
    expect(deriveFromLevel('flex').has('unclear_source')).toBe(false);
    // after sunset / milk with pulses: Strict only
    for (const key of ['eating_after_sunset', 'milk_with_pulses']) {
      expect(deriveFromLevel('strict').has(key), key).toBe(true);
      expect(deriveFromLevel('moderate').has(key), key).toBe(false);
      expect(deriveFromLevel('flex').has(key), key).toBe(false);
    }
  });

  it('dairy, leafy veg, multi-seed fruit are never avoided by any level', () => {
    for (const level of LEVELS) {
      const d = deriveFromLevel(level);
      for (const k of ['dairy', 'leafy_veg', 'multi_seed_fruit']) expect(d.has(k)).toBe(false);
    }
  });
});

describe('verdict equivalence with the old rule (the "nothing changes on deploy" promise)', () => {
  // Old rule (strictness.js header): a food is allowed iff userOrdinal >= threshold.
  const oldAllowed = (level, key) => ORDINAL[level] >= LEVEL_PRESET_THRESHOLD[key];

  it('for every level and every editable key: avoided ⇔ not allowed under the old rule', () => {
    for (const level of LEVELS) {
      const { avoided } = effectiveRestrictions({ strictness: level });
      for (const key of EDITABLE) {
        expect(avoided.has(key), `${level}/${key}`).toBe(!oldAllowed(level, key));
      }
    }
  });

  it('the old rule agrees with the ORIGINAL THRESHOLD table, not just the copy (each old combined category now means all of its parts)', () => {
    for (const level of LEVELS) {
      const eff = effectiveRestrictions({ strictness: level });
      for (const [key, thr] of Object.entries(THRESHOLD)) {
        if (typeof thr === 'object') {
          const fresh = ORDINAL[level] >= thr.fresh;
          expect(eff.avoided.has('fresh_ginger_turmeric')).toBe(!fresh);
        } else if (key in SPLIT) {
          for (const part of SPLIT[key]) {
            expect(eff.avoided.has(part), `${level}/${key}→${part}`).toBe(ORDINAL[level] < thr);
          }
        } else if (EDITABLE.includes(key)) {
          expect(eff.avoided.has(key), `${level}/${key}`).toBe(ORDINAL[level] < thr);
        } else {
          // locked: never allowed at any level, always in `all`
          expect(eff.all.has(key), `${level}/${key}`).toBe(true);
        }
      }
    }
  });
});

describe('effectiveRestrictions', () => {
  it('stored array → source form, answered', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: ['potato', 'honey'] });
    expect(r.source).toBe('form');
    expect(r.answered).toBe(true);
    expect([...r.avoided].sort()).toEqual(['honey', 'potato']);
  });

  it('empty array is a real answer (avoids only the locked four), not "unanswered"', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: [] });
    expect(r.answered).toBe(true);
    expect(r.source).toBe('form');
    expect(r.avoided.size).toBe(0);
    expect([...r.all].sort()).toEqual([...LOCKED].sort());
  });

  it('empty array beats a strictness level (restrictions take precedence)', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: [], strictness: 'strict' });
    expect(r.source).toBe('form');
    expect(r.avoided.size).toBe(0);
  });

  it('null / undefined / missing restrictions fall through to the level', () => {
    for (const restrictions of [null, undefined]) {
      const r = effectiveRestrictions({ restrictions, strictness: 'moderate' });
      expect(r.source).toBe('level');
      expect(r.answered).toBe(true);
      expect(r.avoided.has('onion') && r.avoided.has('garlic')).toBe(true);
    }
    expect(effectiveRestrictions({ strictness: 'moderate' }).source).toBe('level');
  });

  it('nothing at all → source none, not answered, only locked keys', () => {
    for (const user of [{}, null, undefined, { restrictions: null, strictness: null }]) {
      const r = effectiveRestrictions(user);
      expect(r.source).toBe('none');
      expect(r.answered).toBe(false);
      expect(r.avoided.size).toBe(0);
      expect([...r.all].sort()).toEqual([...LOCKED].sort());
    }
  });

  it('a non-array restrictions value is ignored, not treated as an answer', () => {
    for (const restrictions of [{}, 5, true, 'not json', '{"a":1}']) {
      expect(effectiveRestrictions({ restrictions }).source, String(restrictions)).toBe('none');
    }
  });

  it('a double-encoded JSON array string still works', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: '["potato"]' });
    expect(r.source).toBe('form');
    expect([...r.avoided]).toEqual(['potato']);
    expect(effectiveRestrictions({ ...FRESH, restrictions: '[]' }).answered).toBe(true);
  });

  it('drops unknown keys, locked keys, non-strings and duplicates', () => {
    const r = effectiveRestrictions({
      ...FRESH,
      restrictions: ['potato', 'potato', 'meat_fish', 'alcohol', 'animal_derived', 'made_up', 7, null, 'ginger_turmeric'],
    });
    expect([...r.avoided]).toEqual(['potato']);
    // locked keys are in `all` because they are ALWAYS in it, not because they were stored
    expect([...r.all].sort()).toEqual([...LOCKED, 'potato'].sort());
  });

  it('an invalid strictness value is treated as unset', () => {
    expect(effectiveRestrictions({ strictness: 'banana' }).source).toBe('none');
    expect(effectiveRestrictions({ strictness: '' }).source).toBe('none');
  });

  it('legacy level spellings still resolve (very_strict → strict, relaxed → flex)', () => {
    expect(effectiveRestrictions({ strictness: 'very_strict' }).avoided.has('carrot')).toBe(true);
    expect([...effectiveRestrictions({ strictness: 'relaxed' }).avoided]).toEqual(['eggs']);
    expect([...effectiveRestrictions({ strictness: 'flexible' }).avoided]).toEqual(['eggs']);
  });

  it('returns Sets; `all` is LOCKED ∪ ticked foods, and a warning never lands in it', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: ['honey', 'unclear_source', 'eating_after_sunset'] });
    expect(r.avoided).toBeInstanceOf(Set);
    expect(r.all).toBeInstanceOf(Set);
    expect([...r.foods]).toEqual(['honey']);
    expect([...r.warnings].sort()).toEqual(['eating_after_sunset', 'unclear_source']);
    expect([...r.avoided].sort()).toEqual(['eating_after_sunset', 'honey', 'unclear_source']);
    expect([...r.all].sort()).toEqual([...LOCKED, 'honey'].sort());
  });
});

describe('the split: onion, garlic and each root vegetable are their own options', () => {
  it('no vegetable was lost: the new root options are exactly the old list\'s members', () => {
    // MEMBERS.other_root_veg is the old combined list, e.g. "radish/mooli, yam/suran, spring-onion whites"
    const oldMembers = MEMBERS.other_root_veg.split(',').map((m) => m.trim());
    expect(oldMembers).toHaveLength(ROOT_KEYS.length);
    expect(ROOT_KEYS).toEqual(SPLIT.other_root_veg);
    // spot-check the names that carry two spellings or a qualifier
    expect(oldMembers).toContain('radish/mooli');
    expect(oldMembers).toContain('spring-onion whites');
    expect(ROOT_KEYS).toContain('radish');
    expect(ROOT_KEYS).toContain('spring_onion');
  });

  it('the old combined keys are no longer options', () => {
    expect(isEditable('onion_garlic')).toBe(false);
    expect(isEditable('other_root_veg')).toBe(false);
    expect(EDITABLE).not.toContain('onion_garlic');
    expect(EDITABLE).not.toContain('other_root_veg');
    expect(EDITABLE).toContain('onion');
    expect(EDITABLE).toContain('garlic');
  });

  it('LEGACY_KEYS says what each old key became', () => {
    expect(LEGACY_KEYS).toEqual(SPLIT);
  });

  it('a list saved BEFORE the split still avoids what it avoided (never "avoid nothing")', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: ['onion_garlic'] });
    expect([...r.foods].sort()).toEqual(['garlic', 'onion']);
    expect(r.answered).toBe(true);
    expect(r.source).toBe('form');

    const roots = effectiveRestrictions({ ...FRESH, restrictions: ['other_root_veg'] });
    expect([...roots.foods].sort()).toEqual([...SPLIT.other_root_veg].sort());
  });

  it('old and new keys mix, de-duplicate, and unknown keys are still dropped', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: ['onion_garlic', 'onion', 'potato', 'made_up', 'meat_fish', 'unclear_source'] });
    expect([...r.foods].sort()).toEqual(['garlic', 'onion', 'potato']);
    expect([...r.warnings]).toEqual(['unclear_source']);
  });

  it('a double-encoded old list is translated too', () => {
    expect([...effectiveRestrictions({ ...FRESH, restrictions: '["onion_garlic"]' }).foods].sort()).toEqual(['garlic', 'onion']);
  });

  it('fallbackLevel understands an old list (rolling back never loosens it)', () => {
    expect(fallbackLevel(['onion_garlic'])).toBe('moderate');
    expect(fallbackLevel(['other_root_veg'])).toBe('strict');
  });

  it('expandLegacyKeys: translates, de-duplicates, ignores non-strings, leaves new keys alone', () => {
    expect(expandLegacyKeys(['onion_garlic']).sort()).toEqual(['garlic', 'onion']);
    expect(expandLegacyKeys(['onion', 'onion_garlic'])).toHaveLength(2);
    expect(expandLegacyKeys(['potato', 7, null, {}, 'carrot'])).toEqual(['potato', 'carrot']);
    expect(expandLegacyKeys(undefined)).toEqual([]);
    expect(expandLegacyKeys([])).toEqual([]);
  });

  it('levels keep their meaning: Moderate avoids onion and garlic but no root vegetable; Strict avoids all of them', () => {
    const mod = effectiveRestrictions({ strictness: 'moderate' });
    expect(mod.foods.has('onion') && mod.foods.has('garlic')).toBe(true);
    expect(ROOT_KEYS.some((k) => mod.foods.has(k))).toBe(false);
    const strict = effectiveRestrictions({ strictness: 'strict' });
    expect(ROOT_KEYS.every((k) => strict.foods.has(k))).toBe(true);
    expect([...effectiveRestrictions({ strictness: 'flex' }).foods]).toEqual(['eggs']); // only eggs
  });

  it('a user can avoid some root vegetables and not others', () => {
    const r = effectiveRestrictions({ ...FRESH, restrictions: ['beetroot', 'radish'] });
    expect([...r.foods].sort()).toEqual(['beetroot', 'radish']);
    expect(r.all.has('carrot')).toBe(false);
  });

  it('the foods that make a new user\'s verdict "depends on your list" are the level-dependent ones', () => {
    expect(LEVEL_DEPENDENT_FOODS).toHaveLength(21); // 24 foods minus dairy, leafy vegetables, multi-seeded fruit
    for (const k of ['onion', 'garlic', 'potato', 'eggs', ...ROOT_KEYS]) expect(LEVEL_DEPENDENT_FOODS).toContain(k);
    for (const k of ['dairy', 'leafy_veg', 'multi_seed_fruit']) expect(LEVEL_DEPENDENT_FOODS).not.toContain(k);
  });
});

describe('collapseRoots (display only)', () => {
  it('replaces all eleven with one entry, at the position of the first', () => {
    expect(collapseRoots(['onion', ...ROOT_KEYS, 'honey'])).toEqual(['onion', ALL_ROOTS, 'honey']);
    expect(ALL_ROOTS).toBe('all_roots');
  });
  it('leaves a partial set as it is', () => {
    expect(collapseRoots(['carrot', 'yam'])).toEqual(['carrot', 'yam']);
    expect(collapseRoots(ROOT_KEYS.slice(0, 10))).toEqual(ROOT_KEYS.slice(0, 10));
  });
  it('handles empty and missing input', () => {
    expect(collapseRoots([])).toEqual([]);
    expect(collapseRoots(undefined)).toEqual([]);
  });
});

describe('fallbackLevel — rollback never more lenient than the list', () => {
  it('examples', () => {
    expect(fallbackLevel([])).toBe('flex');
    expect(fallbackLevel(['potato'])).toBe('moderate');
    expect(fallbackLevel(['onion', 'garlic', 'potato', 'mushroom', 'honey'])).toBe('moderate');
    expect(fallbackLevel(['onion'])).toBe('moderate');
    expect(fallbackLevel(['carrot'])).toBe('strict');
    expect(fallbackLevel(['garlic', 'beetroot'])).toBe('strict');
    expect(fallbackLevel(['unclear_source'])).toBe('moderate');
    expect(fallbackLevel(['potato', 'unclear_source'])).toBe('moderate');
    expect(fallbackLevel(['eating_after_sunset'])).toBe('strict');
    expect(fallbackLevel(['milk_with_pulses'])).toBe('strict');
    expect(fallbackLevel(['potato', 'yeast'])).toBe('strict');
    expect(fallbackLevel(['dairy'])).toBe('strict'); // no level covers it → strictest
    expect(fallbackLevel(undefined)).toBe('flex');
  });

  it('ignores unknown / locked keys', () => {
    expect(fallbackLevel(['made_up', 'meat_fish'])).toBe('flex');
  });

  // The property: the level fallbackLevel returns avoids at least everything the
  // list does (so rolling back can never be more lenient), and no looser level
  // would do. Trying EVERY list is no longer possible (26 options is 67 million
  // lists), so: every single option, every pair, and 20,000 reproducible random
  // lists. Levels are nested and each option has ONE threshold, so what matters is
  // the strictest option in the list; singles and pairs cover every combination of
  // thresholds, and the random lists cover big mixed ones.
  function checkFallback(list) {
    const level = fallbackLevel(list);
    const derived = deriveFromLevel(level);
    // 'strict' is allowed NOT to cover (when nothing does); every other level must
    if (level !== 'strict') {
      expect(list.every((k) => derived.has(k)), `${level} must cover ${list}`).toBe(true);
    }
    // loosest: any strictly looser level must fail to cover
    for (const l of LEVELS.filter((x) => ORDINAL[x] > ORDINAL[level])) {
      const d = deriveFromLevel(l);
      expect(list.every((k) => d.has(k)), `${l} should not cover ${list}`).toBe(false);
    }
  }

  it('the level covers the list and no looser level does: every single option and every pair', () => {
    for (const a of EDITABLE) {
      checkFallback([a]);
      for (const b of EDITABLE) if (a < b) checkFallback([a, b]);
    }
  });

  it('...and for 20,000 reproducible random lists of every size', () => {
    let seed = 20261022;
    const next = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let n = 0; n < 20000; n++) {
      const density = next(); // from near-empty to near-full lists
      checkFallback(EDITABLE.filter(() => next() < density));
    }
  });
});

describe('prefsEnabledFor', () => {
  it('false / absent / garbage → off', () => {
    expect(prefsEnabledFor({ PREFS_ENABLED: 'false' }, 'abc')).toBe(false);
    expect(prefsEnabledFor({}, 'abc')).toBe(false);
    expect(prefsEnabledFor(undefined, 'abc')).toBe(false);
    expect(prefsEnabledFor({ PREFS_ENABLED: 'yes' }, 'abc')).toBe(false);
    expect(prefsEnabledFor({ PREFS_ENABLED: '' }, 'abc')).toBe(false);
  });

  it('true → on for everyone, case/space tolerant', () => {
    expect(prefsEnabledFor({ PREFS_ENABLED: 'true' }, 'abc')).toBe(true);
    expect(prefsEnabledFor({ PREFS_ENABLED: ' TRUE ' }, undefined)).toBe(true);
  });

  it('testers → only listed phone hashes', () => {
    const env = { PREFS_ENABLED: 'testers', PREFS_TESTERS: 'h1, h2 ,h3' };
    expect(prefsEnabledFor(env, 'h2')).toBe(true);
    expect(prefsEnabledFor(env, 'h9')).toBe(false);
    expect(prefsEnabledFor(env, '')).toBe(false);
    expect(prefsEnabledFor(env, undefined)).toBe(false);
    expect(prefsEnabledFor({ PREFS_ENABLED: 'testers' }, 'h1')).toBe(false);
    expect(prefsEnabledFor({ PREFS_ENABLED: 'testers', PREFS_TESTERS: '' }, 'h1')).toBe(false);
  });
});

describe('usesRestrictions', () => {
  it('needs the switch on AND a non-BAPS community', () => {
    expect(usesRestrictions({ community: 'jain' }, true)).toBe(true);
    expect(usesRestrictions({ community: 'jain' }, false)).toBe(false);
    expect(usesRestrictions({ community: 'baps' }, true)).toBe(false);
    expect(usesRestrictions({ community: 'baps' }, false)).toBe(false);
  });

  it('missing community defaults to Jain', () => {
    expect(usesRestrictions({}, true)).toBe(true);
    expect(usesRestrictions({ community: null }, true)).toBe(true);
    expect(usesRestrictions(undefined, true)).toBe(true);
  });

  it('prefsOn must be exactly true (no truthy leakage)', () => {
    expect(usesRestrictions({ community: 'jain' }, 'true')).toBe(false);
    expect(usesRestrictions({ community: 'jain' }, 1)).toBe(false);
    expect(usesRestrictions({ community: 'jain' }, undefined)).toBe(false);
  });
});

describe('shouldOfferForm — when the "set your list" button is offered', () => {
  const base = { answered: false, offerMarker: false, isVerdict: true, isAlwaysBanned: false, askCount: 0, isFasting: false, isGreeting: false };

  it('the cap is 10 offers in a life (BAPS\'s old numbered question keeps its own cap of 3)', () => {
    expect(PREFS_OFFER_MAX).toBe(10);
  });

  it('FIRST scan: offered for any verdict, with or without the marker, even after a definite ✋', () => {
    expect(shouldOfferForm({ ...base })).toBe(true);
    expect(shouldOfferForm({ ...base, offerMarker: true })).toBe(true);
    expect(shouldOfferForm({ ...base, isAlwaysBanned: true })).toBe(true);
  });

  it('FIRST scan: not offered for something that is not a verdict', () => {
    expect(shouldOfferForm({ ...base, isVerdict: false })).toBe(false);
    expect(shouldOfferForm({ answered: false, askCount: 0 })).toBe(false); // isVerdict defaults to false
  });

  it('LATER scans: only when the marker says the answer depends on the list', () => {
    for (const askCount of [1, 2, 5, 9]) {
      expect(shouldOfferForm({ ...base, askCount }), `count ${askCount}, no marker`).toBe(false);
      expect(shouldOfferForm({ ...base, askCount, offerMarker: true }), `count ${askCount}, marker`).toBe(true);
    }
  });

  it('LATER scans: never after a definite ✋ NOT SAFE', () => {
    expect(shouldOfferForm({ ...base, askCount: 3, offerMarker: true, isAlwaysBanned: true })).toBe(false);
  });

  it('stops after the 10th offer, however the answer reads', () => {
    expect(shouldOfferForm({ ...base, askCount: PREFS_OFFER_MAX - 1, offerMarker: true })).toBe(true);
    expect(shouldOfferForm({ ...base, askCount: PREFS_OFFER_MAX, offerMarker: true })).toBe(false);
    expect(shouldOfferForm({ ...base, askCount: PREFS_OFFER_MAX + 20, offerMarker: true })).toBe(false);
  });

  it('never for a user who has a list, a fasting answer, or a bare greeting — on any scan', () => {
    for (const askCount of [0, 1, 4]) {
      expect(shouldOfferForm({ ...base, askCount, offerMarker: true, answered: true })).toBe(false);
      expect(shouldOfferForm({ ...base, askCount, offerMarker: true, isFasting: true })).toBe(false);
      expect(shouldOfferForm({ ...base, askCount, offerMarker: true, isGreeting: true })).toBe(false);
    }
  });

  it('there is no minimum gap between offers (only the count matters)', () => {
    // the rule takes no time input at all
    expect(shouldOfferForm.length).toBe(1);
    expect(Object.keys(base)).not.toContain('lastOfferAt');
  });
});

describe('eggs are a choice (since EGGS_OPTION_SINCE) and old lists keep avoiding them', () => {
  const OLD = new Date(EGGS_OPTION_SINCE_MS - 3 * 24 * 3600 * 1000).toISOString();   // saved 3 days before
  const JUST_BEFORE = new Date(EGGS_OPTION_SINCE_MS - 1).toISOString();
  const AT = EGGS_OPTION_SINCE;
  const JUST_AFTER = new Date(EGGS_OPTION_SINCE_MS + 1).toISOString();

  it('eggs are an option on the form and no longer in the always-banned list', () => {
    expect(LOCKED).not.toContain('eggs');
    expect(EDITABLE).toContain('eggs');
    expect(FOOD_KEYS).toContain('eggs');
    expect(isEditable('eggs')).toBe(true);
  });

  it('every level still avoids eggs (so existing level users see no change)', () => {
    for (const level of LEVELS) {
      expect(deriveFromLevel(level).has('eggs'), level).toBe(true);
      expect(effectiveRestrictions({ strictness: level }).foods.has('eggs'), level).toBe(true);
    }
    // ...as the ORIGINAL table says: never permitted at any level
    expect(THRESHOLD.eggs).toBe(99);
  });

  it('a list saved BEFORE the cutoff avoids eggs even though it does not contain them (no box existed)', () => {
    for (const list of [[], ['potato'], ['onion', 'garlic'], ['onion_garlic', 'other_root_veg']]) {
      const r = effectiveRestrictions({ restrictions: list, restrictions_set_at: OLD });
      expect(r.foods.has('eggs'), JSON.stringify(list)).toBe(true);
      expect(r.all.has('eggs')).toBe(true);
    }
  });

  it('the boundary: one millisecond before the cutoff is old; the cutoff itself and after is the person\'s own choice', () => {
    expect(effectiveRestrictions({ restrictions: ['potato'], restrictions_set_at: JUST_BEFORE }).foods.has('eggs')).toBe(true);
    expect(effectiveRestrictions({ restrictions: ['potato'], restrictions_set_at: AT }).foods.has('eggs')).toBe(false);
    expect(effectiveRestrictions({ restrictions: ['potato'], restrictions_set_at: JUST_AFTER }).foods.has('eggs')).toBe(false);
  });

  it('a list saved after the cutoff means exactly what it says: eggs only if listed', () => {
    expect(effectiveRestrictions({ restrictions: [], restrictions_set_at: JUST_AFTER }).foods.size).toBe(0);
    expect(effectiveRestrictions({ restrictions: ['eggs'], restrictions_set_at: JUST_AFTER }).foods.has('eggs')).toBe(true);
    expect(effectiveRestrictions({ restrictions: ['potato', 'honey'], restrictions_set_at: JUST_AFTER }).foods.has('eggs')).toBe(false);
  });

  it('a list with no save time, or an unreadable one, is treated as old (the protective direction)', () => {
    for (const restrictions_set_at of [undefined, null, '', 'not a date', 12345 - 99999999999999999999]) {
      const r = effectiveRestrictions({ restrictions: ['potato'], restrictions_set_at });
      expect(r.foods.has('eggs'), String(restrictions_set_at)).toBe(true);
    }
  });

  it('a list that names eggs avoids them whenever it was saved', () => {
    for (const at of [OLD, AT, JUST_AFTER]) {
      expect(effectiveRestrictions({ restrictions: ['eggs'], restrictions_set_at: at }).foods.has('eggs')).toBe(true);
    }
  });

  it('a user with no list yet avoids nothing by default (they get the "depends on you" line)', () => {
    const r = effectiveRestrictions({});
    expect(r.answered).toBe(false);
    expect(r.foods.size).toBe(0);
  });

  it('eggs are among the foods that make a new user\'s verdict "depends on your list"', () => {
    expect(LEVEL_DEPENDENT_FOODS).toContain('eggs');
  });

  it('rolling back never loosens: a list is covered by a level that avoids eggs anyway', () => {
    expect(fallbackLevel(['eggs'])).toBe('flex');
    expect(fallbackLevel(['eggs', 'potato'])).toBe('moderate');
    expect(fallbackLevel(['eggs', 'carrot'])).toBe('strict');
  });

  it('the cutoff is a valid time, and expressed in one place', () => {
    expect(Number.isFinite(EGGS_OPTION_SINCE_MS)).toBe(true);
    expect(new Date(EGGS_OPTION_SINCE_MS).toISOString()).toBe(EGGS_OPTION_SINCE);
  });
});
