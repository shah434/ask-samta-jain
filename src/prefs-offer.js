// ============================================
// prefs-offer.js — send a WhatsApp message with a "set / change my list" button
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §6.6, §7.6).
//
// The link is a one-time page link (prefs-session.js). Every failure degrades to
// something the user can still use: no origin or no session → the text alone;
// the button message refused → the link as plain text.
// ============================================

import { createOrReuseSession, buildPrefsLink } from './prefs-session.js';
import { sendMessage, sendCtaUrl } from './whatsapp.js';
import { normalizeLang, t } from './prefs-strings.js';
import { logEvent } from './events.js';

// WhatsApp's limit for an interactive message body is 1024 characters.
const MAX_BODY = 1000;

// user: the profile (language is read from it). bodyText: the message.
// buttonKey: 'offer_button' | 'change_button'.
// noLinkText: what to send when there is no link to attach (PREFS_ORIGIN unset,
//   or no link could be made). Omit it to send bodyText as it is (right for the
//   profile view, which is useful on its own); pass a string for a message that
//   only makes sense with a button; pass null to send nothing at all (right for
//   the unprompted new-user offer: "tap below" with nothing below is a dead end).
// Returns 'button' | 'link' | 'text' | 'none' — what the user actually got.
export async function sendPrefsButton(phone, user, env, ctx, { bodyText, buttonKey, noLinkText }) {
  const lang = normalizeLang(user?.language);
  const token = await createOrReuseSession(phone, env);
  const link = token ? buildPrefsLink(env, token) : null;

  // Nothing to link to (PREFS_ORIGIN unset, or Supabase could not make a link):
  // the message is still worth sending, without a dead end.
  if (!link) {
    const text = noLinkText === undefined ? bodyText : noLinkText;
    if (text === null) return 'none';
    await sendMessage(phone, text, env);
    return 'text';
  }

  // Too long for a button message: send the text, then a short button message.
  let body = bodyText;
  if (bodyText.length > MAX_BODY) {
    await sendMessage(phone, bodyText, env);
    body = t(lang, 'change_body');
  }

  const sent = await sendCtaUrl(
    phone, body, t(lang, buttonKey), link, env,
    async () => { await sendMessage(phone, `${body}\n\n${link}`, env); },
  );
  logEvent(env, ctx, phone, {
    journey: 'prefs_link_sent', message_type: 'text', community: user?.community || 'jain', is_new_user: false,
  });
  return sent ? 'button' : 'link';
}
