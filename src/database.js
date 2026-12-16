// ============================================
// database.js — Supabase + KV write-through cache
// ============================================
// KV is a speed layer only — Supabase is always the source of truth.
// Write order: Supabase first, KV second. KV failures are logged
// but non-fatal; the next getUser falls back to Supabase automatically.
// ============================================

import { hashPhone } from './utils.js';
import { prefsRoutesEnabled } from './restrictions.js';
import { deleteSessionsForPhone } from './prefs-session.js';

const KV_USER_PREFIX = 'user:';
const KV_USER_TTL = 86400; // 24h safety net — not the freshness mechanism

// Profile fields that are always read fresh from Supabase (KV can be up to 60s
// stale across edge locations) and that invalidate the KV copy when written.
// ONE list: fetchProfile, updateUser and worker.js all use it.
export const PROFILE_BASE_FIELDS = ['strictness', 'community', 'city', 'language'];
// Added by migration 004. Only SELECTED when the preferences switch is not
// "false" — a column the table lacks makes PostgREST reject the whole request,
// and with the switch off nothing needs them, so code can ship before the
// migration is run. (Writing them only ever happens from the form.)
export const PROFILE_RESTRICTION_FIELDS = ['restrictions', 'restrictions_set_at'];
export const PROFILE_SELECT_FIELDS = [...PROFILE_BASE_FIELDS, ...PROFILE_RESTRICTION_FIELDS];
export function profileSelectFields(env) {
  return prefsRoutesEnabled(env) ? PROFILE_SELECT_FIELDS : PROFILE_BASE_FIELDS;
}

// ── Private KV helpers ──────────────────────────────────────────────────────

async function getUserFromKV(phone, env) {
  try {
    const cached = await env.KV.get(`${KV_USER_PREFIX}${phone}`);
    if (cached) return JSON.parse(cached);
  } catch (err) {
    console.log(`[cache] kv_read_error phone=${await hashPhone(phone)} err=${err.message}`);
  }
  return null;
}

async function writeUserToKV(phone, user, env) {
  try {
    await env.KV.put(
      `${KV_USER_PREFIX}${phone}`,
      JSON.stringify(user),
      { expirationTtl: KV_USER_TTL }
    );
  } catch (err) {
    console.log(`[cache] kv_write_error phone=${await hashPhone(phone)} err=${err.message}`);
    // Non-fatal — next getUser will fall back to Supabase
  }
}

// Merge fields into KV only — no Supabase write.
// Use for temporary flags (e.g. pending_strictness_ask) where speed matters
// and the Supabase write can be deferred to ctx.waitUntil.
async function mergeUserKVOnly(phone, fields, env) {
  try {
    const cached = await env.KV.get(`${KV_USER_PREFIX}${phone}`);
    if (cached) {
      const user = JSON.parse(cached);
      await env.KV.put(
        `${KV_USER_PREFIX}${phone}`,
        JSON.stringify({ ...user, ...fields }),
        { expirationTtl: KV_USER_TTL }
      );
    }
  } catch (err) {
    console.log(`[cache] kv_merge_error phone=${await hashPhone(phone)} err=${err.message}`);
  }
}

// ── Public functions ────────────────────────────────────────────────────────

// Fetch pending_action directly from Supabase — always fresh, never stale.
// Run this in parallel with getUser so it adds no wall-clock latency.
// Always reads profile fields fresh from Supabase — KV is unreliable for these
// because KV eventual consistency means a write at one edge PoP may not be
// visible at another PoP for up to 60s.
// Returns:
//   { exists: true, strictness, community, city, language, (+ restrictions,
//     restrictions_set_at when the preferences switch is on) } — user found
//   { exists: false }                                        — no row (KV ghost)
//   undefined                                                — fetch error
export async function fetchProfile(phone, env) {
  try {
    const fields = profileSelectFields(env);
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}&select=${fields.join(',')}&limit=1`,
      { headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}` } }
    );
    const data = await res.json();
    if (!res.ok || !Array.isArray(data)) {
      console.log(`[db] fetchProfile http_error status=${res.status}`);
      return undefined;
    }
    if (data.length === 0) return { exists: false };
    const row = data[0];
    const profile = { exists: true };
    for (const f of fields) profile[f] = row[f];
    return profile;
  } catch (err) {
    console.log(`[db] fetchProfile_error phone=${await hashPhone(phone)} err=${err.message}`);
    return undefined;
  }
}

