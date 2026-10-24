// ============================================
// prefs-route.js — HTTP wiring for GET /prefs and POST /api/prefs
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §7.1, §7.4, §8).
//
// worker.js does dispatch only; this is the business logic for the first HTTP
// surface the worker has had besides the WhatsApp webhook. Shape and security
// posture are copied from ../ask-samta-ingredients/src/select-route.js:
//  - strict response headers on every response
//  - unknown / expired / used tokens all get the SAME page, and the lookup
//    always runs (no early return that answers faster for a malformed token)
//  - a GET never changes state; only a save leases and commits
//  - a payload without the expected shape is rejected BEFORE the link is
//    consumed, so a bad request can never burn a good link
//  - lease -> verified write -> commit; "Saved" is only said if it saved
//
// Both handlers answer 404 while PREFS_ENABLED is "false". Rate limiting is at
// the edge (a Cloudflare rule on the prefs hostname), not here.
// ============================================

import {
  lookupSession, sessionIsLive, leaseSession, releaseSession, commitSession,
} from './prefs-session.js';
import { getUser, fetchProfile, updateUserVerified, PROFILE_SELECT_FIELDS } from './database.js';
import { sendMessage } from './whatsapp.js';
import { logEvent } from './events.js';
import {
  effectiveRestrictions, EDITABLE, fallbackLevel, prefsRoutesEnabled, expandLegacyKeys, collapseRoots,
  EGGS_OPTION_SINCE_MS,
} from './restrictions.js';
import { renderPrefsPage, renderDeadPage, waLinkFor } from './prefs-page.js';
import { buildConfirmationText } from './prefs-messages.js';
import { LANGS, normalizeLang } from './prefs-strings.js';
import { hashPhone } from './utils.js';

// Every response from this surface carries these. The CSP is deliberately tight:
// the page is inline-everything by construction and posts with fetch, so there
// is nothing to allow except itself.
const SECURITY_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function notFound() {
  return new Response('Not found', { status: 404, headers: SECURITY_HEADERS });
}

const MAX_BODY_BYTES = 8192;

// BAPS users keep the levels. A link can outlive the moment it was sent (the
// user can switch community meanwhile), and saving would overwrite their level
// with a Jain fallback — so a BAPS account's link is simply dead.
function isBaps(user) {
  return (user?.community || 'jain') === 'baps';
}

// Profile fields fresh from Supabase, same reconciliation worker.js does on
// every message: the KV copy can be up to 60s stale and this page edits the
// profile. null when the account is gone.
async function loadFreshUser(phone, env) {
  const user = await getUser(phone, env);
  if (!user) return null;
  const fresh = await fetchProfile(phone, env);
  if (fresh && fresh.exists === false) return null;
  if (fresh && fresh.exists) {
    for (const f of PROFILE_SELECT_FIELDS) {
      if (fresh[f] !== undefined) user[f] = fresh[f];
    }
  }
  return user;
}

