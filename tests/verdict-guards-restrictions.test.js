// ============================================
// verdict-guards-restrictions.test.js — applyVerdictGuards on the Jain
// restrictions path (opts.restrictions === true). The level path is pinned by
// verdict-guards.test.js; this file also proves the two paths stay separate.
// ============================================
import { describe, it, expect } from 'vitest';
import { applyVerdictGuards } from '../src/verdict-guards.js';

const R = { restrictions: true };
const run = (text, user = {}, opts = R) => applyVerdictGuards(text, user, opts);

// users: an answered form user, one derived from a level, and a new user
const formUser = { community: 'jain', restrictions: ['onion_garlic'] };
const savedFallback = { community: 'jain', restrictions: [], strictness: 'flex' }; // the form also writes a fallback level
const strictFallback = { community: 'jain', restrictions: ['potato'], strictness: 'strict' };
const levelUser = { community: 'jain', strictness: 'moderate' };
const newUser = { community: 'jain' };
const allUsers = { formUser, savedFallback, strictFallback, levelUser, newUser };

describe('restrictions path — level logic is skipped', () => {
  it('avoids nothing, onion on the label → stays ✅ SAFE (never flipped to ✋)', () => {
    const text = [
      '✅ SAFE — Brand Z Chips',
      '*Ingredients:*',
      '✓ Potatoes — potato, not on your list',
      '✓ Onion powder — onion, not on your list',
      'Enjoy! 🙏🏾',
    ].join('\n');
    for (const [name, user] of Object.entries(allUsers)) {
      expect(run(text, user), name).toBe(text);
    }
  });

  it('level phrases left over from old history never flip a SAFE verdict', () => {
    // On the level path each of these makes a strict/flex user's SAFE into NOT SAFE.
    const phrases = [
      'potato is not permitted at Strict',
      'honey is only permitted at Flexible',
      'not safe at Flex',
      "I'd skip this one",
      'this would not be fine at Strict',
    ];
    for (const phrase of phrases) {
      const text = `✅ SAFE — Dal\n${phrase}`;
      for (const user of [strictFallback, savedFallback]) {
        expect(run(text, user), phrase).toBe(text);
      }
    }
  });

  it('the level path DOES flip the same text (the two paths really differ)', () => {
    const text = '✅ SAFE — Dal\npotato is not permitted at Strict';
    expect(applyVerdictGuards(text, { strictness: 'strict' }, {})).toMatch(/^✋ NOT SAFE/);
    expect(applyVerdictGuards(text, strictFallback, { restrictions: false })).toMatch(/^✋ NOT SAFE/);
    expect(run(text, strictFallback)).toMatch(/^✅ SAFE/);
  });

  it('a lone ✓ line saying "not permitted at" is NOT rewritten to ✗', () => {
    const text = '✅ SAFE — X\n*Ingredients:*\n✓ Thing — fine, though not permitted at Strict for others';
    expect(run(text, formUser)).toBe(text);
  });

  it('unset-user rewrites are skipped (stripLeadingFalseVerdict, preamble strip)', () => {
    const lead = "✋ NOT SAFE — alcohol\n✅ SAFE if you're Flexible — ✋ not permitted at Moderate or Strict.";
    expect(run(lead, newUser)).toBe(lead);
    expect(applyVerdictGuards(lead, newUser, {})).not.toBe(lead); // level path would rewrite it
    const pre = "Since your strictness isn't set yet: ✅ SAFE — rice";
    expect(run(pre, newUser)).toBe(pre);
  });
});

describe('restrictions path — header must agree with the lines, for every user', () => {
  it('⚠️ UNCERTAIN header with a ✗ line → ✋ NOT SAFE', () => {
    const text = '⚠️ UNCERTAIN — Gummies\n*Ingredients:*\n✗ Gelatin — animal-derived, never permitted\n⚠️ Natural flavor — source unconfirmed';
    for (const [name, user] of Object.entries(allUsers)) {
      expect(run(text, user), name).toMatch(/^✋ NOT SAFE — Gummies/);
    }
  });

  it('⚠️ UNCERTAIN with no ✗ line stays UNCERTAIN', () => {
    const text = '⚠️ UNCERTAIN — Choc\n*Ingredients:*\n⚠️ Soy lecithin (E322) — source unconfirmed';
    for (const user of Object.values(allUsers)) expect(run(text, user)).toBe(text);
  });

  it('✅ SAFE header with a ✗ line → ✋ NOT SAFE, even for a user whose list is set', () => {
    const text = '✅ SAFE — Cheese Blend\n*Ingredients:*\n✓ Cheddar — dairy, safe\n✗ Potato starch — potato, you avoid this';
    for (const [name, user] of Object.entries(allUsers)) {
      expect(run(text, user), name).toMatch(/^✋ NOT SAFE — Cheese Blend/);
    }
  });

  it('✅ SAFE header + *Ingredients:* + a ⚠️ line → ⚠️ UNCERTAIN, even for a user whose list is set', () => {
    const text = '✅ SAFE — Choc\n*Ingredients:*\n✓ Sugar — safe\n⚠️ Soy lecithin (E322) — source unconfirmed';
    for (const [name, user] of Object.entries(allUsers)) {
      expect(run(text, user), name).toMatch(/^⚠️ UNCERTAIN — Choc/);
    }
  });

  it('a ⚠️ line without the *Ingredients:* header does not touch a conversational SAFE', () => {
    const text = '✅ SAFE — paneer is fine\n⚠️ check the label if it is packaged';
    expect(run(text, formUser)).toBe(text);
  });

  it('the 💡 heads-up line never changes a verdict', () => {
    const text = [
      '✅ SAFE — Brand Y Dark Chocolate',
      '*Ingredients:*',
      '✓ Cocoa mass — plant-based, safe',
      '✓ Soy lecithin (E322) — usually soy, can be egg',
      "💡 Heads-up: soy lecithin (E322) is usually from soy but can come from egg. The label doesn't say which. Ask the maker if it matters to you.",
      'Enjoy! 🙏🏾',
    ].join('\n');
    for (const [name, user] of Object.entries(allUsers)) {
      expect(run(text, user), name).toBe(text);
    }
  });

  it('a new user with a ⚠️ potato line and the marker: header UNCERTAIN is kept, marker removed', () => {
    const text = [
      '⚠️ UNCERTAIN — Brand X Cheese Blend',
      '*Ingredients:*',
      '✓ Cheddar cheese — dairy, safe',
      '⚠️ Potato starch (anti-caking) — potato: not everyone avoids this',
      'PREFS_OFFER:true',
    ].join('\n');
    const out = run(text, newUser);
    expect(out).toMatch(/^⚠️ UNCERTAIN — Brand X Cheese Blend/);
    expect(out).toContain('⚠️ Potato starch');
    expect(out).not.toMatch(/PREFS_OFFER/);
  });

  it('a stray ✗ on a new user (policy says ⚠️) still makes the header NOT SAFE: consistency only, by design', () => {
    const text = '⚠️ UNCERTAIN — X\n*Ingredients:*\n✗ Potato starch — potato';
    expect(run(text, newUser)).toMatch(/^✋ NOT SAFE/);
  });
});

