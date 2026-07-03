// PR-4 pure-logic tests: welcome message CTA + verdict footer rules.
import { describe, it, expect } from 'vitest';
import { getWelcomeMessage } from '../src/onboarding.js';
import { verdictFooter } from '../src/utils.js';

describe('getWelcomeMessage — single magic-moment CTA', () => {
  const msg = getWelcomeMessage();

  it('leads with the label-photo call to action', () => {
    expect(msg).toMatch(/photo of any packaged food label/i);
    // CTA must appear before the "you can also" list
    expect(msg.indexOf('photo')).toBeLessThan(msg.indexOf('You can also'));
  });

  it('keeps the also-list short (3 examples max)', () => {
    const bullets = msg.split('\n').filter(l => l.trim().startsWith('•'));
    expect(bullets.length).toBeLessThanOrEqual(3);
  });

  it('still covers sunset / tithi / restaurants as examples', () => {
    expect(msg).toMatch(/sunset/i);
    expect(msg).toMatch(/tithi/i);
    expect(msg).toMatch(/restaurants/i);
  });
});

describe('verdictFooter', () => {
  it('label scan + link → forward CTA with link, no emoji/attribution', () => {
    const f = verdictFooter(true, 'wa.me/19387770555');
    expect(f).toContain('Forward this to friends & family');
    expect(f).not.toContain('Samta');
    expect(f).not.toMatch(/🙏/);
    expect(f).toContain('wa.me/19387770555');
    expect(f.startsWith('\n\n')).toBe(true); // visually separate from verdict
  });

  it('label scan, no link configured → CTA only, no dangling separator', () => {
    const f = verdictFooter(true, undefined);
    expect(f).toContain('Forward this to friends & family');
    expect(f).not.toContain('wa.me');
    expect(f.trimEnd()).toBe(f); // no trailing whitespace
  });

  it('NOT a label scan → empty string (text verdicts stay 3-line clean)', () => {
    expect(verdictFooter(false, 'wa.me/19387770555')).toBe('');
  });

  it('never looks like a question — must not trip the followup-pending check', () => {
    expect(verdictFooter(true, 'wa.me/19387770555').trimEnd().endsWith('?')).toBe(false);
  });
});
