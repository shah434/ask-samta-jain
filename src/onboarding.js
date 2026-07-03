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
  moderate: 'no onion, garlic, or potato — other roots, ginger & fermented foods are fine',
  flex:     'full veg — onion, garlic & potato ok; no meat, fish, eggs, or animal-derived',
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

// Row descriptions for the list form. WhatsApp caps descriptions at 72 chars,
// so the two Jain blurbs that run long get a compressed variant here — same
// meaning, tighter wording. The full blurbs still appear in the list body.
const JAIN_ROW_BLURBS = {
  strict:   JAIN_BLURBS.strict,
  moderate: 'no onion/garlic/potato — other roots, ginger & fermented ok',
  flex:     'full veg — onion, garlic & potato ok',
};

// List form of the strictness question (same style as the fasting menu: one
// "Choose your level" button opening rows with a per-level description).
// Row IDs are '1'..'3' — the exact tokens the typed pending flow already
// parses, so a tap and a typed digit take the identical code path. Used with
// sendList(); fallbackText restores the classic typed question on send failure.
export function getStrictnessList(community) {
  const blurbs = community === 'baps' ? BAPS_BLURBS : JAIN_BLURBS;
  const rowBlurbs = community === 'baps' ? BAPS_BLURBS : JAIN_ROW_BLURBS;
  const intro = community === 'baps'
    ? 'So I can tailor future answers — which fits you?'
    : 'What dietary restriction do you usually follow?';
  const body = `${intro}

*${LABELS.strict}* — ${blurbs.strict}

*${LABELS.moderate}* — ${blurbs.moderate}

*${LABELS.flex}* — ${blurbs.flex}

Tap below to choose — or type *details* for the full breakdown.`;
  const rows = LEVELS.map(k => ({
    id: String(ORDINAL[k]),
    title: LABELS[k],
    description: rowBlurbs[k],
  }));
  return { body, buttonLabel: 'Choose your level', rows, fallbackText: getStrictnessQuestion(community) };
}