describe('restrictions path — self-correction and cleanup', () => {
  it('Case 1 still flips ✋ → ✅ and ✗ → ✓ when the closing line says it is fine', () => {
    const text = '✋ NOT SAFE — Dal\n*Ingredients:*\n✗ Potato — root veg\nThis is safe for you overall since potato is not on your list.';
    const out = run(text, savedFallback);
    expect(out).toMatch(/^✅ SAFE — Dal/);
    expect(out).toContain('✓ Potato');
    expect(out).not.toContain('This is safe for you overall');
    expect(out.endsWith('\nAll good 🙏🏾')).toBe(true);
  });

  it('Case 1 behaves the same for every user type, including a brand-new user', () => {
    const text = '✋ NOT SAFE — Dal\n✗ Potato — root veg\nThis is safe for you overall.';
    for (const user of Object.values(allUsers)) {
      expect(run(text, user)).toMatch(/^✅ SAFE — Dal/);
    }
  });

  it('Case 1 does not fire without a closing safe line', () => {
    const text = '✋ NOT SAFE — Dal\n✗ Gelatin — never permitted';
    expect(run(text, formUser)).toBe(text);
  });

  it('the "Wait—" block is stripped down to the corrected reply', () => {
    const text = 'x\nWait— let me redo this\n\n✅ SAFE — Rice';
    expect(run(text, formUser)).toBe('✅ SAFE — Rice');
  });

  it('strips the hidden tags, the tithi lines, MULTILEVEL and PREFS_OFFER (any case, trailing spaces)', () => {
    const text = '✅ SAFE — Rice\nTODAY_IS_TITHI: false\nTODAY_TITHI_NAME: none\nMULTILEVEL:true\nprefs_offer: TRUE  ';
    const out = run(text, formUser);
    expect(out).toBe('✅ SAFE — Rice');
  });

  it('still strips a level menu Claude copies from old history', () => {
    const text = '✅ SAFE — Rice\nWhich level fits you best?\n1 — Strict\n2 — Moderate\n3 — Flexible';
    expect(run(text, formUser)).toBe('✅ SAFE — Rice');
  });

  it('null and empty input return an empty string', () => {
    expect(run(null, formUser)).toBe('');
    expect(run('', formUser)).toBe('');
  });

  it('logs through the callback and labels the restrictions path', () => {
    const lines = [];
    run('⚠️ UNCERTAIN — X\n✗ Gelatin', formUser, { restrictions: true, log: (l) => lines.push(l) });
    run('✅ SAFE — X\n✗ Gelatin', formUser, { restrictions: true, log: (l) => lines.push(l) });
    expect(lines).toEqual([
      '[verdict] upgraded UNCERTAIN→NOT SAFE: always-banned ✗ ingredient present',
      '[verdict] upgraded SAFE→NOT SAFE: ✗ ingredient present',
    ]);
  });
});

describe('the level path is unchanged by opts.restrictions being absent or false', () => {
  const samples = [
    ['unset', {}, "✋ NOT SAFE — alcohol\n✅ SAFE if you're Flexible — ✋ not permitted at Moderate or Strict."],
    ['strict', { strictness: 'strict' }, '✅ SAFE — Dal\nonly permitted at Flexible'],
    ['moderate', { strictness: 'moderate' }, '✅ SAFE — Dal\nnot permitted at Moderate'],
    ['unset label', {}, '✅ SAFE — X\n*Ingredients:*\n⚠️ Y — uncertain'],
  ];
  for (const [name, user, text] of samples) {
    it(`${name}: absent, false and undefined opts agree`, () => {
      const a = applyVerdictGuards(text, user);
      expect(applyVerdictGuards(text, user, {})).toBe(a);
      expect(applyVerdictGuards(text, user, { restrictions: false })).toBe(a);
      expect(applyVerdictGuards(text, user, { restrictions: 'true' })).toBe(a); // must be exactly true
    });
  }
});