// Run this in parallel with getUser so it adds no wall-clock latency.
// The result overwrites user.pending_action from the KV cache.
// Returns:
//   { exists: true,  pending_action: string|null } — user found in Supabase
//   { exists: false }                               — no Supabase row (KV ghost)
//   undefined                                       — fetch error; caller falls back to KV
// The pending record can name an ingredient from the user's list. That is religious
// data, and a phone hash beside it in the logs is nearly a name: log only the need.
export function pendingNeedForLog(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  return s.match(/"need"\s*:\s*"([a-z_]+)"/)?.[1] ?? 'none';
}

export async function fetchPendingAction(phone, env) {
  try {
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}&select=pending_action&limit=1`,
      {
        headers: {
          apikey: env.SUPABASE_KEY,
          Authorization: `Bearer ${env.SUPABASE_KEY}`
        }
      }
    );
    const data = await res.json();
    if (!res.ok || !Array.isArray(data)) {
      // HTTP error or unexpected shape — treat as fetch error, not as missing row
      console.log(`[db] fetchPendingAction http_error status=${res.status}`);
      return undefined;
    }
    if (data.length === 0) {
      return { exists: false };
    }
    const pending_action = data[0]?.pending_action ?? null;
    console.log(`[db] fetchPendingAction status=${res.status} rows=1 need=${pendingNeedForLog(pending_action)}`);
    return { exists: true, pending_action };
  } catch (err) {
    console.log(`[cache] fetchPendingAction_error phone=${await hashPhone(phone)} err=${err.message}`);
    return undefined; // undefined = caller should fall back to KV value
  }
}

export async function getUser(phone, env) {
  // KV first (~5ms on hit)
  const cached = await getUserFromKV(phone, env);
  if (cached) {
    console.log(`[cache] hit phone=${await hashPhone(phone)}`);
    return cached;
  }

  // Cache miss — fetch from Supabase, then cache the result
  console.log(`[cache] miss phone=${await hashPhone(phone)}`);
  const t = Date.now();
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}&limit=1`,
    {
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: `Bearer ${env.SUPABASE_KEY}`
      }
    }
  );
  const data = await res.json();
  console.log(`[cache] supabase_getUser=${Date.now() - t}ms status=${res.status}`);

  if (!res.ok || !Array.isArray(data)) {
    console.log(`[cache] supabase_getUser_error status=${res.status} body=${JSON.stringify(data)}`);
    return undefined; // undefined = fetch error (caller must not treat as new user)
  }

  const user = data[0] || null; // null = genuinely new user
  if (user) await writeUserToKV(phone, user, env);
  return user;
}

export async function createUser(phone, fields, env) {
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/users`,  // POST — no phone in URL
    {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: `Bearer ${env.SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({ phone_number: phone, ...fields })
    }
  );
  const data = await res.json();
  console.log(`[db] createUser status=${res.status}`);
  if (!Array.isArray(data) || !data[0]) {
    console.log(`[db] createUser_error status=${res.status} body=${JSON.stringify(data)}`);
  }
  const user = data[0];
  // Cache the new user immediately so their second message is a KV hit
  if (user) await writeUserToKV(phone, user, env);
  return user;
}

// Users with a non-empty reminder queue. Filtering the actual due/unsent items
// happens in JS (PostgREST can't index into the JSONB array cheaply). At small
// scale a select over the few rows with reminders is fine; add the gin index in
// migration 001 once the row count grows.
export async function fetchUsersWithDueReminders(env) {
  try {
    const url = `${env.SUPABASE_URL}/rest/v1/users?scheduled_reminders=neq.${encodeURIComponent('[]')}&select=phone_number,scheduled_reminders,last_message_at`;
    const res = await fetch(url, {
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: `Bearer ${env.SUPABASE_KEY}`,
      },
    });
    if (!res.ok) {
      console.log(`[db] fetchUsersWithDueReminders http_error status=${res.status}`);
      return [];
    }
    return await res.json();
  } catch (err) {
    console.log(`[db] fetchUsersWithDueReminders error=${err.message}`);
    return [];
  }
}

// Read a user's reminder queue FRESH from Supabase (source of truth), bypassing
// KV. Used by cancel + commit so a stale cross-PoP KV copy can't make us miss
// or clobber a just-set reminder. Returns [] on any miss/error.
export async function fetchScheduledReminders(phone, env) {
  try {
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}&select=scheduled_reminders&limit=1`,
      { headers: { apikey: env.SUPABASE_KEY, Authorization: `Bearer ${env.SUPABASE_KEY}` } }
    );
    if (!res.ok) {
      console.log(`[db] fetchScheduledReminders http_error status=${res.status}`);
      return [];
    }
    const rows = await res.json();
    const arr = rows?.[0]?.scheduled_reminders;
    return Array.isArray(arr) ? arr : [];
  } catch (err) {
    console.log(`[db] fetchScheduledReminders error=${err.message}`);
    return [];
  }
}

export async function deleteUser(phone, env) {
  // 1. Supabase first — hard delete the row
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: `Bearer ${env.SUPABASE_KEY}`
      }
    }
  );
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[db] deleteUser_error status=${res.status} body=${errBody.slice(0, 200)}`);
    return; // Don't clear KV if Supabase delete failed — row still exists
  }

  // 2. Clear KV cache entry only after confirmed Supabase delete
  try {
    await env.KV.delete(`${KV_USER_PREFIX}${phone}`);
  } catch (err) {
    console.log(`[cache] kv_delete_error phone=${await hashPhone(phone)} err=${err.message}`);
  }

  // 3. Their preferences-form links. A link is a bearer credential: left behind,
  // it would still write to the account recreated by their next message.
  await deleteSessionsForPhone(phone, env);

  console.log(`[db] user_deleted phone=${await hashPhone(phone)}`);
}

