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

export function getStrictnessQuestion(community) {
  // BAPS keeps its own 3-level scale.
  if (community === 'baps') {
    return `So I can tailor future answers — which fits you?
1 — Strict (no onion/garlic in any form)
2 — Moderate (core rules, flexible on edge cases)
3 — Flexible (basic vegetarian rules)

Type *details* to see what's allowed at each level before choosing.`;
  }
  const blurbs = {
    strict:   'no onion, garlic, or potato — dairy and most veg ok',
    moderate: 'no onion, garlic, or potato — other roots, ginger & fermented foods are fine',
    flex:     'full veg — onion, garlic & potato ok; no meat, fish, eggs, or animal-derived',
  };
  const lines = LEVELS
    .map((k) => `${ORDINAL[k]} — ${LABELS[k]} (${blurbs[k]})`)
    .join('\n');
  return `What dietary restriction do you usually follow?
${lines}

Type *details* to see what's included at each level before choosing.`;
}

