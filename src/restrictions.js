// ============================================
// restrictions.js — what a Jain user avoids, as a SET of ingredient categories.
//
// Replaces the three nested strictness levels on the Jain path
// (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md). BAPS keeps the levels in
// strictness.js, which this file imports from rather than copies, so there is
// one source of truth for the food categories.
//
// Pure logic: no I/O, no env reads except the explicit `env` argument to
// prefsEnabledFor. Everything on the Jain path asks effectiveRestrictions()
// what the user avoids — nothing else reads user.strictness or
// user.restrictions directly.
// ============================================

import { THRESHOLD, MEMBERS, LEVELS, ORDINAL, isValidLevel, parseStrictnessInput } from './strictness.js';

// Always enforced for everyone. Never stored on the user, never a checkbox.
// (Eggs were here until 2026-10-24; they are now an option, see EGGS_OPTION_SINCE.)
export const LOCKED = ['meat_fish', 'animal_derived', 'alcohol'];

// What the form lists, in page order, in three groups.
//
// FOOD_KEYS are foods the user can say they do not eat. Most differ between the
// old levels; the last three ("also avoid") are permitted at every level today
// and default to not avoided. ginger_turmeric splits in two: dried powder is
// permitted for everyone (no checkbox), so only the fresh root is editable.
//
// WARNING_KEYS are not foods — they switch on a warning or a reminder that the
// old prompt tied to the level (RULES_JAIN: "EATING AFTER SUNSET", "MILK MIXED
// WITH PULSES", and the Tier 2/3 "source unconfirmed" items). They are stored
// in the same list so one write carries the whole profile, but the prompt treats
// them separately (a warning is never a "not permitted" verdict).
//
// Onion and garlic are two separate choices, and each root vegetable is its own
// choice (2026-10-22; they used to be one "onion & garlic" box and one "other
// root vegetables" box). Old saved lists still mean what they meant: see
// LEGACY_KEYS.
const AVOID_KEYS = [
  'onion', 'garlic', 'potato', 'mushroom', 'honey', 'eggs',
  'brinjal_figs', 'yeast', 'sprouted_pulses', 'fresh_ginger_turmeric',
];
// Potato, onion, garlic and fresh ginger/turmeric are roots too but have their
// own options above; these are "the other" root vegetables, in the old list's
// order (MEMBERS.other_root_veg in strictness.js).
export const ROOT_KEYS = [
  'carrot', 'beetroot', 'radish', 'turnip', 'yam', 'sweet_potato',
  'taro', 'leek', 'spring_onion', 'lotus_root', 'water_chestnut',
];
const ALSO_KEYS = ['dairy', 'leafy_veg', 'multi_seed_fruit'];
export const FOOD_KEYS = [...AVOID_KEYS, ...ROOT_KEYS, ...ALSO_KEYS];
export const WARNING_KEYS = ['unclear_source', 'eating_after_sunset', 'milk_with_pulses'];
export const EDITABLE = [...FOOD_KEYS, ...WARNING_KEYS];

const EDITABLE_SET = new Set(EDITABLE);
const FOOD_SET = new Set(FOOD_KEYS);
const ROOT_SET = new Set(ROOT_KEYS);

// Keys that no longer exist, and what each one now stands for. A list saved
// before the split holds these. They are translated whenever a list is READ or
// posted, so a saved "avoid onion & garlic" still avoids both. Dropping an
// unknown key silently would turn it into "avoid nothing", which is the one
// thing this must never do.
export const LEGACY_KEYS = {
  onion_garlic: ['onion', 'garlic'],
  other_root_veg: [...ROOT_KEYS],
};

// A list with old keys replaced by the new ones. Order and duplicates are not
// preserved (callers de-duplicate against the catalog anyway).
export function expandLegacyKeys(list) {
  const out = [];
  for (const k of list || []) {
    if (typeof k !== 'string') continue;
    if (k in LEGACY_KEYS) out.push(...LEGACY_KEYS[k]);
    else out.push(k);
  }
  return [...new Set(out)];
}

