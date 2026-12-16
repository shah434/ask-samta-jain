// ============================================
// prefs-session.js — the preferences form's one-time links
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §8).
//
// Copied from ../ask-samta-ingredients/src/select-session.js and cut down:
// nothing personal is stored (no prefill, no mode) — the page is built from a
// fresh profile when the link is opened, so a row is only a token, a phone
// number and timestamps (migrations/005_prefs_sessions.sql).
//
// LEASE THEN COMMIT, never a single up-front stamp:
//   1. leaseSession   — atomically claim the row. Fails if already leased,
//                       already completed or expired: this is what stops a
//                       double tap or a second tab applying the same save twice.
//   2. (caller does the verified profile write)
//   3. commitSession  — stamp completed_at, only now.
//   4. releaseSession on any failure — the lease clears and the same link works
//                       again, so the user just taps Save a second time.
//
// A live, unused link is REUSED for a new offer (createOrReuseSession), not
// replaced: replacing it would kill a page the user is still editing the moment
// a second offer goes out.
// ============================================

const TABLE = (env) => `${env.SUPABASE_URL}/rest/v1/prefs_sessions`;
const HEADERS = (env, extra = {}) => ({
  apikey: env.SUPABASE_KEY,
  Authorization: `Bearer ${env.SUPABASE_KEY}`,
  'Content-Type': 'application/json',
  ...extra,
});

// 12h: shorter than WhatsApp's 24h reply window on purpose, so every save lands
// inside the window we can still confirm in.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
// Rows are kept 7 days past expiry for "did my link work?" support questions;
// they hold no personal data, only a token, a phone number and timestamps.
export const PURGE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

const enc = encodeURIComponent;

// The link the user taps. null when PREFS_ORIGIN is not configured, so a caller
// never sends a half-built URL.
export function buildPrefsLink(env, token) {
  const origin = String(env?.PREFS_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!origin || !token) return null;
  return `${origin}/prefs?token=${enc(token)}`;
}

// Is this row currently openable/submittable? Expired, completed and missing
// all count as "not usable"; the page renders them identically.
export function sessionIsLive(row) {
  if (!row) return false;
  if (row.completed_at) return false;
  if (!row.expires_at || new Date(row.expires_at).getTime() <= Date.now()) return false;
  return true;
}

// Was this unused link closed before its 12 hours were up? Only expireOpenSessions
// does that, when the list was changed in chat, so the page can say why.
// (5 minutes of slack: created_at is the database's clock, expires_at is ours.)
export function sessionClosedEarly(row) {
  if (!row || row.completed_at || sessionIsLive(row)) return false;
  const created = Date.parse(row.created_at);
  const expires = Date.parse(row.expires_at);
  if (Number.isNaN(created) || Number.isNaN(expires) || expires < created) return false;
  return expires - created < SESSION_TTL_MS - 5 * 60 * 1000;
}

// The live, unused link for this phone if there is one, else a new one.
// Returns the token, or null if Supabase could not create one.
export async function createOrReuseSession(phone, env) {
  const nowIso = new Date().toISOString();
  try {
    const res = await fetch(
      `${TABLE(env)}?phone_number=eq.${enc(phone)}&completed_at=is.null&expires_at=gt.${enc(nowIso)}&order=created_at.desc&limit=1&select=token`,
      { headers: HEADERS(env) }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => null);
      if (Array.isArray(rows) && rows[0]?.token) return rows[0].token;
    } else {
      console.log(`[prefs-session] reuse_lookup_error status=${res.status}`);
    }
  } catch (err) {
    console.log(`[prefs-session] reuse_lookup_error err=${err.message}`);
  }

  const token = crypto.randomUUID();
  try {
    const res = await fetch(TABLE(env), {
      method: 'POST',
      headers: HEADERS(env, { Prefer: 'return=representation' }),
      body: JSON.stringify({
        token,
        phone_number: phone,
        expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      }),
    });
    if (!res.ok) {
      console.log(`[prefs-session] create_error status=${res.status}`);
      return null;
    }
    const rows = await res.json().catch(() => null);
    return Array.isArray(rows) && rows[0]?.token ? rows[0].token : null;
  } catch (err) {
    console.log(`[prefs-session] create_error err=${err.message}`);
    return null;
  }
}

