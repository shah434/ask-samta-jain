// ============================================
// strictness.test.js — pure-logic tests for the 3-level model.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  LEVELS, ORDINAL, THRESHOLD, LEVEL_BY_NUMBER,
  parseStrictnessInput, labelFor, isValidLevel, renderJainRules,
  shouldAskStrictness, STRICTNESS_ASK_MAX,
} from '../src/strictness.js';

describe('strictness — level table', () => {
  it('has exactly three nested levels in order', () => {
    expect(LEVELS).toEqual(['strict', 'moderate', 'flex']);
    expect(LEVELS.map((k) => ORDINAL[k])).toEqual([1, 2, 3]);
  });

  it('maps numbers 1–3 to the right keys', () => {
    expect(LEVEL_BY_NUMBER[1]).toBe('strict');
    expect(LEVEL_BY_NUMBER[2]).toBe('moderate');
    expect(LEVEL_BY_NUMBER[3]).toBe('flex');
  });

  it('does not map numbers 4 or 5', () => {
    expect(LEVEL_BY_NUMBER[4]).toBeUndefined();
    expect(LEVEL_BY_NUMBER[5]).toBeUndefined();
  });
});

describe('strictness — parseStrictnessInput', () => {
  it('accepts each number 1–3', () => {
    expect(parseStrictnessInput('1')).toBe('strict');
    expect(parseStrictnessInput('2')).toBe('moderate');
    expect(parseStrictnessInput('3')).toBe('flex');
  });

  it('rejects numbers 4 and 5', () => {
    expect(parseStrictnessInput('4')).toBeNull();
    expect(parseStrictnessInput('5')).toBeNull();
  });

  it('accepts canonical keys and common synonyms', () => {
    expect(parseStrictnessInput('strict')).toBe('strict');
    expect(parseStrictnessInput('Strict')).toBe('strict');
    expect(parseStrictnessInput('moderate')).toBe('moderate');
    expect(parseStrictnessInput('mod')).toBe('moderate');
    expect(parseStrictnessInput('flex')).toBe('flex');
    expect(parseStrictnessInput('flexible')).toBe('flex');
    expect(parseStrictnessInput('Flexible')).toBe('flex');
  });

  it('maps old 5-level synonyms for backward compat', () => {
    // Old "very strict" family maps to new strict (strictest level)
    expect(parseStrictnessInput('very strict')).toBe('strict');
    expect(parseStrictnessInput('very-strict')).toBe('strict');
    expect(parseStrictnessInput('monk')).toBe('strict');
    expect(parseStrictnessInput('maharaj')).toBe('strict');
    // Old "relaxed" maps to flex (most relaxed level)
    expect(parseStrictnessInput('relaxed')).toBe('flex');
    expect(parseStrictnessInput('relax')).toBe('flex');
    expect(parseStrictnessInput('Relaxed.')).toBe('flex');
  });

  it('rejects out-of-range numbers and junk', () => {
    for (const junk of ['0', '6', '12', '', '   ', 'spicy', 'strictish', null, undefined]) {
      expect(parseStrictnessInput(junk)).toBeNull();
    }
  });
});

describe('strictness — helpers', () => {
  it('labelFor returns a human label, "not set" for unknown', () => {
    expect(labelFor('flex')).toBe('Flexible');
    expect(labelFor('strict')).toBe('Strict');
    expect(labelFor('moderate')).toBe('Moderate');
    expect(labelFor(undefined)).toBe('not set');
    expect(labelFor('bogus')).toBe('not set');
  });

  it('isValidLevel guards the key space', () => {
    expect(isValidLevel('strict')).toBe(true);
    expect(isValidLevel('moderate')).toBe(true);
    expect(isValidLevel('flex')).toBe(true);
    expect(isValidLevel('flexible')).toBe(false); // synonym, not a stored key
    expect(isValidLevel('very_strict')).toBe(false); // old level, removed
    expect(isValidLevel('relaxed')).toBe(false);   // old level, removed
  });
});