function sameOrigin(req) {
  const origin = req.headers.get('Origin');
  if (!origin) return false; // fail closed: a real browser POST always sends one
  try {
    return new URL(origin).origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}

const sortedKey = (arr) => JSON.stringify([...arr].sort());

// Did Supabase really store what we sent?
function writeMatches(row, fields) {
  if (!row || !Array.isArray(row.restrictions)) return false;
  if (sortedKey(row.restrictions) !== sortedKey(fields.restrictions)) return false;
  if (row.language !== fields.language) return false;
  if (row.strictness !== fields.strictness) return false;
  return true;
}

// GET /prefs?token=… — look the token up and serve the page. A GET never
// changes session state, so a link-preview bot fetching it cannot use it up.
export async function handlePrefsPage(req, env, ctx) {
  if (!prefsRoutesEnabled(env)) return notFound();

  const waLink = waLinkFor(env);
  const token = new URL(req.url).searchParams.get('token');
  const row = await lookupSession(token, env); // always runs, whatever the token looks like
  if (!sessionIsLive(row)) return htmlResponse(renderDeadPage({ waLink }));

  const user = await loadFreshUser(row.phone_number, env);
  if (!user || isBaps(user)) return htmlResponse(renderDeadPage({ waLink }));

  // WhatsApp fetches links to build a preview; that is not a person opening it.
  const ua = req.headers.get('User-Agent') || '';
  if (!/^WhatsApp/i.test(ua)) {
    logEvent(env, ctx, row.phone_number, {
      journey: 'prefs_opened', message_type: 'web', community: user.community || 'jain', is_new_user: false,
    });
  }

  const ticked = effectiveRestrictions(user).avoided;
  // The token written into the page comes from the database row, never from the
  // URL the requester typed.
  return htmlResponse(renderPrefsPage({
    token: row.token, lang: normalizeLang(user.language), ticked, waLink,
  }));
}

// POST /api/prefs — { token, checked: string[], lang }
export async function handlePrefsApi(req, env, ctx) {
  if (!prefsRoutesEnabled(env)) return notFound();

  const type = (req.headers.get('Content-Type') || '').toLowerCase();
  if (!type.startsWith('application/json') || !sameOrigin(req)) {
    return jsonResponse({ ok: false, reason: 'forbidden' }, 403);
  }

  let body;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return jsonResponse({ ok: false, reason: 'too_large' }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, reason: 'bad_payload' }, 400);
  }

  // Shape check BEFORE anything is leased or written. A payload this endpoint
  // does not understand must never consume the user's one link.
  if (!body || typeof body !== 'object' || !Array.isArray(body.checked)) {
    return jsonResponse({ ok: false, reason: 'bad_payload' }, 400);
  }
  // A page opened before the onion/garlic/root-vegetable split can still post the
  // old combined keys; translate them (never silently drop a protection).
  const wanted = new Set(expandLegacyKeys(body.checked.filter((k) => typeof k === 'string')));
  // Only keys on the form are accepted (the browser is untrusted); the
  // always-flagged foods are not editable, so they can never be written here.
  // The page that sent this: 2 = it showed the Eggs box. A page opened before eggs
  // became a choice has no such box, so it cannot say anything about eggs.
  const pageVersion = Number(body.v) >= 2 ? 2 : 1;

  const row = await lookupSession(body.token, env);
  if (!sessionIsLive(row)) return jsonResponse({ ok: false, reason: 'expired' }, 410);

  const phone = row.phone_number;
  const user = await loadFreshUser(phone, env);
  if (!user || isBaps(user)) return jsonResponse({ ok: false, reason: 'expired' }, 410);

  const lang = LANGS.includes(body.lang) ? body.lang : normalizeLang(user.language);

  // What they had before this save (their saved list, or the one derived from their
  // old level; an old list counts as avoiding eggs). Needed for the eggs rule below
  // and for the "what changed" lines.
  const before = effectiveRestrictions(user);

  // An old page cannot express an egg decision, so keep exactly what they had: a
  // user who avoided eggs still does (and a user with no list yet is treated as
  // avoiding them, the protective default). Only a page that SHOWED the Eggs box is
  // allowed to change it. Without this, a page opened before the deploy would
  // silently turn "avoids eggs" into "eats eggs" when saved.
  const eggsAvoided = pageVersion >= 2
    ? wanted.has('eggs')
    : (before.answered ? before.foods.has('eggs') : true);
  const restrictions = EDITABLE.filter((k) => (k === 'eggs' ? eggsAvoided : wanted.has(k)));

  // Lease: whichever of two concurrent saves PostgREST applies second gets nothing.
  const leased = await leaseSession(body.token, env);
  if (!leased) return jsonResponse({ ok: false, reason: 'expired' }, 410);

  const fields = {
    restrictions,
    // Never earlier than the moment eggs became a choice: a list saved in the first
    // minute after the deploy is a real decision, not an old list (restrictions.js).
    restrictions_set_at: new Date(Math.max(Date.now(), EGGS_OPTION_SINCE_MS)).toISOString(),
    // Rollback safety net only: the loosest level that is at least as strict as
    // this list. Never shown, and never read while the feature is on.
    strictness: fallbackLevel(restrictions),
    language: lang,
  };

  const result = await updateUserVerified(phone, fields, env);
  if (!result.ok || !writeMatches(result.row, fields)) {
    await releaseSession(body.token, env); // the link works again
    console.log(`[prefs-route] write_not_verified phone=${await hashPhone(phone)}`);
    return jsonResponse({ ok: false, reason: 'write_failed' }, 500);
  }
  await commitSession(body.token, env);

  // The server sends the WhatsApp receipt itself, the moment the save is
  // committed. The save stands whether or not the message goes through; the
  // result only decides which wording the saved page shows.
  const after = effectiveRestrictions({ restrictions, restrictions_set_at: fields.restrictions_set_at });
  // What changed, for the saved screen: against the list they had (their saved
  // list, or the one derived from their old level); a user with no list gets
  // everything they ticked as "added".
  const beforeSet = before.answered ? before.avoided : new Set();
  const nextSet = new Set(restrictions);
  const changes = {
    added: collapseRoots(EDITABLE.filter((k) => nextSet.has(k) && !beforeSet.has(k))),
    removed: collapseRoots(EDITABLE.filter((k) => beforeSet.has(k) && !nextSet.has(k))),
  };
  const text = buildConfirmationText({
    lang,
    before: before.answered ? before : null,
    after,
  });
  let messageSent = false;
  try {
    messageSent = (await sendMessage(phone, text, env)) === true;
  } catch (err) {
    console.log(`[prefs-route] confirmation_send_error err=${err.message}`);
  }

  logEvent(env, ctx, phone, {
    journey: 'prefs_saved', message_type: 'web', community: user.community || 'jain', is_new_user: false,
  });

  const waLink = waLinkFor(env);
  return jsonResponse({ ok: true, messageSent, changes, ...(waLink ? { waLink } : {}) });
}
