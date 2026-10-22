// ============================================
// verdict-guards.test.js — characterization tests for the post-processing of
// Claude's food verdict (extracted from handleRebuildFood). These lock in
// CURRENT behaviour; do not "fix" expectations without a deliberate rule change.
// ============================================
import { describe, it, expect } from 'vitest';
import { applyVerdictGuards } from '../src/verdict-guards.js';

const unset = { community: 'jain', strictness: null };
const strict = { community: 'jain', strictness: 'strict' };
const moderate = { community: 'jain', strictness: 'moderate' };
const flex = { community: 'jain', strictness: 'flex' };
const bapsUnset = { community: 'baps', strictness: null };
const bapsStrict = { community: 'baps', strictness: 'strict' };

function run(text, user) {
  const logs = [];
  const out = applyVerdictGuards(text, user, { log: (l) => logs.push(l) });
  return { out, logs };
}

describe('verdict-guards — tag / marker cleanup', () => {
  it('strips HTML-ish tags, tithi markers and the MULTILEVEL line', () => {
    const raw = '<b>✅ SAFE</b>\nTODAY_IS_TITHI: false\nTODAY_TITHI_NAME: none\nMULTILEVEL: true\nPlain rice is fine.';
    const { out } = run(raw, unset);
    expect(out).not.toMatch(/TODAY_|MULTILEVEL|<b>/);
    expect(out).toMatch(/^✅ SAFE/);
    expect(out).toMatch(/Plain rice is fine\.$/);
  });

  it('works without an opts object', () => {
    expect(applyVerdictGuards('✅ SAFE\nOk', unset)).toMatch(/^✅ SAFE/);
  });

  it('handles null/empty input', () => {
    expect(applyVerdictGuards(null, unset)).toBe('');
    expect(applyVerdictGuards('', flex)).toBe('');
  });
});

describe('verdict-guards — unset user: leading false verdict + preamble', () => {
  it('drops a leading ✋ NOT SAFE and keeps the threshold line', () => {
    const raw = '✋ NOT SAFE\n✅ SAFE if you\'re Flexible — alcohol is permitted only at Flexible.';
    const { out } = run(raw, unset);
    expect(out).toBe('✅ SAFE if you\'re Flexible — alcohol is permitted only at Flexible.');
  });

  it('keeps a bare ✋ NOT SAFE when there is no threshold line', () => {
    const { out } = run('✋ NOT SAFE\nGelatin is animal-derived.', unset);
    expect(out).toBe('✋ NOT SAFE\nGelatin is animal-derived.');
  });

  it('strips the "strictness isn\'t set" preamble clause', () => {
    const raw = 'Since your strictness isn\'t set yet, here\'s where this falls: ✅ SAFE if you\'re Moderate or Flexible.';
    const { out } = run(raw, unset);
    expect(out).toBe('✅ SAFE if you\'re Moderate or Flexible.');
  });

  it('does NOT apply either strip for set users', () => {
    const raw = '✋ NOT SAFE\n✅ SAFE if you\'re Flexible — alcohol.';
    const { out } = run(raw, flex);
    expect(out).toMatch(/^✋ NOT SAFE\n/);
  });
});

describe('verdict-guards — level menu suppression', () => {
  const menu = '✅ SAFE if you\'re Flexible.\n\nWhich level fits you best?\n1 — Strict\n2 — Moderate\n3 — Flexible';

  it('strips Claude\'s own level menu for unset users', () => {
    const { out } = run(menu, unset);
    expect(out).toBe('✅ SAFE if you\'re Flexible.');
  });

  it('strips it for set users too (unconditional)', () => {
    const { out } = run(menu, moderate);
    expect(out).toBe('✅ SAFE if you\'re Flexible.');
  });

  it('strips it for BAPS users', () => {
    const { out } = run(menu, bapsUnset);
    expect(out).toBe('✅ SAFE if you\'re Flexible.');
  });
});

