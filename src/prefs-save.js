// ============================================
// prefs-save.js — the ONE place that writes a user's ingredient list.
// Used by the web form (prefs-route.js) and by removal in chat (prefs-remove.js).
// ============================================

import { getUser, fetchProfile, updateUserVerified, PROFILE_SELECT_FIELDS } from './database.js';
import { EDITABLE, EGGS_OPTION_SINCE_MS, fallbackLevel } from './restrictions.js';

// Profile fields fresh from Supabase, same reconciliation worker.js does on every
// message: the KV copy can be up to 60s stale and the callers edit the profile.
// Returns null when the account is gone, else { user, fresh }.
// fresh is false when Supabase did not answer and `user` is only the cached copy.
// The form can live with that (it posts a whole new list); a caller that builds
// the new list FROM the old one must stop, or it could bring back an old list.
export async function loadFreshUser(phone, env) {
  const user = await getUser(phone, env);
  if (!user) return null;
  const profile = await fetchProfile(phone, env);
  if (profile && profile.exists === false) return null;
  const fresh = !!(profile && profile.exists);
  if (fresh) {
    for (const f of PROFILE_SELECT_FIELDS) {
      if (profile[f] !== undefined) user[f] = profile[f];
    }
  }
  return { user, fresh };
}

const sortedKey = (arr) => JSON.stringify([...arr].sort());

// Did the row Supabase returned really take what we sent?
export function writeMatches(row, fields) {
  if (!row || !Array.isArray(row.restrictions)) return false;
  if (sortedKey(row.restrictions) !== sortedKey(fields.restrictions)) return false;
  if (row.strictness !== fields.strictness) return false;
  if ('language' in fields && row.language !== fields.language) return false;
  return true;
}

// keys: the complete new list (any iterable of editable keys).
// extra: other columns to set in the SAME write (language, pending_action).
// Returns { ok, fields }; ok only when the saved row is what was sent.
export async function saveRestrictionList(phone, keys, extra, env) {
  const wanted = new Set(keys);
  const restrictions = EDITABLE.filter((k) => wanted.has(k));
  const fields = {
    restrictions,
    // Never earlier than the moment eggs became a choice: a list saved in the first
    // minute after that deploy is a real decision, not an old list (restrictions.js).
    restrictions_set_at: new Date(Math.max(Date.now(), EGGS_OPTION_SINCE_MS)).toISOString(),
    // Rollback safety net only: the loosest level that is at least as strict as
    // this list. Never shown, and never read while the feature is on.
    strictness: fallbackLevel(restrictions),
    ...extra,
  };
  const result = await updateUserVerified(phone, fields, env);
  return { ok: result.ok && writeMatches(result.row, fields), fields };
}
