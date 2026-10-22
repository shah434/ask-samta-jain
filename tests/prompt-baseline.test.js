// ============================================
// prompt-baseline.test.js — the level path must not change.
//
// tests/fixtures/prompt-baseline.json holds buildSystemPrompt's output as it was
// BEFORE the restrictions work (captured with a fixed clock). BAPS users, and
// every user while the switch is off, must keep getting exactly these bytes.
// If you change a level rule on purpose, regenerate the fixture and say why.
// ============================================
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSystemPrompt } from '../src/utils.js';

const baseline = JSON.parse(
  readFileSync(new URL('./fixtures/prompt-baseline.json', import.meta.url), 'utf8')
);

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(baseline.fixedTime));
});
afterAll(() => vi.useRealTimers());

describe('level path is byte-identical to the pre-restrictions baseline', () => {
  for (const c of baseline.cases) {
    it(c.name, () => {
      const sys = buildSystemPrompt(c.user, c.calendar, c.sun, c.search);
      expect(sys).toHaveLength(c.blocks);
      expect(sys[0].text === baseline.static[c.user.community]).toBe(true);
      expect(sys[0].cache_control).toEqual(c.cacheControl);
      expect(sys[1].text).toBe(c.dynamic);
    });
  }
});