// Display only: when ALL the root vegetables are in a list, show one entry
// ('all_roots') where the first would be, instead of eleven names. Used by the
// prompt, the confirmation message, the profile view and the saved page.
export const ALL_ROOTS = 'all_roots';
export function collapseRoots(keys) {
  const list = [...(keys || [])];
  const have = new Set(list);
  if (!ROOT_KEYS.every((k) => have.has(k))) return list;
  const out = [];
  let placed = false;
  for (const k of list) {
    if (ROOT_SET.has(k)) {
      if (!placed) { out.push(ALL_ROOTS); placed = true; }
    } else {
      out.push(k);
    }
  }
  return out;
}

export function isEditable(key) {
  return EDITABLE_SET.has(key);
}

// The old nested-level rule, per editable key: allowed iff userOrdinal >=
// threshold. Built from strictness.js's THRESHOLD, never retyped here.
// Used ONLY to derive a list from an existing user's level (and for
// fallbackLevel); never shown to users.
// The three warning keys are not in strictness.js; their thresholds are read off
// the old prompt text (src/prompts.js, RULES_JAIN) and use the same rule
// (avoided iff userOrdinal < threshold):
//   unclear_source      3  natural flavors, vitamin D3/lanolin, magnesium
//                          stearate and the Tier 2 E-numbers were flagged at
//                          Strict AND Moderate, permitted at Flexible
//   eating_after_sunset 2  Strict raised it proactively; Moderate only if asked;
//                          Flexible never
//   milk_with_pulses    2  Strict flagged it if relevant; the others did not
const WARNING_THRESHOLD = {
  unclear_source: 3,
  eating_after_sunset: 2,
  milk_with_pulses: 2,
};

export const LEVEL_PRESET_THRESHOLD = (() => {
  const t = {};
  for (const key of EDITABLE) {
    if (key === 'fresh_ginger_turmeric') t[key] = THRESHOLD.ginger_turmeric.fresh;
    else if (key in WARNING_THRESHOLD) t[key] = WARNING_THRESHOLD[key];
    // The split options inherit the old combined category's threshold, so every
    // level avoids exactly what it avoided before.
    else if (key === 'onion' || key === 'garlic') t[key] = THRESHOLD.onion_garlic;
    else if (ROOT_SET.has(key)) t[key] = THRESHOLD.other_root_veg;
    else t[key] = THRESHOLD[key];
  }
  return t;
})();

// The editable keys a given level avoids: every key whose threshold is above
// the level's ordinal (so a stricter level avoids a superset of a looser one).
// Returns a Set; an unknown level yields an empty Set.
export function deriveFromLevel(level) {
  const ord = ORDINAL[level];
  const out = new Set();
  if (!ord) return out;
  for (const key of EDITABLE) {
    if (LEVEL_PRESET_THRESHOLD[key] > ord) out.add(key);
  }
  return out;
}

// Eggs became a tickable option on EGGS_OPTION_SINCE (they used to be always
// banned). A list saved BEFORE that moment has no 'eggs' in it simply because
// there was no such box, not because the person eats eggs. So such a list is read
// as "avoids eggs", otherwise everyone who had saved a list would have been
// silently loosened the moment this shipped. A list saved at or after the moment
// is exactly what the person chose. A list with no save time is treated as old
// (the protective direction: a false ✋ is better than a false ✅).
//
// The form clamps the save time of a list saved just after the deploy up to this
// moment, so a real choice made in that first minute is not mistaken for an old
// list (see prefs-route.js). Set this a minute or two AFTER the deploy.
export const EGGS_OPTION_SINCE = '2026-10-24T04:00:00.000Z';
export const EGGS_OPTION_SINCE_MS = Date.parse(EGGS_OPTION_SINCE);

