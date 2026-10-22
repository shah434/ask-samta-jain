// ============================================
// utils.js — Utility and helper functions v2.3
// ============================================
// Changes in v2.3:
//   - All USE_CASE blocks always included in static (cached) layer.
//     Two cache buckets total: one for Jain, one for BAPS.
//     Cache hits shared across all users of the same community.
//   - classifyQuery removed (dead code — classify.js + prompt_blocks replaced it)
//   - queryTypes parameter removed from buildSystemPrompt
// ============================================

import {
  CORE_IDENTITY,
  RULES_JAIN,
  RULES_BAPS,
  USE_CASE_GENERAL,
  USE_CASE_LABEL_SCAN,
  USE_CASE_RESTAURANT,
  USE_CASE_SUBSTITUTION,
  USE_CASE_MEDICINE,
  USE_CASE_FASTING,
  USE_CASE_CALENDAR,
  CORE_IDENTITY_R,
  RULES_JAIN_R,
  USE_CASE_LABEL_SCAN_R,
  USE_CASE_RESTAURANT_R,
  USE_CASE_SUBSTITUTION_R,
  USE_CASE_MEDICINE_R,
  USE_CASE_FASTING_R,
} from './prompts.js';
import { labelFor } from './strictness.js';
import { renderUserLists, usesRestrictions } from './restrictions.js';

// All use cases joined once — this is the constant static block per community.
const ALL_USE_CASES =
  USE_CASE_GENERAL +
  USE_CASE_LABEL_SCAN +
  USE_CASE_RESTAURANT +
  USE_CASE_SUBSTITUTION +
  USE_CASE_MEDICINE +
  USE_CASE_FASTING +
  USE_CASE_CALENDAR;

// Same, for a Jain user on the restrictions path (personal list, no levels).
// Built from the level-free variants in prompts.js; GENERAL and CALENDAR carry
// no level text and are shared as they are.
const ALL_USE_CASES_R =
  USE_CASE_GENERAL +
  USE_CASE_LABEL_SCAN_R +
  USE_CASE_RESTAURANT_R +
  USE_CASE_SUBSTITUTION_R +
  USE_CASE_MEDICINE_R +
  USE_CASE_FASTING_R +
  USE_CASE_CALENDAR;

// Which Indian script a message is written in: 'gu' (Gujarati), 'hi'
// (Devanagari: Hindi, Marathi, Sanskrit all read as Hindi here) or null.
// At least 3 letters of the script are needed, so a stray symbol or emoji never
// counts. Latin text always gives null: romanized Hindi/Gujarati ("kya yeh safe
// hai") looks like English, and an English "ok" must never switch a stored
// language back (the page's language buttons cover that case).
export function detectIndicScript(text) {
  const s = String(text ?? '');
  const gu = (s.match(/[\u0A85-\u0AB9\u0ABE-\u0ACC]/g) || []).length;
  const hi = (s.match(/[\u0905-\u0939\u093E-\u094C]/g) || []).length;
  if (gu < 3 && hi < 3) return null;
  return gu >= hi ? 'gu' : 'hi';
}

// Returns history as real conversation turns (oldest first) for the messages
// array. The caller appends the current user message at the end.
// Using real turns gives Claude proper multi-turn context vs flat text in the
// system prompt.
export function buildHistoryMessages(user) {
  const messages = [];
  const pairs = [
    [user.history_3_q, user.history_3_a],
    [user.history_2_q, user.history_2_a],
    [user.history_1_q, user.history_1_a],
  ];
  for (const [q, a] of pairs) {
    if (q && a) {
      messages.push({ role: 'user', content: q });
      messages.push({ role: 'assistant', content: a });
    }
  }
  return messages;
}

// Builds the fields object to pass to updateUser for history rotation.
// Call after every Claude response so all journeys save history.
export function buildHistoryUpdate(user, question, answer) {
  const q = (question || '').slice(0, 500);
  const a = (answer || '').slice(0, 500);
  return {
    history_1_q: q,
    history_1_a: a,
    history_2_q: user.history_1_q || '',
    history_2_a: user.history_1_a || '',
    history_3_q: user.history_2_q || '',
    history_3_a: user.history_2_a || '',
    message_count: (user.message_count || 0) + 1,
  };
}

export function stripTags(text) {
  return (text || '').replace(/<[^>]*>/g, '').trim();
}

// Short stable hash for phone numbers — the ONLY identifier that may appear in
// logs and the events table. Never log a raw phone number. Memoized because the
// same phone is hashed many times per request across modules.
const phoneHashCache = new Map();
export async function hashPhone(phone) {
  const p = phone || '';
  const cached = phoneHashCache.get(p);
  if (cached) return cached;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p));
  const h = Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 8);
  if (phoneHashCache.size < 1000) phoneHashCache.set(p, h);
  return h;
}

