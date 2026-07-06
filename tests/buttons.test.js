// PR-3 Stage A pure-logic tests: interactive-reply normalization, the
// strictness button spec, and sendButtons payload shape + text fallback
// (fetch is stubbed — no network).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { extractInteractiveText } from '../src/utils.js';
import { getStrictnessButtons, getDietNudgeListPicker, getCapabilitiesMenu } from '../src/onboarding.js';
import { sendButtons } from '../src/whatsapp.js';
import { classify } from '../src/classify.js';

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
      expect(body).not.toMatch(/details/i);    // the "type details" hint was removed
      expect(body.length).toBeLessThanOrEqual(1024); // WhatsApp body limit
    });
  }
});

describe('getDietNudgeListPicker — ids match the typed tokens, descriptions fit the list cap', () => {
  for (const community of ['jain', 'baps']) {
    it(`${community}: 3 rows, ids 1-3, titles/descriptions fit WhatsApp limits, body fits the 1024 cap`, () => {
      const { body, buttonLabel, rows } = getDietNudgeListPicker(community);
      expect(rows).toHaveLength(3);
      expect(rows.map(r => r.id)).toEqual(['1', '2', '3']);
      for (const r of rows) {
        expect(r.title.length).toBeLessThanOrEqual(24);
        expect(r.description.length).toBeLessThanOrEqual(72);
      }
      expect(buttonLabel.length).toBeLessThanOrEqual(20);
      expect(body.length).toBeLessThanOrEqual(1024);
      expect(body).toContain('Specify your diet');
    });
  }
});

describe('getCapabilitiesMenu — shape + every row id still routes to its journey', () => {
  const { body, buttonLabel, rows } = getCapabilitiesMenu();

  it('fits WhatsApp list limits (<=10 rows, title <=24, desc <=72, button <=20)', () => {
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(buttonLabel.length).toBeLessThanOrEqual(20);
    expect(body.length).toBeLessThanOrEqual(1024);
    expect(body.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.title.length).toBeLessThanOrEqual(24);
      expect(r.description.length).toBeLessThanOrEqual(72);
      expect(r.id.length).toBeGreaterThan(0);
    }
  });

  // The whole design hinges on each row id being a phrase the typed flow
  // already routes on — a tap becomes that text upstream. If someone edits an
  // id to something that stops routing, this fails.
  // Only the deterministic, one-shot journeys are tappable rows now (the
  // free-text actions live as examples in the body). Each row id is the exact
  // clean phrase the app receives — it MUST classify to the intended journey
  // so the current routing logic handles it unchanged. Edit an id and this fails.
  const expectedJourney = {
    'is today tithi': 'tithi',
    'What time is sunrise': 'sunset',
    'What time is sunset': 'sunset',
    'Can you give me pachkhan?': 'pachkhan',
    'What veg friendly restaurants are close by?': 'restaurant',
  };

  it('every row id classifies to the intended journey', () => {
    expect(rows.map(r => r.id)).toEqual(Object.keys(expectedJourney));
    for (const r of rows) {
      expect(classify(r.id).journey).toBe(expectedJourney[r.id]);
    }
  });

  it('body teaches the label-scan magic moment and free-text entry', () => {
    expect(body.toLowerCase()).toContain('photo');
    expect(body.toLowerCase()).toContain('type what you need');
  });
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

describe('classify — level-less strictness change shows the picker', () => {
  it('"change my strictness" → profile_update with ask_level', async () => {
    const { classify } = await import('../src/classify.js');
    const intent = classify('change my strictness');
    expect(intent.journey).toBe('profile_update');
    expect(intent.params.ask_level).toBe(true);
  });

  it('"update my level" and "reset my diet level" → ask_level', async () => {
    const { classify } = await import('../src/classify.js');
    for (const msg of ['update my level', 'reset my diet level', 'edit my dietary restrictions']) {
      const intent = classify(msg);
      expect(intent.journey).toBe('profile_update');
      expect(intent.params.ask_level).toBe(true);
    }
  });

  it('"change my diet" (bare, no level/restriction suffix) → ask_level — this is the exact phrase advertised in the strictness-confirmation message', async () => {
    const { classify } = await import('../src/classify.js');
    const intent = classify('change my diet');
    expect(intent.journey).toBe('profile_update');
    expect(intent.params.ask_level).toBe(true);
  });

  it('"change my strictness to strict" still extracts the level directly (no picker)', async () => {
    const { classify } = await import('../src/classify.js');
    const intent = classify('change my strictness to strict');
    expect(intent.journey).toBe('profile_update');
    expect(intent.params.strictness_level).toBe('strict');
    expect(intent.params.ask_level).toBeUndefined();
  });

  it('"change my diet to moderate" extracts the level directly (no picker)', async () => {
    const { classify } = await import('../src/classify.js');
    const intent = classify('change my diet to moderate');
    expect(intent.journey).toBe('profile_update');
    expect(intent.params.strictness_level).toBe('moderate');
    expect(intent.params.ask_level).toBeUndefined();
  });

  it('unrelated "change" sentences do not trigger the picker', async () => {
    const { classify } = await import('../src/classify.js');
    expect(classify('can i change ghee for oil?').params.ask_level).toBeUndefined();
    expect(classify('change my city to Boston').journey).toBe('city_update');
  });
});

describe('offerButton — reminder offer as one tap', () => {
  it('strips the "Reply *yes*" tail and carries the yes token', async () => {
    const { offerButton } = await import('../src/reminders.js');
    const r = { type: 'sunset', day: 'today', fire: 'before_sunset', display: '8:31 PM', city: 'Brooklyn' };
    const ob = offerButton(r);
    expect(ob.body).toContain('remind you 1 hour before sunset');
    expect(ob.body).not.toMatch(/reply \*yes\*/i);
    expect(ob.buttons).toEqual([{ id: 'yes', title: 'Yes, remind me' }]);
  });
});

describe('sendButtons — image header (delete-confirm meme)', () => {
  it('includes the header when a URL is passed', async () => {
    const { sendButtons } = await import('../src/whatsapp.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendButtons('1', 'Sure?', [{ id: 'YES', title: 'Yes, delete me' }], 
      { PHONE_NUMBER_ID: 'p', WHATSAPP_TOKEN: 't' }, 'https://example.com/vin.png');
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.interactive.header).toEqual({ type: 'image', image: { link: 'https://example.com/vin.png' } });
    vi.unstubAllGlobals();
  });
});