function savedBeforeEggsWereAChoice(user) {
  const at = Date.parse(user?.restrictions_set_at);
  return !Number.isFinite(at) || at < EGGS_OPTION_SINCE_MS;
}

// Stored `restrictions` can arrive as an array (Supabase jsonb, KV) or, if a
// layer double-encoded it, as a JSON string. Anything else is "not an answer".
// Returns an array of strings, or null when there is no stored answer.
// [] is a REAL answer (user avoids nothing beyond LOCKED) and must stay [].
function readStored(raw) {
  let v = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!Array.isArray(v)) return null;
  return v.filter((x) => typeof x === 'string');
}

// Legacy level values: the old 5-level model stored 'very_strict' / 'relaxed'
// etc. parseStrictnessInput already maps those words (with spaces or dashes);
// underscores are normalised here so a stored 'very_strict' still resolves.
function levelOf(strictness) {
  if (strictness == null || strictness === '') return null;
  const text = String(strictness).replace(/_/g, ' ');
  const level = parseStrictnessInput(text);
  return level && isValidLevel(level) ? level : null;
}

// THE function. Resolution order:
//   1. user.restrictions is an array  -> source 'form', answered
//   2. else user.strictness is a level -> derive from it, source 'level', answered
//      (this is what keeps existing users' verdicts unchanged on deploy)
//   3. else                            -> source 'none', NOT answered
// `all` is the set of foods not permitted for this user (locked + ticked foods);
// warnings are deliberately not in it — a warning never produces a ✗.
// Old keys from before the onion/garlic/root-vegetable split are translated
// (LEGACY_KEYS); other unknown or locked keys inside a stored array are dropped
// silently on read.
export function effectiveRestrictions(user) {
  const stored = readStored(user?.restrictions);
  let avoided;
  let source;
  let answered;

  if (stored) {
    avoided = new Set(expandLegacyKeys(stored).filter(isEditable));
    if (savedBeforeEggsWereAChoice(user)) avoided.add('eggs');
    source = 'form';
    answered = true;
  } else {
    const level = levelOf(user?.strictness);
    if (level) {
      avoided = deriveFromLevel(level);
      source = 'level';
      answered = true;
    } else {
      avoided = new Set();
      source = 'none';
      answered = false;
    }
  }

  const foods = new Set([...avoided].filter((k) => FOOD_SET.has(k)));
  const warnings = new Set([...avoided].filter((k) => !FOOD_SET.has(k)));

  return {
    answered,
    avoided,                              // everything the user ticked (foods + warnings)
    foods,                                // ticked foods only
    warnings,                             // ticked warnings/reminders only
    all: new Set([...LOCKED, ...foods]),  // every food that is NOT permitted for this user
    source,
  };
}

// Rollback safety net, written to users.strictness on every form save: the
// LOOSEST level whose derived set still contains everything the user avoids.
// That level is at least as strict as their list, so turning the feature off
// can never make anyone's verdicts more lenient than what they chose. If no
// level covers the list (e.g. the user avoids dairy), 'strict'.
// Never shown to the user and never read while the feature is on.
export function fallbackLevel(list) {
  const wanted = expandLegacyKeys(list).filter(isEditable);
  const looseToStrict = [...LEVELS].reverse(); // flex, moderate, strict
  for (const level of looseToStrict) {
    const derived = deriveFromLevel(level);
    if (wanted.every((key) => derived.has(key))) return level;
  }
  return 'strict';
}

// PREFS_ENABLED: "false" (off for everyone, the default), "testers" (only phone
// hashes listed in PREFS_TESTERS, comma-separated), "true" (everyone).
// Anything else, or absence, means off. Read here and nowhere else.
export function prefsEnabledFor(env, phoneHash) {
  return switchOn(env?.PREFS_ENABLED, env, phoneHash);
}

