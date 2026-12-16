// ============================================
// prefs-remove.js — take ONE item off the ingredient list in chat
// (docs/SPEC_CHAT_REMOVE_INGREDIENT_2026-12-15.md).
//
//   "I eat onion now"  → "Should I treat onion as fine for you?" [Yes] [Keep flagging]
//   tap Yes            → saved, "Done", [Undo]
//
// Anything bigger (several items, "clear my list", adding) goes to the web form.
//
// Removing an item makes the bot LESS strict, so it never happens without a clear Yes
// to its own question, asked in the last 10 minutes. Putting one back is always safe.
//
// Every entry point answers: an event name when it has replied to the user, or
// null when the message is not ours and must be handled exactly as before.
// Never log an option key, a button id or the message text: what someone eats is
// religious data.
// ============================================

import { updateUser, updateUserVerified, fetchPendingAction } from './database.js';
import { loadFreshUser, saveRestrictionList } from './prefs-save.js';
import { readPending, serializePending, isListPending } from './pending.js';
import { effectiveRestrictions, usesRestrictions, isEditable, ROOT_KEYS, WARNING_KEYS } from './restrictions.js';
import { expireOpenSessions } from './prefs-session.js';
import { sendMessage, sendReplyButtons } from './whatsapp.js';
import { sendPrefsButton } from './prefs-offer.js';
import { STR, LANGS, t, normalizeLang, label, inlineName, boldList, includesText } from './prefs-strings.js';
import { hashPhone } from './utils.js';

// How long a Yes counts. The record itself lives 24h (pending.js) so that a late
// answer can be met with the question again instead of something unrelated.
export const CONFIRM_MS = 10 * 60 * 1000;

const isWarning = (key) => WARNING_KEYS.includes(key);
const INTENT = { journey: 'profile_update', params: {} };
const langOf = (user) => normalizeLang(user?.language);

// ── Buttons ────────────────────────────────────────────────────────────────

const RE_TAP = /^rm_(yes|no|undo):([a-z_]+)(?::([a-z0-9]+))?$/;

// A tap on one of OUR buttons → { action, key, nonce }, else null. The id comes back
// inside the signed webhook, but it is still checked against the catalog.
export function parseRemoveTap(message) {
  if (message?.type !== 'interactive' || message.interactive?.type !== 'button_reply') return null;
  const m = RE_TAP.exec(String(message.interactive.button_reply?.id ?? ''));
  if (!m || !isEditable(m[2])) return null;
  return { action: m[1], key: m[2], nonce: m[3] || null };
}

async function sendWithUndo(phone, lang, key, text, env) {
  await sendReplyButtons(phone, text, [{ id: `rm_undo:${key}`, title: t(lang, 'rm_undo') }], env,
    () => sendMessage(phone, `${text}\n\n${t(lang, 'rm_reply_undo')}`, env));
}

const sendForm = (phone, user, env, ctx, bodyText, buttonKey = 'change_button') =>
  sendPrefsButton(phone, user, env, ctx, { bodyText, buttonKey, noLinkText: t(langOf(user), 'link_unavailable') });

// ── The question ───────────────────────────────────────────────────────────

function questionText(lang, key, member) {
  const item = inlineName(lang, key);
  if (isWarning(key)) return t(lang, 'rm_confirm_warning', { item });
  const examples = includesText(key);
  if (member && examples) {
    const name = member[0].toUpperCase() + member.slice(1);
    return t(lang, 'rm_confirm_member', { member: name, item, examples });
  }
  const ask = t(lang, 'rm_confirm', { item });
  return examples ? `${ask}\n\n${t(lang, 'rm_includes', { examples })}` : ask;
}