// Look a token up. ALWAYS performs the query, whatever the token looks like, so
// a malformed token cannot answer measurably faster than a real-but-expired one.
// Returns the raw row (live or not; callers use sessionIsLive) or null.
export async function lookupSession(token, env) {
  try {
    const res = await fetch(
      `${TABLE(env)}?token=eq.${enc(String(token ?? ''))}&limit=1`,
      { headers: HEADERS(env) }
    );
    if (!res.ok) {
      console.log(`[prefs-session] lookup_error status=${res.status}`);
      return null;
    }
    const rows = await res.json().catch(() => null);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch (err) {
    console.log(`[prefs-session] lookup_error err=${err.message}`);
    return null;
  }
}

// Step 1. Atomic: the PATCH filter itself requires leased_at IS NULL,
// completed_at IS NULL and not expired, so two concurrent saves can never both
// succeed — whichever PostgREST applies second matches zero rows and gets an
// empty result, which is exactly the "already leased" answer a double tap needs.
export async function leaseSession(token, env) {
  try {
    const nowIso = new Date().toISOString();
    const res = await fetch(
      `${TABLE(env)}?token=eq.${enc(String(token ?? ''))}&leased_at=is.null&completed_at=is.null&expires_at=gt.${enc(nowIso)}`,
      {
        method: 'PATCH',
        headers: HEADERS(env, { Prefer: 'return=representation' }),
        body: JSON.stringify({ leased_at: nowIso }),
      }
    );
    if (!res.ok) {
      console.log(`[prefs-session] lease_error status=${res.status}`);
      return null;
    }
    const rows = await res.json().catch(() => null);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch (err) {
    console.log(`[prefs-session] lease_error err=${err.message}`);
    return null;
  }
}

// Step 4: on any failure after a successful lease, give it back.
export async function releaseSession(token, env) {
  try {
    const res = await fetch(`${TABLE(env)}?token=eq.${enc(String(token ?? ''))}`, {
      method: 'PATCH',
      headers: HEADERS(env),
      body: JSON.stringify({ leased_at: null }),
    });
    if (!res.ok) console.log(`[prefs-session] release_error status=${res.status}`);
    return res.ok;
  } catch (err) {
    console.log(`[prefs-session] release_error err=${err.message}`);
    return false;
  }
}

// Step 3: only after the verified profile write has landed.
export async function commitSession(token, env) {
  try {
    const res = await fetch(`${TABLE(env)}?token=eq.${enc(String(token ?? ''))}`, {
      method: 'PATCH',
      headers: HEADERS(env),
      body: JSON.stringify({ completed_at: new Date().toISOString() }),
    });
    if (!res.ok) console.log(`[prefs-session] commit_error status=${res.status}`);
    return res.ok;
  } catch (err) {
    console.log(`[prefs-session] commit_error err=${err.message}`);
    return false;
  }
}

// Cron cleanup: rows more than 7 days past expiry.
export async function purgeExpiredSessions(env) {
  const cutoff = new Date(Date.now() - PURGE_GRACE_MS).toISOString();
  try {
    const res = await fetch(`${TABLE(env)}?expires_at=lt.${enc(cutoff)}`, {
      method: 'DELETE',
      headers: HEADERS(env),
    });
    if (!res.ok) console.log(`[prefs-session] purge_error status=${res.status}`);
    return res.ok;
  } catch (err) {
    console.log(`[prefs-session] purge_error err=${err.message}`);
    return false;
  }
}

// Every link row for one phone, live or spent. Called from deleteUser: a token
// is a bearer credential, and without this an old link would still write to the
// account recreated by the user's next message (a bug the sibling app hit). The
// table holds raw phone numbers, so this must not wait for the 7-day purge.
export async function deleteSessionsForPhone(phone, env) {
  try {
    const res = await fetch(`${TABLE(env)}?phone_number=eq.${enc(phone)}`, {
      method: 'DELETE',
      headers: HEADERS(env),
    });
    if (!res.ok) console.log(`[prefs-session] delete_for_phone_error status=${res.status}`);
    return res.ok;
  } catch (err) {
    console.log(`[prefs-session] delete_for_phone_error err=${err.message}`);
    return false;
  }
}

// Close every link this phone has open. Called after the list is changed in chat: the
// form posts the WHOLE list, so a page opened before the change would undo it on Save.
export async function expireOpenSessions(phone, env) {
  const nowIso = new Date().toISOString();
  try {
    const res = await fetch(
      `${TABLE(env)}?phone_number=eq.${enc(phone)}&completed_at=is.null&expires_at=gt.${enc(nowIso)}`,
      { method: 'PATCH', headers: HEADERS(env), body: JSON.stringify({ expires_at: nowIso }) }
    );
    if (!res.ok) console.log(`[prefs-session] expire_open_error status=${res.status}`);
    return res.ok;
  } catch (err) {
    console.log(`[prefs-session] expire_open_error err=${err.message}`);
    return false;
  }
}
