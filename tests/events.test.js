// Pure-logic tests for events.js (fetch is stubbed — no network).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { logEvent } from '../src/events.js';

const env = { SUPABASE_URL: 'https://example.test', SUPABASE_KEY: 'k' };

afterEach(() => vi.unstubAllGlobals());

describe('logEvent', () => {
  it('never throws or rejects when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await expect(
      logEvent(env, null, '15551234567', { journey: 'food', message_type: 'text' })
    ).resolves.toBeUndefined();
  });

  it('never throws when the insert returns an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    await expect(
      logEvent(env, null, '15551234567', { journey: 'food', message_type: 'text' })
    ).resolves.toBeUndefined();
  });

  it('posts a hashed phone — the raw number never appears in the request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await logEvent(env, null, '15551234567', { journey: 'sunset', message_type: 'text' });
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://example.test/rest/v1/events');
    expect(opts.body).not.toContain('15551234567');
    const body = JSON.parse(opts.body);
    expect(body.phone_hash).toMatch(/^[0-9a-f]{8}$/);
    expect(body.journey).toBe('sunset');
    expect(body.message_type).toBe('text');
  });

  it('registers the insert with ctx.waitUntil when ctx is provided', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    const ctx = { waitUntil: vi.fn() };
    const task = logEvent(env, ctx, '1', { journey: 'food', message_type: 'text' });
    expect(ctx.waitUntil).toHaveBeenCalledWith(task);
    await task;
  });
});
