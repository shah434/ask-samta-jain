// ============================================
// prefs-page.test.js — the form's HTML (pure rendering).
// ============================================
import { describe, it, expect } from 'vitest';
import { renderPrefsPage, renderDeadPage, escapeHtml, jsonForScript, waLinkFor } from '../src/prefs-page.js';
import { EDITABLE, FOOD_KEYS, WARNING_KEYS, ROOT_KEYS } from '../src/restrictions.js';
import { LANGS, STR } from '../src/prefs-strings.js';

const WA = 'https://wa.me/19387770555?text=change%20my%20preferences';
const page = (over = {}) => renderPrefsPage({
  token: 'tok-123', lang: 'en', ticked: new Set(['potato', 'unclear_source']), waLink: WA, ...over,
});
const dataOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="d">([\s\S]*?)<\/script>/)[1]);

describe('renderPrefsPage', () => {
  const html = page();

  it('has one checkbox per editable key, in catalog order', () => {
    const values = [...html.matchAll(/<input type="checkbox" name="k" value="([a-z_]+)"/g)].map((m) => m[1]);
    expect(values).toEqual(EDITABLE);
    expect(values).toHaveLength(27);
  });

  it('pre-ticks exactly the keys it is given', () => {
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['potato', 'unclear_source']);
    const none = page({ ticked: new Set() });
    expect(none).not.toMatch(/ checked>/);
  });

  it('never offers a locked food as a checkbox', () => {
    for (const locked of ['meat_fish', 'animal_derived', 'alcohol']) {
      expect(html).not.toContain(`value="${locked}"`);
    }
  });

  it('shows the always-flagged note, three groups, and the Save button', () => {
    expect(html).toContain(STR.en.locked_heading);
    expect(html).toContain(STR.en.avoid_heading);
    expect(html).toContain(STR.en.also_heading);
    expect(html).toContain(STR.en.warn_heading);
    expect(html).toContain('id="save"');
  });

  it('shows food examples as small text, and warning hints', () => {
    expect(html).toContain('carrot');
    expect(html).toContain('all forms: powder, extract, flakes');
    expect(html).toContain(STR.en.hint_unclear_source);
  });

  it('embeds a parseable data blob with the token, language and all three languages', () => {
    const d = dataOf(html);
    expect(d.token).toBe('tok-123');
    expect(d.lang).toBe('en');
    expect(Object.keys(d.i18n)).toEqual(LANGS);
    expect(d.waLink).toBe(WA);
  });

  it('renders in the user\'s language, with the English name in brackets', () => {
    const hi = page({ lang: 'hi' });
    expect(hi).toContain('<html lang="hi">');
    expect(hi).toContain('प्याज़ (onion)');
    expect(hi).toContain('लहसुन (garlic)');
    expect(hi).toContain('मूली (radish)');
    expect(hi).toContain(STR.hi.save);
    const gu = page({ lang: 'gu' });
    expect(gu).toContain('<html lang="gu">');
    expect(gu).toContain(STR.gu.page_title);
  });

  it('an unknown language renders English', () => {
    expect(page({ lang: 'fr' })).toContain('<html lang="en">');
  });

  it('offers a language toggle with all three languages', () => {
    for (const l of LANGS) expect(html).toContain(`data-lang="${l}"`);
  });

  it('makes no external request: every URL on the page is the wa.me link', () => {
    const urls = [...html.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
    for (const u of urls) expect(u.startsWith('https://wa.me/'), u).toBe(true);
    expect(html).not.toMatch(/<link\b|<img\b|<iframe\b|@import|src="http/i);
  });

  it('asks browsers not to index it or leak a referrer', () => {
    expect(html).toContain('name="robots" content="noindex,nofollow"');
    expect(html).toContain('name="referrer" content="no-referrer"');
  });

  it('has no back button when no WhatsApp number is configured', () => {
    const noWa = page({ waLink: null });
    expect(noWa).not.toContain('id="back"');
    expect(dataOf(noWa).waLink).toBeNull();
  });

  it('the Save call posts JSON to /api/prefs with the token', () => {
    expect(html).toContain("fetch('/api/prefs'");
    expect(html).toContain("'Content-Type': 'application/json'");
  });
});

describe('the split: onion, garlic and root vegetables', () => {
  const html = page({ ticked: new Set(['onion', 'carrot']) });

  it('onion and garlic are two separate checkboxes, and the old combined one is gone', () => {
    expect(html).toContain('value="onion"');
    expect(html).toContain('value="garlic"');
    expect(html).not.toContain('value="onion_garlic"');
    expect(html).not.toContain('value="other_root_veg"');
  });

  it('every root vegetable is its own checkbox, inside a Root vegetables group', () => {
    const group = html.match(/<div class="card" data-group="roots">([\s\S]*?)<\/div>/)[1];
    const inGroup = [...group.matchAll(/value="([a-z_]+)"/g)].map((m) => m[1]);
    expect(inGroup).toEqual(ROOT_KEYS);
    expect(inGroup).toHaveLength(11);
    // and none of them leaked into another group
    const outside = html.replace(group, '');
    for (const k of ROOT_KEYS) expect(outside).not.toContain(`value="${k}"`);
  });

  it('the Root vegetables group has a heading, a hint, and Tick all / Clear all', () => {
    expect(html).toContain(STR.en.roots_heading);
    expect(html).toContain(STR.en.roots_hint);
    expect(html).toContain('data-tick="roots"');
    expect(html).toContain('data-clear="roots"');
    expect(html).toContain(STR.en.tick_all);
    expect(html).toContain(STR.en.clear_all);
  });

  it('only the root vegetable group has Tick all / Clear all', () => {
    expect((html.match(/data-tick=/g) || []).length).toBe(1);
    expect((html.match(/data-clear=/g) || []).length).toBe(1);
  });

  it('pre-ticks individual root vegetables', () => {
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['carrot', 'onion']);
  });

  it('the groups come in the order: avoid, root vegetables, also avoid, warnings', () => {
    const order = [...html.matchAll(/data-group="([a-z]+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['avoid', 'roots', 'also', 'warn']);
  });

  it('hi/gu names for every root vegetable carry the English name in brackets', () => {
    const d = dataOf(html);
    for (const k of ROOT_KEYS) {
      expect(d.i18n.hi[`cat_${k}`], k).toMatch(/\(.+\)$/);
      expect(d.i18n.gu[`cat_${k}`], k).toMatch(/\(.+\)$/);
    }
  });
});

describe('what changed, on the saved screen', () => {
  const html = page();
  const d = dataOf(html);

  it('has a place for it and the strings to fill it, in every language', () => {
    expect(html).toContain('id="changes"');
    for (const l of LANGS) {
      for (const k of ['saved_added', 'saved_removed', 'saved_nochange']) {
        expect(d.i18n[l][k], `${l}.${k}`).toBeTruthy();
      }
      expect(d.i18n[l].cat_all_roots).toBeTruthy();
    }
  });

  it('the page script fills it from the server\'s answer', () => {
    expect(html).toContain('res.j.changes');
    expect(html).toContain('renderChanges');
  });

  it('every option (foods, warnings and "all root vegetables") has a name on the page, so any change can be named', () => {
    for (const l of LANGS) {
      for (const k of [...FOOD_KEYS, ...WARNING_KEYS, 'all_roots']) {
        expect(d.i18n[l][`cat_${k}`], `${l}.cat_${k}`).toBeTruthy();
      }
    }
  });
});

describe('the Eggs option', () => {
  const html = page({ ticked: new Set(['eggs']) });

  it('is a checkbox in the "tick what you avoid" group, straight after Honey, and can be pre-ticked', () => {
    const group = html.match(/<div class="card" data-group="avoid">([\s\S]*?)<\/div>/)[1];
    const keys = [...group.matchAll(/value="([a-z_]+)"/g)].map((m) => m[1]);
    expect(keys.indexOf('eggs')).toBe(keys.indexOf('honey') + 1);
    expect(html).toMatch(/value="eggs" checked/);
  });

  it('is no longer part of the always-flagged note', () => {
    expect(html).not.toMatch(/Meat &amp; fish, eggs/);
  });

  it('the page tells the server which version it is, so an old page cannot change the eggs setting', () => {
    expect(html).toContain('v: 2');
  });
});

describe('escaping', () => {
  it('escapeHtml neutralises markup and quotes', () => {
    expect(escapeHtml(`<script>"x"&'y'`)).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;');
    expect(escapeHtml(null)).toBe('');
  });

  it('jsonForScript cannot close the script tag or break a parser', () => {
    const out = jsonForScript({ a: '</script><script>alert(1)</script>', b: '<!--', c: '\u2028\u2029', d: '&' });
    expect(out).not.toContain('</script>');
    expect(out).not.toContain('<!--');
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out).a).toBe('</script><script>alert(1)</script>'); // still round-trips
  });

  it('a hostile token cannot break out of the page', () => {
    const evil = '</script><img src=x onerror=alert(1)>';
    const html = page({ token: evil });
    expect(html).not.toContain(evil);
    expect(dataOf(html).token).toBe(evil);
    // exactly the two <script> blocks we wrote
    expect((html.match(/<script/g) || []).length).toBe(2);
  });
});