describe('verdict-guards — UNCERTAIN → NOT SAFE when ✗ line exists (all users)', () => {
  const raw = '⚠️ UNCERTAIN\n*Ingredients:*\n✗ gelatin — animal-derived\n⚠️ natural flavors — source unclear';

  for (const [name, user] of [['unset', unset], ['strict', strict], ['moderate', moderate], ['flex', flex], ['baps unset', bapsUnset]]) {
    it(`upgrades for ${name} user`, () => {
      const { out, logs } = run(raw, user);
      expect(out.startsWith('✋ NOT SAFE')).toBe(true);
      expect(logs).toContain('[verdict] upgraded UNCERTAIN→NOT SAFE: always-banned ✗ ingredient present');
    });
  }

  it('leaves UNCERTAIN alone when there is no ✗ line', () => {
    const { out, logs } = run('⚠️ UNCERTAIN\n*Ingredients:*\n⚠️ natural flavors', unset);
    expect(out.startsWith('⚠️ UNCERTAIN')).toBe(true);
    expect(logs).toEqual([]);
  });
});

describe('verdict-guards — unset user: SAFE upgrades', () => {
  it('SAFE + ✗ line → NOT SAFE', () => {
    const { out, logs } = run('✅ SAFE\n*Ingredients:*\n✓ sugar\n✗ gelatin', unset);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
    expect(logs).toEqual(['[verdict] upgraded SAFE→NOT SAFE (unset): ✗ ingredient present']);
  });

  it('SAFE + *Ingredients:* header + ⚠️ line → UNCERTAIN', () => {
    const { out, logs } = run('✅ SAFE\n*Ingredients:*\n✓ sugar\n⚠️ natural flavors', unset);
    expect(out.startsWith('⚠️ UNCERTAIN')).toBe(true);
    expect(logs).toEqual(['[verdict] upgraded SAFE→UNCERTAIN (unset): ⚠️ ingredient in label scan']);
  });

  it('SAFE + ⚠️ line WITHOUT the Ingredients header stays SAFE', () => {
    const { out, logs } = run('✅ SAFE\n⚠️ check the brand though', unset);
    expect(out.startsWith('✅ SAFE')).toBe(true);
    expect(logs).toEqual([]);
  });

  it('SAFE + ✗ line → NOT SAFE for BAPS unset user', () => {
    const { out } = run('✅ SAFE\n✗ gelatin', bapsUnset);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('clean SAFE label scan stays SAFE', () => {
    const { out } = run('✅ SAFE\n*Ingredients:*\n✓ sugar\n✓ salt', unset);
    expect(out.startsWith('✅ SAFE')).toBe(true);
  });
});

describe('verdict-guards — set user: Case 1 self-correction NOT SAFE → SAFE', () => {
  const raw = '✋ NOT SAFE\n*Ingredients:*\n✗ onion powder — root vegetable\n✓ salt\nOnion powder is allowed at your level, so this is safe for you overall.';

  for (const [name, user] of [['strict', strict], ['moderate', moderate], ['flex', flex], ['baps strict', bapsStrict]]) {
    it(`flips to SAFE for ${name}`, () => {
      const { out, logs } = run(raw, user);
      expect(out.startsWith('✅ SAFE')).toBe(true);
      expect(out).toContain('✓ onion powder');
      expect(out).not.toMatch(/^✗/m);
      expect(out).not.toMatch(/safe for you overall/);
      expect(out.endsWith('\nAll good 🙏🏾')).toBe(true);
      expect(logs).toEqual([`[verdict] self_correction detected, corrected not_safe→safe strictness=${user.strictness}`]);
    });
  }

  it('does not flip for an unset user', () => {
    const { out } = run(raw, unset);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('does not flip when there is no closing safe line', () => {
    const { out } = run('✋ NOT SAFE\n✗ gelatin — animal-derived', strict);
    expect(out).toBe('✋ NOT SAFE\n✗ gelatin — animal-derived');
  });
});

describe('verdict-guards — set user: contradictory ✓ line fix', () => {
  it('turns ✓ + "not permitted at" into ✗ (no SAFE header, so no header flip)', () => {
    const { out } = run('⚠️ UNCERTAIN\n✓ honey — not permitted at Strict', strict);
    expect(out).toBe('⚠️ UNCERTAIN\n✗ honey — not permitted at Strict');
  });
});

describe('verdict-guards — set user: Case 2 SAFE → NOT SAFE when flagged', () => {
  it('✗ line under ✅ SAFE (strict)', () => {
    const { out, logs } = run('✅ SAFE\n✗ gelatin', strict);
    expect(out).toBe('✋ NOT SAFE\n✗ gelatin');
    expect(logs).toEqual(['[verdict] corrected safe→not_safe strictness=strict permittedAtMoreRelaxed=false']);
  });

  it('"not permitted at <label>" (moderate), with intervening word', () => {
    const { out } = run('✅ SAFE\nWine is not permitted at your Moderate level.', moderate);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"not safe at <raw key>" matches the key as well as the label (flex)', () => {
    const { out } = run('✅ SAFE\nEggs are not safe at flex.', flex);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"not allowed at Strict"', () => {
    const { out } = run('✅ SAFE\nCurd is not allowed at Strict.', strict);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"at <level> … would not"', () => {
    const { out } = run('✅ SAFE\nAt Moderate this would not pass.', moderate);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"at <level> … not be permitted"', () => {
    const { out } = run('✅ SAFE\nAt Strict it may not be permitted.', strict);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"at <level> … not safe"', () => {
    const { out } = run('✅ SAFE\nAt Moderate that is not safe.', moderate);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('"I\'d skip this"', () => {
    const { out } = run('✅ SAFE\nI\'d skip this one.', flex);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('permittedAtMoreRelaxed: "permitted at Flexible" for a strict user', () => {
    const { out, logs } = run('✅ SAFE\nEggs are permitted at Flexible.', strict);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
    expect(logs).toEqual(['[verdict] corrected safe→not_safe strictness=strict permittedAtMoreRelaxed=true']);
  });

  it('permittedAtMoreRelaxed: "only permitted at Flexible" for a moderate user', () => {
    const { out } = run('✅ SAFE\nOnly permitted at Flexible.', moderate);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('permittedAtMoreRelaxed: "permitted only at Flexible" for a moderate user', () => {
    const { out } = run('✅ SAFE\nIt is permitted only at Flexible.', moderate);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('flex user has no more-relaxed label, so "permitted at Flexible" alone does not flag', () => {
    const { out, logs } = run('✅ SAFE\nEggs are permitted at Flexible.', flex);
    expect(out.startsWith('✅ SAFE')).toBe(true);
    expect(logs).toEqual([]);
  });

  it('clean SAFE stays SAFE for set users', () => {
    for (const u of [strict, moderate, flex, bapsStrict]) {
      const { out, logs } = run('✅ SAFE\nPlain rice is fine at every level.', u);
      expect(out).toBe('✅ SAFE\nPlain rice is fine at every level.');
      expect(logs).toEqual([]);
    }
  });

  it('flags for BAPS strict user too', () => {
    const { out } = run('✅ SAFE\n✗ onion', bapsStrict);
    expect(out.startsWith('✋ NOT SAFE')).toBe(true);
  });

  it('does not touch a non-SAFE verdict', () => {
    const { out } = run('⚠️ UNCERTAIN\nNot permitted at Moderate maybe.', moderate);
    expect(out.startsWith('⚠️ UNCERTAIN')).toBe(true);
  });
});

describe('verdict-guards — "Wait —" self-correction strip', () => {
  const raw = '✅ SAFE\nLooks fine.\nWait— I missed the gelatin.\n\n✋ NOT SAFE\n✗ gelatin — animal-derived';

  it('keeps only the corrected block (unset)', () => {
    const { out, logs } = run(raw, unset);
    expect(out).toBe('✋ NOT SAFE\n✗ gelatin — animal-derived');
    expect(logs).toContain('[response] stripped self-correction block');
  });

  it('keeps only the corrected block (strict)', () => {
    const { out } = run(raw, strict);
    expect(out).toBe('✋ NOT SAFE\n✗ gelatin — animal-derived');
  });

  it('accepts an en dash and a hyphen', () => {
    expect(run('✅ SAFE\nWait–oops\n\n⚠️ UNCERTAIN\nx', flex).out).toBe('⚠️ UNCERTAIN\nx');
    expect(run('✅ SAFE\nWait-oops\n\n✅ SAFE\ny', bapsUnset).out).toBe('✅ SAFE\ny');
  });

  it('requires the dash directly after "Wait" ("Wait — " with a space is NOT stripped)', () => {
    const t = '⚠️ UNCERTAIN\nWait — hmm\n\n✅ SAFE\ny';
    expect(run(t, unset).out).toBe(t);
  });

  it('does nothing without a verdict emoji after the Wait paragraph', () => {
    const t = '✅ SAFE\nWait — hmm\n\njust text';
    expect(run(t, unset).out).toBe(t);
  });
});