// SAVE the question, then ask it. The other way round, a quick Yes (or a failed save)
// would be an answer to a question nobody remembers asking.
async function ask(phone, user, key, env, { member = null, again = false } = {}) {
  const lang = langOf(user);
  const nonce = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const record = serializePending({ need: 'prefs_remove_confirm', intent: INTENT, remove_key: key, nonce });
  const saved = record ? await updateUserVerified(phone, { pending_action: record }, env) : { ok: false };
  if (!saved.ok) {
    await sendMessage(phone, t(lang, 'rm_failed'), env);
    return 'chat_remove_failed';
  }
  user.pending_action = record;

  const w = isWarning(key) ? '_warning' : '';
  const text = `${again ? `${t(lang, 'rm_ask_again')}\n\n` : ''}${questionText(lang, key, member)}`;
  await sendReplyButtons(phone, text, [
    { id: `rm_yes:${key}:${nonce}`, title: t(lang, `rm_yes${w}`) },
    { id: `rm_no:${key}:${nonce}`, title: t(lang, `rm_no${w}`) },
  ], env, () => sendMessage(phone, `${text}\n\n${t(lang, 'rm_reply_yes_no')}`, env));
  return again ? 'chat_remove_asked_again' : 'chat_remove_asked';
}

// ── A new message that may be about the list ───────────────────────────────

// edit: intent.params.list_edit from classify (list-edit.js).
export async function handleListEdit(phone, user, edit, env, ctx) {
  const list = effectiveRestrictions(user);
  return edit.action === 'add'
    ? handleAdd(phone, user, edit, list, env, ctx)
    : handleRemove(phone, user, edit, list, env, ctx);
}

async function handleRemove(phone, user, { keys, member, bulk, locked, explicit }, list, env, ctx) {
  const lang = langOf(user);
  const form = (text, button) => sendForm(phone, user, env, ctx, text, button);

  if (locked && !keys.length) {
    if (!explicit) return null;
    await sendMessage(phone, t(lang, 'rm_always_flagged'), env);
    return 'chat_remove_locked';
  }
  if (!list.answered) {
    if (!explicit) return null;
    await form(t(lang, 'profile_unset'), 'offer_button');
    return 'chat_remove_no_list';
  }
  if (bulk) {
    await form(t(lang, 'rm_handoff_bulk'));
    return 'chat_remove_form_bulk';
  }
  const onList = keys.filter((k) => list.avoided.has(k));
  if (keys.length >= 2) {
    if (!onList.length && !explicit) return null;
    await form(onList.length ? t(lang, 'rm_handoff_multi', { list: boldList(lang, onList) }) : t(lang, 'rm_none_on_list'));
    return 'chat_remove_form_multi';
  }
  if (!keys.length) {
    if (!explicit) return null;
    await form(t(lang, 'rm_handoff_unknown'));
    return 'chat_remove_form_unknown';
  }
  if (onList.length) return ask(phone, user, keys[0], env, { member });
  if (!explicit) return null;
  await form(t(lang, 'rm_not_on_list', { item: label(lang, keys[0]) }));
  return 'chat_remove_not_on_list';
}

// "I avoid honey now": the form does it. This never writes.
async function handleAdd(phone, user, { keys, bulk, locked, explicit }, list, env, ctx) {
  const lang = langOf(user);
  const button = list.answered ? 'change_button' : 'offer_button';
  const wanted = bulk === 'roots' ? [...new Set([...keys, ...ROOT_KEYS])] : keys;

  if (locked && !wanted.length) {
    await sendMessage(phone, t(lang, 'rm_always_flagged_add'), env);
    return 'chat_add_already';
  }
  if (!wanted.length) {
    if (!explicit) return null;
    await sendForm(phone, user, env, ctx, t(lang, 'rm_handoff_unknown'), button);
    return 'chat_add_form';
  }
  const missing = wanted.filter((k) => !list.avoided.has(k));
  if (!missing.length) {
    await sendMessage(phone, t(lang, 'add_already', { list: boldList(lang, wanted) }), env);
    return 'chat_add_already';
  }
  await sendForm(phone, user, env, ctx, t(lang, 'add_form', { list: boldList(lang, missing) }), button);
  return 'chat_add_form';
}

// ── Saving ─────────────────────────────────────────────────────────────────