describe('waLinkFor', () => {
  it('builds a wa.me link with the preferences phrase typed in', () => {
    expect(waLinkFor({ PREFS_WA_NUMBER: '+1 (938) 777-0555' })).toBe('https://wa.me/19387770555?text=change%20my%20preferences');
  });
  it('is null when no number is configured', () => {
    expect(waLinkFor({})).toBeNull();
    expect(waLinkFor({ PREFS_WA_NUMBER: 'abc' })).toBeNull();
    expect(waLinkFor(undefined)).toBeNull();
  });
});

describe('renderDeadPage', () => {
  it('shows all three languages, so it needs no language to be known', () => {
    const html = renderDeadPage({ waLink: WA });
    for (const l of LANGS) {
      expect(html).toContain(escapeHtml(STR[l].dead_heading));
      expect(html).toContain(escapeHtml(STR[l].dead_button));
    }
    expect(html).toContain(WA);
  });

  it('a link closed by a change in chat says so, in all three languages', () => {
    const html = renderDeadPage({ waLink: null, listChanged: true });
    expect(html).toContain('Your list changed in chat.');
    expect(html).toContain('चैट');
    expect(html).toContain('ચેટ');
    expect(html).not.toContain('active any more');
  });

  it('has no new-link button when no number is configured', () => {
    expect(renderDeadPage({ waLink: null })).not.toContain('class="btn"');
  });

  it('is identical every time (nothing about the link leaks into it)', () => {
    expect(renderDeadPage({ waLink: WA })).toBe(renderDeadPage({ waLink: WA }));
  });
});

describe('group coverage', () => {
  it('every food and warning key appears exactly once in the page', () => {
    const html = page();
    for (const key of [...FOOD_KEYS, ...WARNING_KEYS]) {
      expect(html.split(`value="${key}"`).length - 1, key).toBe(1);
    }
  });
});