describe('strictness — thresholds encode the matrix', () => {
  const allowedAt = (food, ord) => {
    const thr = THRESHOLD[food];
    if (typeof thr === 'object') return ord >= thr.fresh ? 'fresh' : ord >= thr.powder ? 'powder' : 'no';
    return ord >= thr;
  };

  it('meat, gelatin, eggs, and alcohol are never permitted', () => {
    for (let o = 1; o <= 3; o++) {
      expect(allowedAt('meat_fish', o)).toBe(false);
      expect(allowedAt('animal_derived', o)).toBe(false);
      expect(allowedAt('eggs', o)).toBe(false);
      expect(allowedAt('alcohol', o)).toBe(false);
    }
  });

  it('dairy, leafy veg, multi-seed fruit, ginger powder — permitted at all levels', () => {
    for (const food of ['dairy', 'leafy_veg', 'multi_seed_fruit']) {
      for (let o = 1; o <= 3; o++) expect(allowedAt(food, o)).toBe(true);
    }
    for (let o = 1; o <= 3; o++) {
      expect(allowedAt('ginger_turmeric', o)).not.toBe('no');
    }
  });

  it('root veg, brinjal/figs, yeast, sprouted pulses, fresh ginger — Moderate (2) and looser', () => {
    for (const f of ['other_root_veg', 'brinjal_figs', 'yeast', 'sprouted_pulses']) {
      expect(allowedAt(f, 1)).toBe(false);
      expect(allowedAt(f, 2)).toBe(true);
      expect(allowedAt(f, 3)).toBe(true);
    }
    expect(allowedAt('ginger_turmeric', 1)).toBe('powder');
    expect(allowedAt('ginger_turmeric', 2)).toBe('fresh');
    expect(allowedAt('ginger_turmeric', 3)).toBe('fresh');
  });

  it('onion/garlic, potato, mushroom, honey — Flexible (3) only', () => {
    for (const f of ['onion_garlic', 'potato', 'mushroom', 'honey']) {
      expect(allowedAt(f, 1)).toBe(false);
      expect(allowedAt(f, 2)).toBe(false);
      expect(allowedAt(f, 3)).toBe(true);
    }
  });

  it('ginger/turmeric: powder from Strict (1), fresh from Moderate (2)', () => {
    expect(allowedAt('ginger_turmeric', 1)).toBe('powder');
    expect(allowedAt('ginger_turmeric', 2)).toBe('fresh');
    expect(allowedAt('ginger_turmeric', 3)).toBe('fresh');
  });

  it('every food is monotonic across levels (nesting holds)', () => {
    for (const food of Object.keys(THRESHOLD)) {
      const rank = (o) => {
        const r = allowedAt(food, o);
        return r === true ? 1 : r === false ? 0 : r === 'no' ? 0 : r === 'powder' ? 1 : 2;
      };
      for (let o = 2; o <= 3; o++) expect(rank(o)).toBeGreaterThanOrEqual(rank(o - 1));
    }
  });
});

describe('strictness — shouldAskStrictness', () => {
  const base = {
    strictnessSet: false,
    multiLevelVerdict: true,
    askCount: 0,
    alreadyAsked: false,
    isFasting: false,
    isGreeting: false,
  };

  it('asks on a level-dependent verdict for an unset user', () => {
    expect(shouldAskStrictness(base)).toBe(true);
  });

  it('never asks once strictness is set', () => {
    expect(shouldAskStrictness({ ...base, strictnessSet: true })).toBe(false);
  });

  it('does NOT ask without the MULTILEVEL signal', () => {
    expect(shouldAskStrictness({ ...base, multiLevelVerdict: false })).toBe(false);
  });

  it('stops asking at the lifetime cap', () => {
    expect(shouldAskStrictness({ ...base, askCount: STRICTNESS_ASK_MAX - 1 })).toBe(true);
    expect(shouldAskStrictness({ ...base, askCount: STRICTNESS_ASK_MAX })).toBe(false);
    expect(shouldAskStrictness({ ...base, askCount: STRICTNESS_ASK_MAX + 5 })).toBe(false);
  });

  it('does not double-ask while a strictness question is still open', () => {
    expect(shouldAskStrictness({ ...base, alreadyAsked: true })).toBe(false);
  });

  it('does not pivot to a strictness ask during a fast', () => {
    expect(shouldAskStrictness({ ...base, isFasting: true })).toBe(false);
  });

  it('does not ask on a greeting', () => {
    expect(shouldAskStrictness({ ...base, isGreeting: true })).toBe(false);
  });

  it('the cap is 3', () => {
    expect(STRICTNESS_ASK_MAX).toBe(3);
  });
});

describe('strictness — renderJainRules', () => {
  it('mentions all three level labels and not the old five-level ones', () => {
    const txt = renderJainRules();
    for (const lbl of ['Strict', 'Moderate', 'Flexible']) {
      expect(txt).toContain(lbl);
    }
    expect(txt).not.toContain('Very Strict');
    expect(txt).not.toContain('Relaxed');
  });

  it('lists eggs and alcohol as never permitted', () => {
    const txt = renderJainRules();
    expect(txt).toMatch(/eggs/i);
    expect(txt).toMatch(/alcohol/i);
    expect(txt).toMatch(/never permitted/i);
  });

  it('lists dairy as permitted at all levels', () => {
    const txt = renderJainRules();
    expect(txt).toMatch(/dairy/i);
    expect(txt).toMatch(/all three levels/i);
  });

  it('contains the derivatives rule exception for ginger/turmeric powder', () => {
    const txt = renderJainRules();
    expect(txt).toMatch(/potato starch = potato/i);
    expect(txt).toMatch(/ginger.*turmeric powder/i);
  });
});