// Everything a change starts from, straight from the database. null = could not read it.
async function readFresh(phone, env) {
  const [loaded, pendingRow] = await Promise.all([loadFreshUser(phone, env), fetchPendingAction(phone, env)]);
  if (!loaded?.fresh || !pendingRow?.exists) return null;
  return { user: loaded.user, pending: readPending(pendingRow.pending_action) };
}

async function failed(phone, lang, env) {
  console.log(`[prefs-remove] not_saved phone=${await hashPhone(phone)}`);
  await sendMessage(phone, t(lang, 'rm_failed'), env);
  return 'chat_remove_failed';
}

const isSameQuestion = (pending, key, nonce) =>
  pending?.need === 'prefs_remove_confirm' && pending.remove_key === key && !!nonce && pending.nonce === nonce;
const isRecent = (pending) => Date.now() - pending.created_at <= CONFIRM_MS;

// A Yes to the question `nonce` about `key`.
async function confirmRemove(phone, user, key, nonce, env) {
  const lang = langOf(user);
  const fresh = await readFresh(phone, env);
  if (!fresh) return failed(phone, lang, env);

  const list = effectiveRestrictions(fresh.user);
  const ours = isSameQuestion(fresh.pending, key, nonce);
  if (!usesRestrictions(fresh.user, true)) {
    if (ours) await updateUser(phone, { pending_action: null }, env);
    return 'chat_remove_cancelled'; // they moved to BAPS meanwhile: no list to change
  }
  if (!list.avoided.has(key)) {
    if (ours) await updateUser(phone, { pending_action: null }, env);
    await sendMessage(phone, t(lang, 'rm_already', { item: inlineName(lang, key) }), env);
    return 'chat_remove_not_on_list';
  }
  // Too late, replaced by another question, or retired by a form save: ask again.
  if (!ours || !isRecent(fresh.pending)) return ask(phone, fresh.user, key, env, { again: true });

  // The new list is the EFFECTIVE one minus this key: that expands old combined keys,
  // writes out a list derived from an old level, and keeps eggs on an old list.
  const next = [...list.avoided].filter((k) => k !== key);
  const { ok } = await saveRestrictionList(phone, next, {
    pending_action: serializePending({ need: 'prefs_remove_undo', intent: INTENT, remove_key: key }),
  }, env);
  if (!ok) {
    await updateUser(phone, { pending_action: null }, env);
    return failed(phone, lang, env);
  }
  // A form page opened before this would put the item back on Save. If this call fails
  // the removal still stands; the worst case is the item being flagged again.
  await expireOpenSessions(phone, env);
  await sendWithUndo(phone, lang, key,
    t(lang, isWarning(key) ? 'rm_done_warning' : 'rm_done', { item: inlineName(lang, key) }), env);
  return 'chat_remove_confirmed';
}

async function undoRemove(phone, user, key, env) {
  const lang = langOf(user);
  const fresh = await readFresh(phone, env);
  if (!fresh) return failed(phone, lang, env);
  if (!usesRestrictions(fresh.user, true)) return 'chat_remove_cancelled';

  const list = effectiveRestrictions(fresh.user);
  if (!list.avoided.has(key)) {
    // Retire our own waiting record, never someone else's (a city question, say).
    const extra = isListPending(fresh.pending) ? { pending_action: null } : {};
    const { ok } = await saveRestrictionList(phone, [...list.avoided, key], extra, env);
    if (!ok) return failed(phone, lang, env);
    await expireOpenSessions(phone, env);
  }
  await sendMessage(phone, t(lang, 'rm_undone', { item: inlineName(lang, key) }), env);
  return 'chat_remove_undone';
}

async function keep(phone, user, key, env) {
  const lang = langOf(user);
  const pending = readPending(user.pending_action);
  if (pending?.need === 'prefs_remove_confirm' && pending.remove_key === key) {
    await updateUser(phone, { pending_action: null }, env);
    user.pending_action = null;
  }
  const item = inlineName(lang, key);
  if (effectiveRestrictions(user).avoided.has(key)) {
    await sendMessage(phone, t(lang, 'rm_cancelled', { item }), env);
    return 'chat_remove_cancelled';
  }
  // They said Yes earlier and are now tapping the other button on the old question.
  await sendWithUndo(phone, lang, key, t(lang, 'rm_already', { item }), env);
  return 'chat_remove_not_on_list';
}

