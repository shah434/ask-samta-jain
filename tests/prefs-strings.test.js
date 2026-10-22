// ============================================
// prefs-strings.test.js — the English / Hindi / Gujarati text and the pure
// confirmation message built from it.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  STR, LANGS, LANG_NAMES, t, label, pageLabel, formatList, normalizeLang,
  EN_NAME, EXAMPLES, buildPageI18n,
} from '../src/prefs-strings.js';
import { buildConfirmationText } from '../src/prefs-messages.js';
import { EDITABLE, FOOD_KEYS, WARNING_KEYS, effectiveRestrictions } from '../src/restrictions.js';

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('every language is complete', () => {
  const enKeys = Object.keys(STR.en);

  it('has exactly three languages', () => {
    expect(LANGS).toEqual(['en', 'hi', 'gu']);
    expect(Object.keys(LANG_NAMES)).toEqual(LANGS);
  });

  for (const lang of ['hi', 'gu']) {
    it(`${lang} has every English key and no extras`, () => {
      expect(Object.keys(STR[lang]).sort()).toEqual([...enKeys].sort());
    });

    it(`${lang} uses the same {placeholders} as English in every string`, () => {
      for (const k of enKeys) expect(placeholders(STR[lang][k]), `${lang}.${k}`).toEqual(placeholders(STR.en[k]));
    });
  }

  it('no string is empty, "undefined", or contains markup', () => {
    for (const lang of LANGS) {
      for (const [k, v] of Object.entries(STR[lang])) {
        expect(typeof v, `${lang}.${k}`).toBe('string');
        expect(v.trim().length, `${lang}.${k}`).toBeGreaterThan(0);
        expect(v, `${lang}.${k}`).not.toMatch(/undefined|[<>]/);
      }
    }
  });

  it('every editable key has a name in every language, and an English name for the brackets', () => {
    for (const key of EDITABLE) {
      expect(EN_NAME[key], key).toBeTruthy();
      for (const lang of LANGS) expect(STR[lang][`cat_${key}`], `${lang}.${key}`).toBeTruthy();
    }
  });

  it('every warning has a sentence and a hint in every language', () => {
    for (const key of WARNING_KEYS) {
      for (const lang of LANGS) {
        expect(STR[lang][`warn_${key}`], `${lang} warn_${key}`).toBeTruthy();
        expect(STR[lang][`hint_${key}`], `${lang} hint_${key}`).toBeTruthy();
      }
    }
  });

  it('Hindi names are in Devanagari and Gujarati names are in Gujarati script', () => {
    for (const key of EDITABLE) {
      expect(STR.hi[`cat_${key}`], `hi.${key}`).toMatch(/[ऀ-ॿ]/);
      expect(STR.gu[`cat_${key}`], `gu.${key}`).toMatch(/[઀-૿]/);
    }
  });

  it('WhatsApp button labels fit the 20-character limit in every language', () => {
    for (const lang of LANGS) {
      for (const k of ['offer_button', 'change_button']) {
        expect(STR[lang][k].length, `${lang}.${k} = ${STR[lang][k]}`).toBeLessThanOrEqual(20);
      }
    }
  });

  it('the confirmation footer keeps the English command the bot recognises', () => {
    for (const lang of LANGS) expect(STR[lang].conf_footer, lang).toContain('*change my preferences*');
  });

  it('English text never names the old levels', () => {
    // The only deliberate mentions are the two "I don't use levels any more"
    // replies to a typed level word. Even they never name a specific level.
    const REPLIES_TO_LEVEL_WORDS = new Set(['levels_reply', 'levels_reply_unset']);
    for (const [k, v] of Object.entries(STR.en)) {
      expect(v, k).not.toMatch(/\bstrict\b|\bmoderate\b|\bflexible\b|strictness/i);
      if (!REPLIES_TO_LEVEL_WORDS.has(k)) expect(v, k).not.toMatch(/\blevels?\b/i);
    }
  });
});