// For unset users: Claude sometimes opens with ✋ NOT SAFE (a Step 1 verdict)
// for a level-dependent food like alcohol, then self-corrects to the proper
// threshold line ("✅ SAFE if you're Flexible..."). The opening NOT SAFE
// paragraph is wrong — strip it and keep only the threshold line.
export function stripLeadingFalseVerdict(text) {
  if (!/^✋\s*NOT SAFE/i.test((text || '').trimStart())) return text || '';
  const thresholdMatch = text.match(/((?:✅|✋)[^\n]*if you'?re\b[\s\S]+)/i);
  if (!thresholdMatch) return text;
  return thresholdMatch[1].trim();
}

// Remove any strictness/level menu Claude generated on its own. The prompt tells
// it the system appends that question automatically, but it sometimes tacks on
// "Which level fits you best?\n1 — Very Strict … 5 — Relaxed". We own the ask
// (capped per-user), so this strips Claude's version unconditionally — leaving
// the verdict intact. Our own question, when appended, comes AFTER this runs.
export function stripLevelMenu(text) {
  return (text || '')
    // A "pick your level" question line.
    .replace(/^[^\n]*\b(?:which|what'?s|pick your|choose your)\b[^\n]*\b(?:level|strict\w*)\b[^\n]*\?\s*$/gim, '')
    .replace(/^[^\n]*\blevel fits you\b[^\n]*$/gim, '')
    // Bare numbered level-menu lines: "1 — Very Strict", "5 — Relaxed", etc.
    .replace(/^\s*[1-5]\s*[—–-]\s*(?:very strict|strict|moderate|flex(?:ible)?|relaxed)\b.*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Attribution footer for label-scan verdicts only. A forwarded verdict loses
// all context — this line survives the forward and carries the way back to the
// bot. Appended at SEND time only, never stored in history, so Claude never
// sees it and can't start mimicking it.
export function verdictFooter(isLabelScan, botLink) {
  if (!isLabelScan) return '';
  return `\n\n— Forward this to friends & family 🙏🏾 Samta${botLink ? ` · ${botLink}` : ''}`;
}

// Wraps fetch with an AbortController timeout. Throws AbortError if exceeded.
export function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

// opts.prefsOn   — true when the restrictions path is on for this user (the
//                  PREFS_ENABLED switch, computed once per message in worker.js).
//                  Anything else keeps today's level path, byte for byte
//                  (tests/prompt-baseline.test.js).
// opts.noList    — restrictions path only: leave the user's list out of the
//                  dynamic block (sunset, tithi: it would only cost tokens).
//                  The static block is the same either way, so the cache is shared.
export function buildSystemPrompt(user, calendarData, sunData, searchSnippets = null, opts = {}) {
  const restrictionsOn = usesRestrictions(user, opts.prefsOn === true);
  const rules = user.community === 'baps' ? RULES_BAPS : (restrictionsOn ? RULES_JAIN_R : RULES_JAIN);

  // STATIC content — cached by Anthropic.
  // Always identical for the same community → reliable cache hits.
  const staticContent = restrictionsOn
    ? CORE_IDENTITY_R + rules + ALL_USE_CASES_R
    : CORE_IDENTITY + rules + ALL_USE_CASES;

  // DYNAMIC content — changes per message, never cached.
  const userTz = user.timezone || 'America/New_York';
  const today = new Date().toLocaleDateString('en-US', {
    timeZone: userTz,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });

  const strictnessBlock = restrictionsOn
    ? (opts.noList ? '' : `${renderUserLists(user)}\n`)
    : `Strictness: ${labelFor(user.strictness)}\n`;

  const profile = `
CURRENT USER PROFILE:
Community: ${user.community || 'jain'}
${strictnessBlock}Language: ${user.language || 'en'}
Observance: ${user.observance || 'none'}
City: ${user.city || 'not set'}
Today's date: ${today}`;

  const calendar = calendarData
    ? `\nJAIN CALENDAR — NEXT 30 DAYS:\n${calendarData}
TITHI RULE: Never state the tithi name or that today is/isn't a tithi — that line is added separately. If today is a tithi, give ONLY a 2-line explanation of its dietary practice. Do not name it. Do NOT open with any greeting (no "Jai Jinendra", "🙏🏾", etc.) — a greeting is already added separately.
HISTORY WARNING: Conversation history may reference tithis from previous days. TODAY_IS_TITHI above is the only authoritative source for today's fasting status — do NOT infer it from anything mentioned in history.`
    : '';

  const sun    = sunData        ? `\n${sunData}`        : '';
  const search = searchSnippets ? `\n${searchSnippets}` : '';

  const strictnessReminder = !restrictionsOn && !user.strictness
    ? `\nSTRICTNESS OVERRIDE: This user has NO strictness set. Do NOT assume a level. For any strictness-sensitive verdict (food or label scan), give the single threshold answer ("safe at <Level> and more relaxed; not permitted at stricter levels") instead of one flat verdict, and end the message with the hidden marker MULTILEVEL:true on its own line. If every ingredient is safe at all five levels, or something is never permitted at any level, give one clean verdict and do NOT emit the marker.
CRITICAL: Do NOT write any numbered level menu, "Which level fits you best?", or list of strictness options. The system appends that automatically after your response. Any such list you write will be deleted before sending and wastes tokens.`
    : '';

  const dynamicContent = profile + calendar + sun + search + strictnessReminder;

  return [
    {
      type: 'text',
      text: staticContent,
      // 5-min TTL (the default — no ttl key). Write premium is 1.25x vs 2x for
      // '1h'. Traffic is bursty (a few messages, then quiet for hours), so the
      // 1h window rarely amortised its higher write cost. If you ever raise this
      // back to '1h', also bump the cache_creation multiplier in claude.js to 2.
      cache_control: { type: 'ephemeral' },
    },
    {
      type: 'text',
      text: dynamicContent,
    },
  ];
}
