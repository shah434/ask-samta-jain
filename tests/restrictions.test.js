// ============================================
// restrictions.test.js — pure-logic tests for the Jain restrictions model.
// The headline promise: an existing user's level maps to a list that gives
// EXACTLY the verdicts the old nested-level rule gave.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  LOCKED, EDITABLE, FOOD_KEYS, WARNING_KEYS, isEditable, LEVEL_PRESET_THRESHOLD, deriveFromLevel,
  effectiveRestrictions, fallbackLevel, prefsEnabledFor, usesRestrictions,
} from '../src/restrictions.js';
import { THRESHOLD, LEVELS, ORDINAL } from '../src/strictness.js';

describe('catalog', () => {
  it('has 12 food keys + 3 warning keys = 15 editable, and 4 locked, no overlap, no duplicates', () => {
    expect(FOOD_KEYS).toHaveLength(12);
    expect(WARNING_KEYS).toEqual(['unclear_source', 'eating_after_sunset', 'milk_with_pulses']);
    expect(EDITABLE).toEqual([...FOOD_KEYS, ...WARNING_KEYS]);
    expect(new Set(EDITABLE).size).toBe(15);
    expect(LOCKED).toHaveLength(4);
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

  it('every food key except ginger copies THRESHOLD exactly (no retyping drift)', () => {
    for (const key of FOOD_KEYS.filter((k) => k !== 'fresh_ginger_turmeric')) {
      expect(LEVEL_PRESET_THRESHOLD[key]).toBe(THRESHOLD[key]);
    }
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
  it('Strict avoids the nine level-dependent foods and turns on all three warnings', () => {
    expect([...deriveFromLevel('strict')].sort()).toEqual([
      'brinjal_figs', 'eating_after_sunset', 'fresh_ginger_turmeric', 'honey', 'milk_with_pulses',
      'mushroom', 'onion_garlic', 'other_root_veg', 'potato', 'sprouted_pulses', 'unclear_source', 'yeast',
    ]);
  });

  it('Moderate avoids onion/garlic, potato, mushroom, honey and warns on unclear sources only', () => {
    expect([...deriveFromLevel('moderate')].sort()).toEqual(
      ['honey', 'mushroom', 'onion_garlic', 'potato', 'unclear_source']
    );
  });

  it('Flexible avoids nothing beyond the locked four', () => {
    expect([...deriveFromLevel('flex')]).toEqual([]);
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

  it('the old rule agrees with the ORIGINAL THRESHOLD table, not just the copy', () => {
    for (const level of LEVELS) {
      for (const [key, thr] of Object.entries(THRESHOLD)) {
        if (typeof thr === 'object') {
          const fresh = ORDINAL[level] >= thr.fresh;
          expect(effectiveRestrictions({ strictness: level }).avoided.has('fresh_ginger_turmeric')).toBe(!fresh);
        } else if (EDITABLE.includes(key)) {
          expect(effectiveRestrictions({ strictness: level }).avoided.has(key), `${level}/${key}`).toBe(ORDINAL[level] < thr);
        } else {
          // locked: never allowed at any level, always in `all`
          expect(effectiveRestrictions({ strictness: level }).all.has(key), `${level}/${key}`).toBe(true);
        }
      }
    }
  });
});

describe('effectiveRestrictions', () => {
  it('stored array → source form, answered', () => {
    const r = effectiveRestrictions({ restrictions: ['potato', 'honey'] });
    expect(r.source).toBe('form');
    expect(r.answered).toBe(true);
    expect([...r.avoided].sort()).toEqual(['honey', 'potato']);
  });

  it('empty array is a real answer (avoids only the locked four), not "unanswered"', () => {
    const r = effectiveRestrictions({ restrictions: [] });
    expect(r.answered).toBe(true);
    expect(r.source).toBe('form');
    expect(r.avoided.size).toBe(0);
    expect([...r.all].sort()).toEqual([...LOCKED].sort());
  });

  it('empty array beats a strictness level (restrictions take precedence)', () => {
    const r = effectiveRestrictions({ restrictions: [], strictness: 'strict' });
    expect(r.source).toBe('form');
    expect(r.avoided.size).toBe(0);
  });

  it('null / undefined / missing restrictions fall through to the level', () => {
    for (const restrictions of [null, undefined]) {
      const r = effectiveRestrictions({ restrictions, strictness: 'moderate' });
      expect(r.source).toBe('level');
      expect(r.answered).toBe(true);
      expect(r.avoided.has('onion_garlic')).toBe(true);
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
    const r = effectiveRestrictions({ restrictions: '["potato"]' });
    expect(r.source).toBe('form');
    expect([...r.avoided]).toEqual(['potato']);
    expect(effectiveRestrictions({ restrictions: '[]' }).answered).toBe(true);
  });

  it('drops unknown keys, locked keys, non-strings and duplicates', () => {
    const r = effectiveRestrictions({
      restrictions: ['potato', 'potato', 'meat_fish', 'eggs', 'made_up', 7, null, 'ginger_turmeric'],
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
    expect(effectiveRestrictions({ strictness: 'very_strict' }).avoided.has('other_root_veg')).toBe(true);
    expect(effectiveRestrictions({ strictness: 'relaxed' }).avoided.size).toBe(0);
    expect(effectiveRestrictions({ strictness: 'flexible' }).avoided.size).toBe(0);
  });

  it('returns Sets; `all` is LOCKED ∪ ticked foods, and a warning never lands in it', () => {
    const r = effectiveRestrictions({ restrictions: ['honey', 'unclear_source', 'eating_after_sunset'] });
    expect(r.avoided).toBeInstanceOf(Set);
    expect(r.all).toBeInstanceOf(Set);
    expect([...r.foods]).toEqual(['honey']);
    expect([...r.warnings].sort()).toEqual(['eating_after_sunset', 'unclear_source']);
    expect([...r.avoided].sort()).toEqual(['eating_after_sunset', 'honey', 'unclear_source']);
    expect([...r.all].sort()).toEqual([...LOCKED, 'honey'].sort());
  });
});

describe('fallbackLevel — rollback never more lenient than the list', () => {
  it('examples', () => {
    expect(fallbackLevel([])).toBe('flex');
    expect(fallbackLevel(['potato'])).toBe('moderate');
    expect(fallbackLevel(['onion_garlic', 'potato', 'mushroom', 'honey'])).toBe('moderate');
    expect(fallbackLevel(['other_root_veg'])).toBe('strict');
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

  it('for EVERY subset of the 15 editable keys: the level covers the list and no looser level does', () => {
    const n = EDITABLE.length;
    for (let mask = 0; mask < 1 << n; mask++) {
      const list = EDITABLE.filter((_, i) => mask & (1 << i));
      const level = fallbackLevel(list);
      const derived = deriveFromLevel(level);
      const covers = list.every((k) => derived.has(k));
      // 'strict' is allowed to NOT cover (when nothing does); every other level must cover
      if (level !== 'strict') expect(covers, `${level} ${list}`).toBe(true);
      // loosest: any strictly looser level must fail to cover
      const looser = LEVELS.filter((l) => ORDINAL[l] > ORDINAL[level]);
      for (const l of looser) {
        const d = deriveFromLevel(l);
        expect(list.every((k) => d.has(k)), `${l} should not cover ${list}`).toBe(false);
      }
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
