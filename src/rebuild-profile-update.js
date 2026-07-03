// Handles "make me strict", "I'm BAPS", and 1/2/3 replies to the strictness ask.
// No Claude call — deterministic save + confirm.

import { readPending, serializePending } from './pending.js';
import { sendMessage, sendList } from './whatsapp.js';
import { updateUser } from './database.js';
import { parseStrictnessInput, labelFor } from './strictness.js';
import { getStrictnessList } from './onboarding.js';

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

export async function handleProfileUpdate(phone, text, user, intent, env) {
  const pending = readPending(user.pending_action);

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

  // Level-less change request ("change my strictness") → show the picker
  // list and arm the strictness pending, so the tap (or typed digit/word)
  // resolves through the exact same path as the reactive ask.
  if (intent.params.ask_level) {
    const rec = serializePending({ need: 'strictness', intent: { journey: 'food', params: {} } });
    if (rec) await updateUser(phone, { pending_action: rec }, env);
    const { body, buttonLabel, rows, fallbackText } = getStrictnessList(user.community);
    await sendList(phone, body, buttonLabel, rows, env, fallbackText);
    return true;
  }

  // Fresh: explicit community declaration
  const community = intent.params.community;
  if (community) {
    await updateUser(phone, { community, pending_action: null }, env);
    const label = community === 'baps' ? 'BAPS' : 'Jain';
    await sendMessage(phone, `Got it 🙏🏾 set your community to ${label}. Ask me anything!`, env);
    return true;
  }

  return false;
}
