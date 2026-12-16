// Handles "make me strict", "I'm BAPS", and 1/2/3 replies to the strictness ask,
// plus — for a Jain user on the restrictions path — "my profile",
// "change my preferences" and typed level words.
// No Claude call — deterministic save + confirm.

import { readPending } from './pending.js';
import { sendMessage } from './whatsapp.js';
import { updateUser } from './database.js';
import { parseStrictnessInput, labelFor } from './strictness.js';
import { usesRestrictions, prefsRoutesEnabled, effectiveRestrictions } from './restrictions.js';
import { getProfileViewText } from './profile-view.js';
import { sendPrefsButton } from './prefs-offer.js';
import { normalizeLang, t } from './prefs-strings.js';

// Claims when:
//   a) fresh profile_update intent (explicit statement)
//   b) pending.need === 'strictness' AND text is a valid reply
export function profileUpdateClaims(user, intent, text) {
  if (intent.journey === 'profile_update') return true;
  if (intent.journey !== 'food') return false;
  const pending = readPending(user.pending_action);
  if (!pending || pending.need !== 'strictness') return false;
  return parseStrictnessInput(text) !== null;
}

// opts.prefsOn — the PREFS_ENABLED switch for this user (worker.js); absent = off.
// opts.ctx     — the request context, for the funnel event.
export async function handleProfileUpdate(phone, text, user, intent, env, opts = {}) {
  const { prefsOn = false, ctx = null, chatEdit = false } = opts;
  const pending = readPending(user.pending_action);

  // ── Jain user on the restrictions path ────────────────────────────────────
  // There are no levels any more. A typed level word ("moderate", "I'm strict",
  // a reply "2" to an old numbered question) changes NOTHING: the user is told
  // what is flagged for them now, with a button to change it. "my profile" and
  // "change my preferences" do the same. (Decided 2026-10-18; spec §7.6.)
  if (usesRestrictions(user, prefsOn === true)) {
    const levelWord = intent.params.strictness_level
      || (pending?.need === 'strictness' ? parseStrictnessInput(text) : null);
    const wantsProfile = intent.params.show_profile === true;
    const wantsChange = intent.params.change_prefs === true;

    if (levelWord || wantsProfile || wantsChange) {
      const lang = normalizeLang(user.language);
      // A stale numbered question must stop swallowing the user's next "2".
      if (pending?.need === 'strictness') {
        await updateUser(phone, { pending_action: null }, env);
      }

      if (wantsChange && !levelWord) {
        await sendPrefsButton(phone, user, env, ctx, {
          bodyText: t(lang, 'change_body'),
          buttonKey: 'change_button',
          noLinkText: t(lang, 'link_unavailable'),
        });
        return true;
      }

      const profile = getProfileViewText(user, lang, { chatEdit });
      let bodyText = profile;
      if (levelWord) {
        const intro = effectiveRestrictions(user).answered ? t(lang, 'levels_reply') : t(lang, 'levels_reply_unset');
        // For a user with no list the profile text already says so; the intro
        // alone would read oddly before it, so the two simply follow each other.
        bodyText = `${intro}\n\n${profile}`;
      }
      await sendPrefsButton(phone, user, env, ctx, { bodyText, buttonKey: 'change_button' });
      return true;
    }
  } else if (intent.params.show_profile || intent.params.change_prefs) {
    // Not on the restrictions path (BAPS, or the switch is off): these phrases
    // are not ours. Fall through exactly as they did before they were routed.
    return false;
  }

  // ── Everyone else: the level path, unchanged ──────────────────────────────

  // Fresh explicit declaration takes priority — classify already extracted the level.
  // Check this BEFORE pending so "set my strictness to strict" always wins over
  // a stale pending strictness ask.
  const strictness = intent.params.strictness_level
    // Fallback: 1–3 reply to a pending strictness ask
    || (pending?.need === 'strictness' ? parseStrictnessInput(text) : null);
  if (strictness) {
    await updateUser(phone, { strictness, pending_action: null }, env);
    await sendMessage(phone, `Got it 🙏🏾 set you to *${labelFor(strictness)}*.\n\nTo change it later, just send *change my strictness to* and your level (Strict, Moderate, or Flexible).`, env);
    return true;
  }

  // Fresh: explicit community declaration
  const community = intent.params.community;
  if (community) {
    const fields = { community, pending_action: null };
    const from = user.community || 'jain';
    if (from !== community) {
      // A BAPS "Strict" does not mean what a Jain "Strict" does (BAPS permits
      // potato, root vegetables and mushrooms), so deriving a Jain list from it
      // would wrongly flag them. Start the switcher with no level: they become a
      // new Jain user. Only when they will actually be on the restrictions path.
      if (from === 'baps' && community === 'jain' && prefsOn === true) {
        fields.strictness = null;
      }
      // BAPS does not use the personal list; drop it so it cannot linger. Only
      // when the column is in play (an update naming a missing column fails whole).
      if (community === 'baps' && prefsRoutesEnabled(env) && user.restrictions != null) {
        fields.restrictions = null;
        fields.restrictions_set_at = null;
      }
    }
    await updateUser(phone, fields, env);
    const label = community === 'baps' ? 'BAPS' : 'Jain';
    await sendMessage(phone, `Got it 🙏🏾 set your community to ${label}. Ask me anything!`, env);
    return true;
  }

  return false;
}