// ── Answers ────────────────────────────────────────────────────────────────

// tap: from parseRemoveTap. chatEdit: is removal in chat on for this user?
export async function handleRemoveTap(phone, user, tap, env, ctx, { chatEdit, formOn }) {
  if (!chatEdit) {
    // Switched off after the button was sent. Change nothing; offer the form if they have it.
    if (!formOn) return 'chat_remove_cancelled';
    await sendForm(phone, user, env, ctx, t(langOf(user), 'change_body'));
    return 'chat_remove_form_unknown';
  }
  if (tap.action === 'undo') return undoRemove(phone, user, tap.key, env);
  if (tap.action === 'no') return keep(phone, user, tap.key, env);
  return confirmRemove(phone, user, tap.key, tap.nonce, env);
}

const tidy = (s) => String(s ?? '').toLowerCase()
  .replace(/[’‘]/g, "'")
  .replace(/[.,!?;:।*"'~_]/g, ' ')
  .replace(/(?<=\S\s*)[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}️]+\s*$/u, '')
  .replace(/[\u{1F3FB}-\u{1F3FF}️]/gu, '')
  .replace(/\s+/g, ' ')
  .trim();
const words = (list, ...buttonKeys) =>
  new Set([...list, ...LANGS.flatMap((l) => buttonKeys.map((k) => STR[l][k]))].map(tidy));

// The WHOLE reply must be one of these. The Hindi and Gujarati words are a DRAFT until
// native readers approve them (spec §10).
export const YES_WORDS = words(['yes', 'y', 'yeah', 'yep', 'yes please', 'remove it', 'haan', 'ha', 'haa', 'हाँ', 'हां', 'હા'], 'rm_yes', 'rm_yes_warning');
export const NO_WORDS = words(['no', 'n', 'nope', 'no thanks', 'cancel', 'keep it', 'leave it', '👎', 'nahi', 'na', 'नहीं', 'ना', 'ના'], 'rm_no', 'rm_no_warning');
// People send these to acknowledge ANY message, such as a sunset reminder that arrived
// while the question was waiting. They must never loosen the list.
export const VAGUE_WORDS = words(['ok', 'okay', 'sure', '👍', '🙏', 'thanks', 'thank you', 'जी']);
export const UNDO_WORDS = words(['undo', 'undo it', 'put it back', 'add it back', 'go back', 'wapas'], 'rm_undo');
const RE_PUT_BACK = /^(?:put|add) .{1,30} back$/;

// A message while our question (or the undo) is waiting. Called for every message type,
// BEFORE the keyword checks: "cancel" here means "no", and the cancel keyword would
// delete the user's reminders. null = not an answer; the record is cleared and the
// message goes on as a fresh one.
export async function handleListPending(phone, user, text, env, { isText, chatEdit }) {
  const pending = readPending(user.pending_action);
  if (!isListPending(pending)) return null;
  const reply = isText ? tidy(text) : '';
  const { remove_key: key, nonce } = pending;

  if (chatEdit && reply) {
    if (pending.need === 'prefs_remove_undo') {
      if (UNDO_WORDS.has(reply) || RE_PUT_BACK.test(reply)) return undoRemove(phone, user, key, env);
    } else {
      if (YES_WORDS.has(reply)) return confirmRemove(phone, user, key, nonce, env);
      if (NO_WORDS.has(reply)) return keep(phone, user, key, env);
      if (VAGUE_WORDS.has(reply) && isRecent(pending)) {
        await sendMessage(phone, t(langOf(user), 'rm_need_yes'), env);
        return 'chat_remove_unclear';
      }
    }
  }
  await updateUser(phone, { pending_action: null }, env);
  user.pending_action = null;
  return null;
}