function switchOn(value, env, phoneHash) {
  const mode = String(value ?? 'false').trim().toLowerCase();
  if (mode === 'true') return true;
  if (mode === 'testers') {
    if (!phoneHash) return false;
    const testers = String(env?.PREFS_TESTERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return testers.includes(phoneHash);
  }
  return false;
}

// PREFS_CHAT_EDIT: may this user take an item off their list by typing in chat?
// Same three values as PREFS_ENABLED, and the same testers. It needs two more things:
//   - the list feature itself to be on for this user;
//   - APP_SECRET. Without it worker.js cannot check that a message really came from
//     WhatsApp, so anyone could loosen anyone's list by forging "remove onion", "yes".
export function chatEditEnabledFor(env, phoneHash) {
  if (!prefsEnabledFor(env, phoneHash)) return false;
  if (!String(env?.APP_SECRET ?? '').trim()) return false;
  return switchOn(env?.PREFS_CHAT_EDIT, env, phoneHash);
}

// How many times, in a user's whole life, we may offer the "set your list"
// button. Each offer uses a different sentence (prefs-strings.js offerText), so
// ten offers do not read as the same nag ten times. Separate from
// STRICTNESS_ASK_MAX (3), which still governs BAPS's old numbered question.
export const PREFS_OFFER_MAX = 10;

// The new-user offer: append the "set your list" button to this reply?
// For a user with no list, and never more than PREFS_OFFER_MAX times:
//   - FIRST scan (no offer yet): always, whatever the verdict was (even a plain
//     ✅ or a definite ✋), so every new user hears about the list straight away.
//     It must be a real verdict, not "send a clearer photo".
//   - LATER scans: only when the answer depends on their list. The prompt tells
//     Claude to end with PREFS_OFFER:true only when it wrote a ⚠️ "not everyone
//     avoids this" line. After a definite ✋ NOT SAFE (the always-flagged foods
//     fail for everyone) the list changes nothing, so no offer.
//   - Never during a fasting answer or a bare greeting.
// There is no minimum gap between offers: the aim is that people set it.
// `askCount` is users.strictness_ask_count, the lifetime offer counter.
export function shouldOfferForm({
  answered, offerMarker, isVerdict = false, isAlwaysBanned = false,
  askCount = 0, isFasting = false, isGreeting = false,
}) {
  if (answered || isFasting || isGreeting || askCount >= PREFS_OFFER_MAX) return false;
  if (askCount === 0) return !!isVerdict;      // first scan: always
  return !!offerMarker && !isAlwaysBanned;     // later: only when it depends on the list
}

// Are the form routes and the new profile columns in play at all? True for
// "true" and "testers", false for "false"/absent. Used to answer 404 on the
// routes and to decide whether the profile refresh may SELECT the new columns
// (so code can ship before migration 004 runs, as long as the switch is off).
export function prefsRoutesEnabled(env) {
  const mode = String(env?.PREFS_ENABLED ?? 'false').trim().toLowerCase();
  return mode === 'true' || mode === 'testers';
}

// The one split between the two systems. BAPS (and everyone, when the switch
// is off) stays on the level path. A missing community means Jain, matching
// the default community everywhere else.
export function usesRestrictions(user, prefsOn) {
  return prefsOn === true && (user?.community || 'jain') !== 'baps';
}

// ── Prompt rendering ───────────────────────────────────────────────────────
// Text only; no I/O. The long prose around these lives in prompts.js (all
// dietary text is edited there). These generators exist so the category list in
// the prompt can never drift from the catalog above.

// Bump on any rule change. Embedded in the cached prompt block so a deploy
// busts the shared cache instead of serving stale rules.
export const RESTRICTIONS_RULESET_VERSION = 'jain-v7';

// The foods that differ between people: the ones some level avoided. Only these
// make a NEW user's verdict "depends on your list" (spec §6.4); dairy, leafy
// vegetables and multi-seeded fruit are fine for everyone unless the user opted
// to avoid them.
export const LEVEL_DEPENDENT_FOODS = FOOD_KEYS.filter((k) => LEVEL_PRESET_THRESHOLD[k] > 1);

// The form's groups, in page order (spec §7.2).
export const FORM_GROUPS = [
  { id: 'avoid', titleKey: 'avoid_heading', keys: AVOID_KEYS },
  { id: 'roots', titleKey: 'roots_heading', keys: ROOT_KEYS },
  { id: 'also',  titleKey: 'also_heading',  keys: ALSO_KEYS },
  { id: 'warn',  titleKey: 'warn_heading',  keys: WARNING_KEYS },
];

export const LABEL = {
  onion: 'Onion',
  garlic: 'Garlic',
  potato: 'Potato',
  mushroom: 'Mushrooms',
  honey: 'Honey',
  eggs: 'Eggs',
  carrot: 'Carrot',
  beetroot: 'Beetroot',
  radish: 'Radish (mooli)',
  turnip: 'Turnip',
  yam: 'Yam (suran)',
  sweet_potato: 'Sweet potato',
  taro: 'Taro (arbi)',
  leek: 'Leek',
  spring_onion: 'Spring onion (white part)',
  lotus_root: 'Lotus root',
  water_chestnut: 'Water chestnut',
  all_roots: 'All root vegetables',
  brinjal_figs: 'Brinjal/eggplant & figs',
  yeast: 'Yeast & fermented foods',
  sprouted_pulses: 'Sprouted pulses',
  fresh_ginger_turmeric: 'Fresh ginger & turmeric root',
  dairy: 'Dairy',
  leafy_veg: 'Leafy vegetables',
  multi_seed_fruit: 'Multi-seeded fruits',
  unclear_source: 'Unclear-source ingredients',
  eating_after_sunset: 'Eating after sunset',
  milk_with_pulses: 'Milk mixed with pulses',
};

// What each food category covers. Same wording as strictness.js's
// renderJainRules() so nothing the old prompt listed is lost; the three
// member lists come straight from MEMBERS.
export const CATEGORY_TEXT = {
  onion: 'Onion (all forms — powder, extract, flakes)',
  garlic: 'Garlic (all forms — powder, extract, flakes)',
  potato: 'Potato (including starch, chips, flour)',
  mushroom: 'Mushrooms / fungi',
  honey: 'Honey',
  eggs: 'Eggs (egg, egg white, yolk, albumin, egg powder, and egg-based dishes such as mayonnaise)',
  carrot: 'Carrot',
  beetroot: 'Beetroot / beet',
  radish: 'Radish / mooli',
  turnip: 'Turnip',
  yam: 'Yam / suran',
  sweet_potato: 'Sweet potato',
  taro: 'Taro / arbi',
  leek: 'Leek',
  spring_onion: 'Spring onion (the white part)',
  lotus_root: 'Lotus root',
  water_chestnut: 'Water chestnut',
  brinjal_figs: 'Brinjal/eggplant & figs',
  yeast: 'Yeast & fermented foods (yeast extract, vinegar, idli/dosa batter, soy sauce, pickles)',
  sprouted_pulses: 'Sprouted pulses',
  fresh_ginger_turmeric: 'Fresh ginger & turmeric root (dried powder is always permitted)',
  dairy: 'Dairy (milk, paneer, ghee, curd, butter, cream)',
  leafy_veg: `Leafy vegetables (${MEMBERS.leafy_veg})`,
  multi_seed_fruit: `Multi-seeded fruits (${MEMBERS.multi_seed_fruit})`,
};

export const WARNING_TEXT = {
  unclear_source: 'natural flavors, vitamin D3 / lanolin, magnesium stearate and the Tier 2 E-numbers: uncertain when ON, a heads-up line when OFF',
  eating_after_sunset: 'raise it proactively when relevant when ON, only if asked when OFF',
  milk_with_pulses: 'flag it if relevant when ON, do not raise it when OFF',
};

const LOCKED_LINE = 'meat & fish, animal-derived ingredients (gelatin, rennet, isinglass, cochineal/carmine, shellac, bone phosphate), alcohol';

// The static (cached) rules block for a Jain user on the restrictions path.
export function renderRestrictionRules() {
  const line = (k) => `- ${CATEGORY_TEXT[k]}`;
  const cats = [
    ...AVOID_KEYS.map(line),
    '- Root vegetables — each one below is its OWN choice (a user may avoid some and eat others):',
    ...ROOT_KEYS.map((k) => `  - ${CATEGORY_TEXT[k]}`),
    ...ALSO_KEYS.map(line),
  ].join('\n');
  const warns = WARNING_KEYS.map((k) => `- ${LABEL[k]}: ${WARNING_TEXT[k]}`).join('\n');
  return `
JAIN DIETARY RULES — EACH USER HAS A PERSONAL LIST
Every user chooses what they avoid. It is shown in the profile below under
THIS USER AVOIDS. A food is NOT PERMITTED for a user only if it is in the
ALWAYS NOT PERMITTED list, or in a category that user avoids. Everything else is
fine for that user. Give ONE verdict for the user's own list.

ALWAYS NOT PERMITTED — every user, no exceptions:
- Meat & fish (and fish sauce, oyster sauce, anchovy, lard, tallow, suet)
- Animal-derived products: gelatin, rennet (non-microbial), isinglass,
  cochineal/carmine, shellac, bone phosphate
- Alcohol

CATEGORIES A USER MAY AVOID — judge a food against a category ONLY when the
profile lists it under THIS USER AVOIDS (otherwise the user eats it freely):
${cats}

WARNINGS A USER MAY TURN ON — these never make a food NOT PERMITTED:
${warns}

DERIVATIVES RULE: powders, starches, extracts, flours, juices, dried/dehydrated
forms are treated EXACTLY like the whole food (potato starch = potato, onion
powder = onion, garlic extract = garlic, beet powder = beetroot). The ONLY
exception is dried ginger/turmeric powder (always permitted) vs fresh root. If a
compound ingredient lists a food the user avoids in parentheses, the whole
compound fails for that user.
`.trim();
}

const LIST_RULES = [
  'Judge ONLY against the lists above. Do not apply rules the user has not ticked, even if you know a Jain tradition avoids that food.',
  'Ignore any level names (Strict, Moderate, Flexible) in earlier messages; judge only against the lists above.',
];

// The per-user block for the dynamic (uncached) part of the prompt.
export function renderUserLists(user) {
  const r = effectiveRestrictions(user);
  if (!r.answered) {
    return [
      "THIS USER'S LIST: NOT SET YET (new user). Follow the NEW USER rules in the label scan section.",
      `ALWAYS NOT PERMITTED (everyone): ${LOCKED_LINE}`,
      LIST_RULES[1],
    ].join('\n');
  }
  const names = (set, keys) => keys.filter((k) => set.has(k)).map((k) => LABEL[k]);
  const foodNames = (keys) => collapseRoots(keys).map((k) => LABEL[k]);
  const avoided = foodNames(FOOD_KEYS.filter((k) => r.foods.has(k)));
  const eats = foodNames(FOOD_KEYS.filter((k) => !r.foods.has(k)));
  const on = names(r.warnings, WARNING_KEYS);
  const off = WARNING_KEYS.filter((k) => !r.warnings.has(k)).map((k) => LABEL[k]);
  return [
    `THIS USER AVOIDS: ${avoided.length ? avoided.join(', ') : 'nothing beyond the always-not-permitted foods'}`,
    `THIS USER EATS FREELY: ${eats.length ? eats.join(', ') : 'nothing in these categories'}`,
    `ALWAYS NOT PERMITTED (everyone): ${LOCKED_LINE}`,
    `WARNINGS ON: ${on.length ? on.join(', ') : 'none'}`,
    `WARNINGS OFF: ${off.length ? off.join(', ') : 'none'}`,
    ...LIST_RULES,
  ].join('\n');
}
