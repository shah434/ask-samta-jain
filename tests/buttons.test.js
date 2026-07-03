// PR-3 Stage A pure-logic tests: interactive-reply normalization, the
// strictness button spec, and sendButtons payload shape + text fallback
// (fetch is stubbed — no network).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractInteractiveText } from '../src/utils.js';
import { getStrictnessButtons } from '../src/onboarding.js';
import { sendButtons } from '../src/whatsapp.js';

describe('extractInteractiveText — taps become typed tokens', () => {
  it('button tap → its payload id', () => {
    expect(extractInteractiveText({
      type: 'interactive',
      interactive: { type: 'button_reply', button_reply: { id: '2', title: 'Moderate' } },
    })).toBe('2');
  });

  it('list pick → its row id', () => {
    expect(extractInteractiveText({
      type: 'interactive',
      interactive: { type: 'list_reply', list_reply: { id: '4', title: 'Ayambil' } },
    })).toBe('4');
  });

  it('legacy template quick-reply (type button) → payload', () => {
    expect(extractInteractiveText({
      type: 'button',
      button: { payload: 'yes', text: 'Yes, remind me' },
    })).toBe('yes');
  });

  it('plain text message → null (not interactive)', () => {
    expect(extractInteractiveText({ type: 'text', text: { body: 'hi' } })).toBe(null);
  });

  it('interactive with empty/missing payload → null', () => {
    expect(extractInteractiveText({ type: 'interactive', interactive: {} })).toBe(null);
    expect(extractInteractiveText(null)).toBe(null);
  });
});

describe('getStrictnessButtons — ids match the typed tokens', () => {
  for (const community of ['jain', 'baps']) {
    it(`${community}: 3 buttons, ids 1-3, titles fit the 20-char limit`, () => {
      const { body, buttons } = getStrictnessButtons(community);
      expect(buttons).toHaveLength(3);
      expect(buttons.map(b => b.id)).toEqual(['1', '2', '3']);
      for (const b of buttons) expect(b.title.length).toBeLessThanOrEqual(20);
      expect(body).toMatch(/details/i);        // typed escape hatch still advertised
      expect(body.length).toBeLessThanOrEqual(1024); // WhatsApp body limit
    });
  }
});

describe('sendButtons', () => {
  const env = { PHONE_NUMBER_ID: 'pnid', WHATSAPP_TOKEN: 'tok' };

  afterEach(() => vi.unstubAllGlobals());

  it('sends a well-formed interactive payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendButtons('15551234567', 'Pick one', [
      { id: '1', title: 'Strict' }, { id: '2', title: 'Moderate' }, { id: '3', title: 'Flexible' },
    ], env);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.type).toBe('interactive');
    expect(payload.interactive.type).toBe('button');
    expect(payload.interactive.action.buttons).toHaveLength(3);
    expect(payload.interactive.action.buttons[0].reply).toEqual({ id: '1', title: 'Strict' });
  });

  it('caps at 3 buttons and truncates titles to 20 chars', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendButtons('1', 'Pick', [
      { id: '1', title: 'A'.repeat(30) }, { id: '2', title: 'B' },
      { id: '3', title: 'C' }, { id: '4', title: 'D' },
    ], env);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.interactive.action.buttons).toHaveLength(3);
    expect(payload.interactive.action.buttons[0].reply.title).toHaveLength(20);
  });

  it('falls back to a numbered text message when the interactive send fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400, text: async () => 'bad request' })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendButtons('1', 'Pick one', [{ id: '1', title: 'Strict' }, { id: '2', title: 'Moderate' }], env);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const fallback = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(fallback.type).toBe('text');
    expect(fallback.text.body).toContain('Pick one');
    expect(fallback.text.body).toContain('1 — Strict');
    expect(fallback.text.body).toContain('2 — Moderate');
  });
});