describe('sendLocationRequest', () => {
  const env = { PHONE_NUMBER_ID: 'p', WHATSAPP_TOKEN: 't' };
  afterEach(() => vi.unstubAllGlobals());

  it('sends the native location_request_message payload', async () => {
    const { sendLocationRequest } = await import('../src/whatsapp.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendLocationRequest('1', 'Which city?', env);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.interactive.type).toBe('location_request_message');
    expect(payload.interactive.action).toEqual({ name: 'send_location' });
    expect(payload.interactive.body.text).toBe('Which city?');
  });

  it('falls back to text + manual share instructions on failure', async () => {
    const { sendLocationRequest } = await import('../src/whatsapp.js');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400, text: async () => 'nope' })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendLocationRequest('1', 'Which city?', env);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const fallback = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(fallback.type).toBe('text');
    expect(fallback.text.body).toContain('Which city?');
    expect(fallback.text.body).toMatch(/Share Current Location/i); // manual instructions restored
  });
});

describe('formatCandidateList — ambiguous city as a tappable list', () => {
  it('row ids are 1..N and match the typed picker tokens', async () => {
    const { formatCandidateList } = await import('../src/resolveLocation.js');
    const candidates = [
      { name: 'Columbus', admin1: 'Ohio', country: 'United States' },
      { name: 'Columbus', admin1: 'Georgia', country: 'United States' },
      { name: 'Columbus', admin1: 'Indiana', country: 'United States' },
    ];
    const { body, buttonLabel, rows, fallbackText } = formatCandidateList('columbus', candidates);
    expect(rows.map(r => r.id)).toEqual(['1', '2', '3']);
    expect(rows[0].title).toBe('Columbus');
    expect(rows[0].description).toBe('Ohio, United States');
    expect(buttonLabel.length).toBeLessThanOrEqual(20);
    expect(body).toContain('columbus');
    // fallback keeps the classic numbered picker for old clients / send failures
    expect(fallbackText).toContain('1 — Columbus, Ohio, United States');
  });

  it('row title/description respect WhatsApp length caps after send', async () => {
    const { formatCandidateList } = await import('../src/resolveLocation.js');
    const { sendList } = await import('../src/whatsapp.js');
    const { rows } = formatCandidateList('x', [{ name: 'A'.repeat(40), admin1: 'B'.repeat(90), country: 'C' }]);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendList('1', 'body', 'Choose your city', rows, { PHONE_NUMBER_ID: 'p', WHATSAPP_TOKEN: 't' });
    const row = JSON.parse(fetchMock.mock.calls[0][1].body).interactive.action.sections[0].rows[0];
    expect(row.title.length).toBeLessThanOrEqual(24);
    expect(row.description.length).toBeLessThanOrEqual(72);
    vi.unstubAllGlobals();
  });
});

describe('sendList fallback', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('uses the provided fallbackText on send failure', async () => {
    const { sendList } = await import('../src/whatsapp.js');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 400, text: async () => 'bad' })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await sendList('1', 'body', 'Pick', [{ id: '1', title: 'A' }],
      { PHONE_NUMBER_ID: 'p', WHATSAPP_TOKEN: 't' }, 'CLASSIC NUMBERED MENU');
    const fallback = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(fallback.type).toBe('text');
    expect(fallback.text.body).toBe('CLASSIC NUMBERED MENU');
  });
});

describe('fasting menus — interactive forms stay in lock-step with the typed flow', () => {
  it('FAST_MENU_LIST rows: ids 1-8 each resolve to real rules; caps respected', async () => {
    const { FAST_MENU_LIST, UPVAS_MENU_BUTTONS, rulesForNumber, FAST_MENU } = await import('../src/fasting-rules.js');
    expect(FAST_MENU_LIST.rows).toHaveLength(8);
    for (const row of FAST_MENU_LIST.rows) {
      expect(rulesForNumber(parseInt(row.id, 10))).toBeTruthy(); // tap id → real rules
      expect(row.title.length).toBeLessThanOrEqual(24);
      expect(row.description.length).toBeLessThanOrEqual(72);
      // verbatim rule: every row's wording must exist in the classic text menu
      expect(FAST_MENU).toContain(row.title);
      expect(FAST_MENU).toContain(row.description);
    }
    expect(FAST_MENU_LIST.fallbackText).toBe(FAST_MENU);
    expect(UPVAS_MENU_BUTTONS.buttons.map(b => b.id)).toEqual(['1', '2']);
    for (const b of UPVAS_MENU_BUTTONS.buttons) expect(b.title.length).toBeLessThanOrEqual(20);
  });
});
