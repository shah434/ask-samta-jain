// ============================================
// prefs-page.test.js — the form's HTML (pure rendering).
// ============================================
import { describe, it, expect } from 'vitest';
import { renderPrefsPage, renderDeadPage, escapeHtml, jsonForScript, waLinkFor } from '../src/prefs-page.js';
import { EDITABLE, FOOD_KEYS, WARNING_KEYS } from '../src/restrictions.js';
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
    expect(values).toHaveLength(15);
  });

  it('pre-ticks exactly the keys it is given', () => {
    const checked = [...html.matchAll(/value="([a-z_]+)" checked/g)].map((m) => m[1]);
    expect(checked.sort()).toEqual(['potato', 'unclear_source']);
    const none = page({ ticked: new Set() });
    expect(none).not.toMatch(/ checked>/);
  });

  it('never offers a locked food as a checkbox', () => {
    for (const locked of ['meat_fish', 'animal_derived', 'eggs', 'alcohol']) {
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
    expect(hi).toContain('प्याज़ और लहसुन (onion &amp; garlic)');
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
