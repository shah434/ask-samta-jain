// ============================================
// onboarding.js — Welcome message + strictness question text
// ============================================

import { LEVELS, LABELS, ORDINAL } from './strictness.js';

// Default community for new users. Change when BAPS launches.
export const DEFAULT_DIET = 'jain';

// One clear first action (the label scan is the "magic moment"), then a short
// "you can also" list. Resist growing this back into a six-bullet menu — a new
// user should know exactly what to do first.
export function getWelcomeMessage() {
  return `Hello 🙏🏾 I'm Samta — your daily Jain helper. You can chat with me like a friend.

📸 *Try this:* send a photo of any packaged food label, and I'll check every ingredient for you.

You can also ask:
• What time is sunset in my city?
• Is today a tithi?
• Find veg restaurants near me

Just type in your own words!`;
}

// Capabilities welcome — a MIX, shown on a new user's first message, on "help",
// on a bare greeting, and on "what can you do?" questions (all three welcome
// triggers). The two free-text actions that need the user to supply content —
// label scan and food/swap questions — are taught as EXAMPLES in the body, so
// the user just types/sends and hits the normal food journey (no dead-end
// "signpost" tap, no Claude-routing guesswork). The one-shot/deterministic
// actions (tithi, sunrise, sunset, pachkhan, restaurant) are tappable rows.
//
// Each row's `id` is the clean phrase the app actually receives and routes on —
// verified to classify to the intended journey, so the current logic is
// untouched. WhatsApp shows the bold title + the question underneath as the
// sent message; only the id reaches routing. getWelcomeMessage() is the
// plain-text fallback if the interactive send fails.
export function getCapabilitiesMenu() {
  const body = `Hello 🙏🏾 I'm Samta — your daily Jain helper. You can chat with me like a friend.

📸 Try this: send a photo of any food label and I'll check every ingredient.

You can also ask me to:
• Swap ingredients — onion, garlic, gelatin & more
• Check medicines — if they are vegetarian
• Check tithi, sunset & pachkhan times

Just type what you need or tap below 👇`;
  const buttonLabel = 'See what else to ask';
  const rows = [
    { id: 'is today tithi',                              title: '📅 Tithi',              description: 'Is today tithi?' },
    { id: 'What time is sunrise',                        title: '🌅 Sunrise',            description: 'What time is sunrise today?' },
    { id: 'What time is sunset',                         title: '🌇 Sunset',             description: 'What time is sunset today?' },
    { id: 'Can you give me pachkhan?',                   title: '🕐 Pachkhan',           description: 'Can you give me pachkhan?' },
    { id: 'What veg friendly restaurants are close by?', title: '🍴 Restaurants nearby', description: 'What veg-friendly restaurants are close by?' },
  ];
  return { body, buttonLabel, rows };
}

export function getStrictnessDetails(community) {
  if (community === 'baps') {
    return `Here's what each level means for BAPS:

*Strict* — No onion or garlic in any form (powder, extract, flakes, sauces). No meat, fish, eggs, poultry, seafood, or alcohol in any form including cooking wine.

*Moderate* — No onion or garlic in obvious forms (curry paste, gravies, spice blends). Core rules apply: no meat, fish, eggs, or alcohol.

*Flexible* — Basic vegetarian rules. Onion and garlic are permitted. Only meat, fish, eggs, seafood, and alcohol are avoided.`;
  }
  return `Here's what each level means:

*${LABELS.strict}* — No onion, garlic, or potato. Dairy, leafy greens, and most veg are fine. No mushrooms or honey.

*${LABELS.moderate}* — No onion, garlic, or potato — other roots (carrot, beetroot etc.), ginger & fermented foods are fine. Still no mushrooms or honey.

*${LABELS.flex}* — Full Jain veg — onion, garlic & potato ok; no meat, fish, eggs, or animal-derived.`;
}

// One source for the per-level one-liners — used by both the typed question
// and the button body so the two can never drift.
const JAIN_BLURBS = {
  strict:   'no onion, garlic, or potato — dairy and most veg ok',
  moderate: 'no onion, garlic, potato — roots, ginger & fermented foods are fine',
  flex:     'full veg — onion, garlic & potato ok; no meat, fish or animal-derived',
};
const BAPS_BLURBS = {
  strict:   'no onion/garlic in any form',
  moderate: 'core rules, flexible on edge cases',
  flex:     'basic vegetarian rules',
};

export function getStrictnessQuestion(community) {
  // BAPS keeps its own 3-level scale.
  if (community === 'baps') {
    return `So I can tailor future answers — which fits you?
1 — Strict (${BAPS_BLURBS.strict})
2 — Moderate (${BAPS_BLURBS.moderate})
3 — Flexible (${BAPS_BLURBS.flex})

Type *details* to see what's allowed at each level before choosing.`;
  }
  const lines = LEVELS
    .map((k) => `${ORDINAL[k]} — ${LABELS[k]} (${JAIN_BLURBS[k]})`)
    .join('\n');
  return `What dietary restriction do you usually follow?
${lines}

Type *details* to see what's included at each level before choosing.`;
}

// Button form of the strictness question. IDs are '1'..'3' — the exact tokens
// the typed pending flow already parses, so a tap and a typed digit take the
// identical code path. Used with sendButtons(); typed replies keep working.
export function getStrictnessButtons(community) {
  const blurbs = community === 'baps' ? BAPS_BLURBS : JAIN_BLURBS;
  const intro = community === 'baps'
    ? 'So I can tailor future answers — which fits you?'
    : 'What dietary restriction do you usually follow?';
  const body = `${intro}

*${LABELS.strict}* — ${blurbs.strict}

*${LABELS.moderate}* — ${blurbs.moderate}

*${LABELS.flex}* — ${blurbs.flex}

Tap one below.`;
  const buttons = LEVELS.map(k => ({ id: String(ORDINAL[k]), title: LABELS[k] }));
  return { body, buttons };
}

// List-picker form of the reactive "specify your diet" nudge sent after a
// MULTILEVEL verdict (rebuild-food.js). Uses sendList with a single
// "Choose your diet" opener — a compact one-line reveal instead of showing
// all 3 options up front. Body stays short; blurbs live in the sheet row
// descriptions instead. NOTE: tapping a row echoes its title AND
// description back into the chat as "what the user sent" (WhatsApp's own
// list-reply rendering) — accepted trade-off for showing the blurbs where
// the user actually picks. IDs are '1'..'3' — the exact tokens the typed
// pending flow already parses, so a tap and a typed digit take the
// identical code path. Descriptions share JAIN_BLURBS/BAPS_BLURBS with the
// buttons above so wording never drifts, capped at WhatsApp's 72-char
// list-row description limit.
export function getDietNudgeListPicker(community) {
  const blurbs = community === 'baps' ? BAPS_BLURBS : JAIN_BLURBS;
  const body = 'Specify your diet, so we can customize further.';
  const buttonLabel = 'Choose your diet';
  const rows = LEVELS.map(k => ({ id: String(ORDINAL[k]), title: LABELS[k], description: blurbs[k] }));
  return { body, buttonLabel, rows };
}