describe('t / label / pageLabel / formatList', () => {
  it('replaces every occurrence of a placeholder', () => {
    expect(t('en', 'profile_updated', { date: 'Oct 18' })).toBe('Updated Oct 18');
    expect(t('hi', 'profile_city', { city: 'Pune' })).toContain('Pune');
  });

  it('unknown language falls back to English; unknown key is empty', () => {
    expect(t('fr', 'save')).toBe('Save');
    expect(t(undefined, 'save')).toBe('Save');
    expect(t('en', 'no_such_key')).toBe('');
    expect(normalizeLang('gu')).toBe('gu');
    expect(normalizeLang('xx')).toBe('en');
  });

  it('a key missing from a language falls back to English for that key only', () => {
    const saved = STR.hi.save;
    delete STR.hi.save;
    try {
      expect(t('hi', 'save')).toBe('Save');
      expect(t('hi', 'saving')).toBe(STR.hi.saving);
    } finally {
      STR.hi.save = saved;
    }
  });

  it('page labels carry the English name in brackets for hi and gu only', () => {
    expect(pageLabel('en', 'onion_garlic')).toBe('Onion & garlic');
    expect(pageLabel('hi', 'onion_garlic')).toBe('प्याज़ और लहसुन (onion & garlic)');
    expect(pageLabel('gu', 'onion_garlic')).toBe('ડુંગળી અને લસણ (onion & garlic)');
    expect(label('hi', 'onion_garlic')).toBe('प्याज़ और लहसुन'); // messages: no brackets
  });

  it('formatList joins in the language', () => {
    expect(formatList('en', ['potato', 'honey'])).toBe('Potato, Honey');
  });

  it('examples are English and exist for the categories that have a member list', () => {
    expect(EXAMPLES.other_root_veg).toContain('carrot');
    expect(EXAMPLES.leafy_veg).toContain('spinach');
    expect(EXAMPLES.multi_seed_fruit).toContain('tomato');
  });
});

describe('buildPageI18n', () => {
  const i18n = buildPageI18n();

  it('has all three languages with a bracketed name for every food', () => {
    expect(Object.keys(i18n)).toEqual(LANGS);
    for (const key of FOOD_KEYS) {
      expect(i18n.en[`cat_${key}`]).toBe(STR.en[`cat_${key}`]);
      expect(i18n.hi[`cat_${key}`]).toContain(`(${EN_NAME[key]})`);
      expect(i18n.gu[`cat_${key}`]).toContain(`(${EN_NAME[key]})`);
    }
  });

  it('has the warning sentences and hints', () => {
    for (const key of WARNING_KEYS) {
      for (const lang of LANGS) {
        expect(i18n[lang][`warn_${key}`]).toBeTruthy();
        expect(i18n[lang][`hint_${key}`]).toBeTruthy();
      }
    }
  });

  it('is plain data (survives a JSON round trip unchanged)', () => {
    expect(JSON.parse(JSON.stringify(i18n))).toEqual(i18n);
  });
});

describe('buildConfirmationText', () => {
  const sets = (restrictions) => effectiveRestrictions({ restrictions });

  it('lists both sides, in catalog order, with the footer', () => {
    const text = buildConfirmationText({ lang: 'en', before: null, after: sets(['honey', 'onion_garlic']) });
    expect(text).toContain('Saved 🙏🏾');
    expect(text).toContain("I'll flag: Onion & garlic, Honey.");
    expect(text).toContain("I won't flag: Potato, Mushrooms,");
    expect(text).not.toContain('stopped flagging');
    expect(text.trim().endsWith('Not right? Reply *change my preferences*.')).toBe(true);
  });

  it('a user who avoids nothing gets just the "nothing beyond" line, not the same thing as a long list', () => {
    const text = buildConfirmationText({ lang: 'en', before: null, after: sets([]) });
    expect(text).toContain("I won't flag anything beyond the always-flagged foods.");
    expect(text).not.toContain("I won't flag:");
    for (const key of FOOD_KEYS) expect(text).not.toContain(STR.en[`cat_${key}`]);
  });

  it('a user who ticks every food gets a flag list and no "won\'t flag" line', () => {
    const text = buildConfirmationText({ lang: 'en', before: null, after: sets([...FOOD_KEYS]) });
    expect(text).toContain("I'll flag: ");
    expect(text).not.toContain("I won't flag");
  });

  it('says what the user stopped flagging, foods and warnings both', () => {
    const before = sets(['potato', 'honey', 'unclear_source']);
    const after = sets(['honey']);
    const text = buildConfirmationText({ lang: 'en', before, after });
    expect(text).toContain('You stopped flagging: Potato, Unclear-source ingredients.');
    expect(text).not.toContain('You stopped flagging: Honey');
  });

  it('shows ticked warnings on their own line, and never in the food lists', () => {
    const text = buildConfirmationText({ lang: 'en', before: null, after: sets(['potato', 'eating_after_sunset']) });
    expect(text).toContain('Warnings on: Eating after sunset.');
    expect(text).not.toMatch(/flag: .*Eating after sunset/);
  });

  it('is written in Hindi and in Gujarati', () => {
    const a = sets(['potato']);
    expect(buildConfirmationText({ lang: 'hi', before: null, after: a })).toContain('चिह्नित किया जाएगा: आलू।');
    expect(buildConfirmationText({ lang: 'gu', before: null, after: a })).toContain('ચિહ્નિત થશે: બટાકા.');
  });

  it('no level word in any language', () => {
    for (const lang of LANGS) {
      const text = buildConfirmationText({ lang, before: sets(['potato']), after: sets([]) });
      expect(text).not.toMatch(/strict|moderate|flexible|level/i);
    }
  });
});