export async function setFlagKV(phone, fields, env) {
  return mergeUserKVOnly(phone, fields, env);
}

// Invalidate the KV cache entry for a user, forcing the next getUser to
// read fresh data from Supabase. Use after writes where KV consistency
// matters (e.g. city saves) to avoid stale reads on other edge nodes.
export async function invalidateUserKV(phone, env) {
  try {
    await env.KV.delete(`${KV_USER_PREFIX}${phone}`);
  } catch (err) {
    console.log(`[cache] kv_invalidate_error phone=${await hashPhone(phone)} err=${err.message}`);
  }
}

// KV step shared by updateUser and updateUserVerified.
// Profile fields (strictness, community, city, language, and the preferences
// list) must invalidate KV entirely so the next getUser re-fetches fresh from
// Supabase. KV eventual consistency means a merge at one edge PoP may not be
// visible at another PoP for up to 60s, causing stale profile reads.
// History/pending fields are low-stakes — a merge is fine and avoids the
// extra Supabase read on the next message.
const PROFILE_FIELDS = new Set(PROFILE_SELECT_FIELDS);

async function syncKvAfterWrite(phone, fields, env) {
  const touchesProfile = Object.keys(fields).some(k => PROFILE_FIELDS.has(k));
  try {
    if (touchesProfile) {
      await env.KV.delete(`${KV_USER_PREFIX}${phone}`);
    } else {
      const cached = await env.KV.get(`${KV_USER_PREFIX}${phone}`);
      if (cached) {
        const user = JSON.parse(cached);
        await env.KV.put(
          `${KV_USER_PREFIX}${phone}`,
          JSON.stringify({ ...user, ...fields }),
          { expirationTtl: KV_USER_TTL }
        );
      }
    }
  } catch (err) {
    console.log(`[cache] kv_update_error phone=${await hashPhone(phone)} err=${err.message}`);
  }
}

export async function updateUser(phone, fields, env) {
  // 1. Supabase first — source of truth
  const patchRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: env.SUPABASE_KEY,
        Authorization: `Bearer ${env.SUPABASE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(fields)
    }
  );
  if (!patchRes.ok) {
    const errBody = await patchRes.text();
    console.log(`[db] updateUser_error status=${patchRes.status} fields=${JSON.stringify(Object.keys(fields))} body=${errBody.slice(0,200)}`);
  }

  // 2. KV update
  await syncKvAfterWrite(phone, fields, env);
}

// Same write as updateUser, but it REPORTS the outcome: { ok, row }. updateUser
// returns nothing and only logs a failed PATCH, so a caller that must never say
// "Saved" unless it saved (the preferences form) cannot use it. `row` is the
// row Supabase returned after the PATCH (Prefer: return=representation), or
// null. ok is true only for a 2xx response that matched exactly one row.
export async function updateUserVerified(phone, fields, env) {
  let res;
  try {
    res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/users?phone_number=eq.${encodeURIComponent(phone)}`,
      {
        method: 'PATCH',
        headers: {
          apikey: env.SUPABASE_KEY,
          Authorization: `Bearer ${env.SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(fields),
      }
    );
  } catch (err) {
    console.log(`[db] updateUserVerified_error phone=${await hashPhone(phone)} err=${err.message}`);
    return { ok: false, row: null };
  }
  if (!res.ok) {
    const errBody = await res.text();
    console.log(`[db] updateUserVerified_error status=${res.status} fields=${JSON.stringify(Object.keys(fields))} body=${errBody.slice(0, 200)}`);
    return { ok: false, row: null };
  }
  const rows = await res.json().catch(() => null);
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row) {
    console.log(`[db] updateUserVerified_no_row phone=${await hashPhone(phone)}`);
    return { ok: false, row: null };
  }
  await syncKvAfterWrite(phone, fields, env);
  return { ok: true, row };
}
