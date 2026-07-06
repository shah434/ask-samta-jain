// ============================================
// claude.js — Anthropic Claude API function
// Uses prompt caching for cost reduction
// ============================================

import { stripLoneSurrogates } from './utils.js';

// Single source of truth for the model and its pricing. If MODEL_ID changes,
// update PRICES to match the new model's rates.
export const MODEL_ID = 'claude-haiku-4-5-20251001';

// $ per million tokens. cacheWrite assumes the default 5-min cache TTL set in
// utils.js buildSystemPrompt (1.25x write premium). If that TTL is ever raised
// to '1h', the real write cost is 2x — set cacheWrite to 2 to match.
export const PRICES = {
  input: 1,
  cacheWrite: 1.25,
  cacheRead: 0.10,
  output: 5,
};

// The apology callers send when callClaude returns null. Kept here so every
// journey uses identical wording and it can never be mistaken for a verdict.
export const CLAUDE_UNAVAILABLE =
  'Sorry — I could not process that right now. Please try again in a moment 🙏🏾';

// maxTokens defaults to 250 (tight, for 3-line verdicts). Journeys that
// genuinely need a longer answer — e.g. restaurant lists — pass a higher
// value explicitly. This keeps brevity the default everywhere else.
//
// Returns the model's text, or NULL on any failure (HTTP error, empty
// content, network error). Callers MUST handle null: send CLAUDE_UNAVAILABLE
// themselves and skip history/pending writes — an apology string must never
// flow through verdict correction or be saved as if Claude said it.
export async function callClaude(messages, system, env, maxTokens = 250, ctx = null) {
  try {
    // Defensive: strip lone UTF-16 surrogates from every string we send. A
    // truncated emoji anywhere (history, search snippets, a caption) leaves a
    // lone surrogate that the API rejects with 400 "no low surrogate in string".
    const safeMessages = messages.map(m => {
      if (typeof m.content === 'string') return { ...m, content: stripLoneSurrogates(m.content) };
      if (Array.isArray(m.content)) return {
        ...m,
        content: m.content.map(b =>
          (b && b.type === 'text' && typeof b.text === 'string') ? { ...b, text: stripLoneSurrogates(b.text) } : b),
      };
      return m;
    });
    const safeSystem = Array.isArray(system)
      ? system.map(b => (b && typeof b.text === 'string') ? { ...b, text: stripLoneSurrogates(b.text) } : b)
      : (typeof system === 'string' ? stripLoneSurrogates(system) : system);

    const res = await fetch(
      'https://api.anthropic.com/v1/messages',
      {
        method: 'POST',
        headers: {
          'x-api-key': env.ANTHROPIC_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: MODEL_ID,
          max_tokens: maxTokens,
          system: safeSystem,
          messages: safeMessages
        })
      }
    );

    const data = await res.json();

    if (res.status !== 200) {
      console.log('Claude API error:', res.status, JSON.stringify(data.error));
      return null;
    }

    if (!data.content || !data.content[0]) {
      console.log('Claude returned no content');
      return null;
    }

    // Accumulate approx daily cost off the critical path — deferred via ctx.waitUntil
    // when available, otherwise fire-and-forget (Worker stays alive for the main response).
    const spendUpdate = (async () => {
      try {
        const u = data.usage;
        if (u && env.KV) {
          const cost = (u.input_tokens || 0) / 1e6 * PRICES.input
                     + (u.cache_creation_input_tokens || 0) / 1e6 * PRICES.cacheWrite
                     + (u.cache_read_input_tokens || 0) / 1e6 * PRICES.cacheRead
                     + (u.output_tokens || 0) / 1e6 * PRICES.output;
          console.log(`[cost] in=${u.input_tokens} cache_w=${u.cache_creation_input_tokens||0} cache_r=${u.cache_read_input_tokens||0} out=${u.output_tokens}`);
          const key = `spend:${new Date().toISOString().slice(0, 10)}`;
          const cur = parseFloat(await env.KV.get(key) || '0');
          await env.KV.put(key, String(cur + cost), { expirationTtl: 172800 });
        }
      } catch {}
    })();
    if (ctx) ctx.waitUntil(spendUpdate);

    return data.content[0].text;

  } catch (err) {
    console.log('callClaude error:', err.message);
    return null;
  }
}
