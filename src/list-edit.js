// ============================================
// list-edit.js — is this message asking to change the user's ingredient list?
// (docs/SPEC_CHAT_REMOVE_INGREDIENT_2026-12-15.md §3). Pure: no I/O, no model.
//
// classify.js calls detectListEdit() and attaches the answer to its intent. It never
// changes the journey, so a message nobody acts on is answered exactly as before.
//
// Matching is generous on purpose: one item is only ever removed after the user taps
// Yes, so a wrong guess costs one tap. What must never slip through is the OPPOSITE
// meaning ("I don't eat onion", "eggless"), so the exclusions run first.
//
// To add a phrasing: add it to one of the lists below and one row in
// tests/list-edit.test.js.
// ============================================

import { MEMBERS } from './strictness.js';
import { CATEGORY_TEXT, EDITABLE } from './restrictions.js';

// Longer messages are not list edits, and this bounds the regex work.
export const MAX_EDIT_LENGTH = 200;

// ── Which ingredient ───────────────────────────────────────────────────────

// Names of each option: English plus common romanized Hindi / Gujarati. Lower case,
// hyphens as spaces. Simple plurals ("onions", "tomatoes") are handled by the matcher.
const ALIASES = {
  onion: ['onion', 'pyaz', 'pyaaz', 'pyaj', 'dungri', 'dungli', 'kanda'],
  garlic: ['garlic', 'lehsun', 'lahsun', 'lasun', 'lasan'],
  potato: ['potato', 'aloo', 'aaloo', 'alu', 'batata', 'bataka'],
  mushroom: ['mushroom', 'fungi', 'khumb'],
  honey: ['honey', 'shahad', 'shehad', 'madh'],
  eggs: ['egg', 'anda', 'ande', 'inda'],
  brinjal_figs: ['brinjal and fig', 'brinjal & fig', 'brinjal', 'eggplant', 'egg plant', 'aubergine', 'baingan', 'ringan', 'ringna', 'fig', 'anjeer', 'anjir'],
  yeast: ['yeast and fermented food', 'yeast & fermented food', 'yeast', 'fermented food', 'fermented'],
  sprouted_pulses: ['sprouted pulse', 'sprouted moong', 'sprouted bean', 'sprout', 'sprouted'],
  fresh_ginger_turmeric: ['fresh ginger and turmeric', 'fresh ginger & turmeric', 'ginger and turmeric', 'ginger & turmeric', 'fresh ginger', 'ginger root', 'ginger', 'fresh turmeric', 'turmeric root', 'fresh haldi', 'adrak', 'aadu'],
  carrot: ['carrot', 'gajar'],
  beetroot: ['beetroot', 'beet root', 'beet', 'chukandar'],
  radish: ['radish', 'mooli', 'muli'],
  turnip: ['turnip', 'shalgam', 'salgam'],
  yam: ['yam', 'suran', 'jimikand'],
  sweet_potato: ['sweet potato', 'shakarkand', 'shakkariya'],
  taro: ['taro', 'arbi', 'arvi', 'alvi'],
  leek: ['leek'],
  spring_onion: ['spring onion', 'green onion', 'scallion', 'hari pyaz', 'lili dungri'],
  lotus_root: ['lotus root', 'lotus stem', 'kamal kakdi', 'kamal kakadi'],
  water_chestnut: ['water chestnut', 'singhada', 'singoda'],
  dairy: ['dairy', 'milk product', 'dairy product'],
  leafy_veg: ['leafy vegetable', 'leafy veg', 'leafy green', 'green leafy vegetable'],
  multi_seed_fruit: ['multi seeded fruit', 'multi seed fruit', 'multi seeded', 'many seeded fruit'],
  unclear_source: ['unclear source ingredient', 'unclear source', 'unclear ingredient', 'natural flavor', 'natural flavour', 'vitamin d3', 'e number'],
  eating_after_sunset: ['eating after sunset', 'food after sunset', 'eat after sunset', 'eating after dark'],
  milk_with_pulses: ['milk mixed with pulse', 'milk with pulse', 'milk and pulse', 'milk & pulse', 'milk with dal', 'milk and dal', 'milk & dal', 'dal with milk', 'dwidal'],
};

// Some options stand for many foods. Naming one of those foods matches the option, and
// the question then says what else goes with it. The lists come from the catalog, so
// they cannot drift from what the bot flags; EXTRA_MEMBERS adds other words for them.
const listed = (s) => s.split(',').flatMap((p) => p.trim().split('/')).map((w) => w.trim().toLowerCase()).filter(Boolean);
const EXTRA_MEMBERS = {
  dairy: ['cheese', 'yogurt', 'yoghurt', 'dahi', 'doodh', 'dudh', 'makhan', 'chaas', 'buttermilk'],
  yeast: ['yeast extract', 'vinegar', 'soy sauce', 'soya sauce', 'pickle', 'achar', 'achaar', 'idli', 'dosa', 'idli batter', 'dosa batter'],
  eggs: ['egg white', 'egg yolk', 'egg powder', 'albumin', 'mayonnaise', 'mayo'],
  leafy_veg: ['coriander leaves', 'cilantro'],
  multi_seed_fruit: ['okra', 'bhindi', 'capsicum'],
};
const MEMBER_WORDS = {
  dairy: [...listed(CATEGORY_TEXT.dairy.match(/\((.*)\)/)[1]), ...EXTRA_MEMBERS.dairy],
  yeast: EXTRA_MEMBERS.yeast,
  eggs: EXTRA_MEMBERS.eggs,
  leafy_veg: [...listed(MEMBERS.leafy_veg), ...EXTRA_MEMBERS.leafy_veg],
  multi_seed_fruit: [...listed(MEMBERS.multi_seed_fruit), ...EXTRA_MEMBERS.multi_seed_fruit],
};

const LOCKED_WORDS = ['meat', 'fish', 'chicken', 'seafood', 'mutton', 'beef', 'pork', 'lamb', 'gelatin', 'gelatine', 'rennet', 'alcohol', 'wine', 'beer', 'non veg'];
const ROOTS = ['root vegetable', 'root veg', 'root', 'kandmool', 'kandmul', 'kand mool'];

// Words that only LOOK like an option. Removed before matching.
const RE_LOOKALIKE = new RegExp([
  '(?:almond|soy|soya|oat|coconut|rice|cashew|plant|plant based|vegan|nut) (?:milk|butter|cheese|curd|yogurt|yoghurt|cream)',
  '(?:peanut|cocoa|shea|apple) butter', 'ginger (?:ale|beer)', 'butter beans?', 'cream of tartar', 'brussels? sprouts?',
  '(?:dried|dry|ground) (?:ginger|turmeric|adrak)', '(?:ginger|turmeric|haldi|adrak) powder',
].map((p) => `\\b${p}\\b`).join('|'), 'g');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One table, longest phrase first, so "spring onion" wins over "onion" and "milk with
// pulses" over "milk".
const TABLE = [
  ...Object.entries(ALIASES).flatMap(([key, words]) => words.map((w) => ({ w, key }))),
  ...Object.entries(MEMBER_WORDS).flatMap(([key, words]) => words.map((w) => ({ w, key, member: w }))),
  ...LOCKED_WORDS.map((w) => ({ w, locked: true })),
  ...ROOTS.map((w) => ({ w, bulk: 'roots' })),
].sort((a, b) => b.w.length - a.w.length)
  .map((e) => ({ ...e, re: new RegExp(`(?<![a-z])${esc(e.w)}(?:e?s)?(?![a-z])`, 'g') }));

// -> { keys, member, bulk: false | 'roots' | 'all', locked }
export function matchRestrictionKeys(text) {
  let s = ` ${String(text ?? '').toLowerCase().replace(/[-‐–]/g, ' ').replace(/\s+/g, ' ')} `.replace(RE_LOOKALIKE, ' | ');
  const found = new Set();
  let member = null;
  let bulk = false;
  let locked = false;
  for (const e of TABLE) {
    if (!s.includes(e.w)) continue;
    const next = s.replace(e.re, ' | ');
    if (next === s) continue;
    s = next;
    if (e.locked) locked = true;
    else if (e.bulk) bulk = e.bulk;
    else {
      found.add(e.key);
      if (e.member) member = e.member;
    }
  }
  if (/\b(?:everything|anything|all of (?:it|them)|them all|whole list)\b/.test(s) || /^\s*all\s*$/.test(s)) bulk = 'all';
  const keys = EDITABLE.filter((k) => found.has(k)); // the order of the form
  return { keys, member: keys.length === 1 ? member : null, bulk, locked };
}

// ── What they are asking for ───────────────────────────────────────────────

function normalize(text) {
  return text.toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[-‐–]/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}'&,+\s]/gu, ' ')
    .replace(/\b(?:the|please|pls|plz|now|any ?more|thanks|thank you|right away|these days|from now on)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '');
}

const RE_GREET = /^(?:hi|hello|hey|namaste|jai jinendra)(?: samta)?\b[\s,]*/;
const RE_ASK_BOT = /^(?:can|could|would|will) you (?:kindly )?/;
const RE_WANT = /^(?:i want(?: you)? to|i would like(?: you)? to|i'd like(?: you)? to|i need(?: you)? to|i wanna|let's) /;

// "from my list", "on my avoid list", "my restrictions", "meri list se" …
const RE_LIST_REF = /\b(?:(?:from|on|off|in|to|of) )?(?:(?:my|meri|mari) )(?:(?:avoid|ingredient|food|dietary|diet) )?(?:list|profile|preferences?|restrictions?|settings)\b(?: (?:se|mathi|ma|me|mein))?/;

const RE_FREE_FROM = /\bfree\b|\b(?:egg|dairy|meat)less\b|\bwithout\b/;
const RE_LIMIT = /\b(?:only|sometimes|occasionally|rarely|except|unless|if|when|whenever|but|during|today|tonight|tomorrow|yesterday|last night|once)\b/;
const RE_RECIPE = /\b(?:recipe|instead|replace|substitute|swap|make (?:it|this|that)|order(?:ing)?)\b|\bfrom (?:this|that|it|them)\b|\b(?:from|in|into|to) (?:(?:this|that|a|an|my|your|these|any) )?(?:[a-z]+ )?(?:dish|curry|sauce|soup|food|meal|sabzi|salad|pizza|burger|sandwich|dal|gravy)\b/;
const RE_FAST = /\b(?:ekadashi|paryushan|upvas|ekasan|ekasana|biyasan|ayambil|fast|fasting|tithi|chaturmas|chomasu|chaumasi)\b/;
const RE_QUESTION = /^(?:can|is|are|am|should|may|do(?! not)|does|did|what|which|why|how|when|where|who|could|would|will|shall)\b|\b(?:is (?:this|that|it)|can i|should i|may i) \b/;
const RE_REMIND = /\bremind/;

// The list is this user's own: "my husband eats onion" says nothing about it.
const WHO = '(?:i|we|my family)';
const NOT = "(?:don't|dont|do not|no longer|never)";
const X = '(.+)';
const MISTAKE = '(?:by mistake|by accident|accidentally|mistakenly|wrongly)';

// [pattern, explicit]. explicit = it can only be about the list or the flagging.
const REMOVE = [
  [`^(?:unflag|untick|uncheck|unselect) ${X}$`, true],
  [`^(?:remove|delete|drop|clear|erase|cross off|cross out|take off|take out|get rid of|turn off|switch off) ${X}$`, false],
  [`^(?:take|cross) ${X} (?:off|out)\\b.*$`, false],
  [`^take ${X}$`, 'ref'], // "take onion off my list", once "off my list" is gone
  [`^(?:stop|quit) (?:flagging|avoiding|marking|warning (?:me )?(?:about|for|on)|alerting (?:me )?(?:about|for|on)) ${X}$`, true],
  [`^(?:don't|dont|do not|no longer) (?:flag|mark|warn me about|alert me about) ${X}$`, true],
  [`^no (?:more )?(.+?) (?:flag|warning|alert)s?\\b.*$`, true],
  [`^${WHO} ${NOT} (?:really )?(?:avoid|avoided|avoids) ${X}$`, true],
  [`^${WHO} ${NOT} need ${X}$`, 'ref'],
  [`^${WHO} (?:don't|dont|do not) mind ${X}$`, false],
  [`^${WHO} (?:(?:do|also|already|usually|actually) )*(?:can (?:also )?(?:eat|have)|eat|eats) ${X}$`, false],
  [`^(?:i'm|i am|im|we're|we are) (?:totally |perfectly )?(?:ok|okay|fine|good|cool|alright|comfortable) with ${X}$`, false],
  [`^${WHO}(?:'ve| have| has)? (?:started|begun) (?:eating|having) ${X}$`, false],
  [`^my [a-z]+ (?:said|says|told me|allowed|thinks)(?: that)? (?:i|we) can (?:eat|have) ${X}$`, false],
  [`^(?:i'm|i am|im|we're|we are) allowed (?:to (?:eat|have) )?${X}$`, false],
  [`^i (?:ticked|added|checked|selected|chose|marked|flagged) (.+?) ${MISTAKE}$`, true],
  [`^i ${MISTAKE} (?:ticked|added|checked|selected|chose|marked|flagged) ${X}$`, true],
  [`^(.+?) (?:was|were|is|got) (?:ticked|added|checked|selected|marked|flagged) ${MISTAKE}$`, true],
  [`^(.+?) (?:shouldn't|shouldnt|should not) be(?: flagged| there)?$`, 'ref'],
  [`^(.+?) (?:isn't|isnt|is not|aren't|are not) (?:something|one|a thing|things) (?:that )?(?:i|we) avoid$`, true],
  [`^(.+?) (?:isn't|isnt|is not|aren't|are not)$`, 'ref'],
  [`^(?:allow|permit) (?:me |us )?${X}$`, false],
  [`^let (?:me|us) (?:eat|have) ${X}$`, false],
  [`^(?:ok|okay) ((?:\\S+ ?){1,2})$`, false],
  [`^(.+?) (?:is|are) (?:ok|okay|fine|alright|allowed|good) (?:for|with|by) (?:me|us)$`, false],
  [`^(.+?) (?:ok|okay)$`, false],
  // romanized Hindi / Gujarati
  [`^(.+?) (?:ko )?(?:remove karo|remove kar do|hata do|hatao|hata dijiye|nikaal do|nikal do|nikaalo|nikalo|kadhi nakho|kadhi nakh)$`, false],
  [`^(?:(?:ab|have|hu|main|mai|hum) )*(.+?) (?:khata|khati|khate|khau|khaun)(?: (?:hu|hoon|hun|hai|hain|chhu|chu|chhe))$`, false],
];

const ADD = [
  [`^(?:start )?(?:flag|flagging|avoiding) ${X}$`, true],
  [`^(?:start )?(?:warn|warning) me about ${X}$`, true],
  [`^(?:add|put|include|tick|check) ${X}$`, 'ref'],
  [`^(?:${WHO} )?(?:(?:also|do|always|should|will) )*(?:avoid|avoids) ${X}$`, true],
  [`^(?:i'm|i am|we're|we are) (?:also )?avoiding ${X}$`, true],
  [`^${WHO} (?:${NOT}|can't|cant|cannot|can not|won't) (?:(?:really|usually|ever) )?(?:eat|eats) ${X}$`, false],
  [`^${WHO}(?:'ve| have| has)? (?:stopped|quit|given up|gave up) (?:eating |having )?${X}$`, false],
  [`^(?:(?:ab|have|hu|main|mai|hum) )*(.+?) (?:nahi|nahin|nathi|nai) (?:khata|khati|khate|khato|khau|khaun)\\b.*$`, false],
];
const compile = (rows) => rows.map(([p, explicit]) => ({ re: new RegExp(p), explicit }));
const REMOVE_RE = compile(REMOVE);
const ADD_RE = compile(ADD);

// "remove onion because my wife cooks it": the item is before the reason.
const cutReason = (x) => x.split(/\b(?:because|cause|cuz|since|as|so)\b/)[0];
// A "not" inside the item part turns the meaning round ("I eat no onion").
const RE_NEGATED_ITEM = /\b(?:no|not|never|zero|nothing|nahi|nahin|nathi|mat|don't|dont)\b/;

function run(patterns, s, hasRef) {
  for (const { re, explicit } of patterns) {
    const m = re.exec(s);
    if (!m) continue;
    if (explicit === 'ref' && !hasRef) continue;
    const item = cutReason(m[1]);
    if (RE_NEGATED_ITEM.test(item)) return null;
    return { item, explicit: hasRef || explicit === true };
  }
  return null;
}

// A list request typed in Hindi or Gujarati script. Ingredient names in these scripts
// are not matched yet, so this only notices "remove … list" and the user gets the form.
// *** DRAFT words: a native reader of each language must approve them (spec §10). ***
const RE_NATIVE_REMOVE = /हटा|निकाल|હટાવ|કાઢ|દૂર કર/;
const RE_NATIVE_LIST = /सूची|लिस्ट|યાદી|લિસ્ટ/;

// -> null | { action: 'remove' | 'add', keys, member, bulk, locked, explicit }
export function detectListEdit(message) {
  const raw = String(message ?? '').trim();
  if (!raw || raw.length > MAX_EDIT_LENGTH) return null;

  if (RE_NATIVE_REMOVE.test(raw) && RE_NATIVE_LIST.test(raw)) {
    return { action: 'remove', keys: [], member: null, bulk: false, locked: false, explicit: true };
  }

  let s = normalize(raw).replace(RE_GREET, '');
  const asksBot = RE_ASK_BOT.test(s);
  s = s.replace(RE_ASK_BOT, '').replace(RE_WANT, '');
  if (raw.includes('?') && !asksBot) return null;
  if (RE_QUESTION.test(s) || RE_FREE_FROM.test(s) || RE_LIMIT.test(s) || RE_FAST.test(s) || RE_REMIND.test(s)) return null;

  const hasRef = RE_LIST_REF.test(s);
  const body = s.replace(RE_LIST_REF, ' ').replace(/\s+/g, ' ').trim();

  // "clear my list", "remove all my restrictions": nothing left but the verb.
  // Not "my profile": deleting that is not about ingredients.
  if (/^(?:clear|empty|wipe|erase|delete|remove)(?: (?:all|everything|out|all of))?$/.test(body)
      && /\b(?:list|restrictions?|preferences?)\b/.test(s)) {
    return { action: 'remove', keys: [], member: null, bulk: 'all', locked: false, explicit: true };
  }
  if (RE_RECIPE.test(body)) return null;

  for (const [action, patterns] of [['remove', REMOVE_RE], ['add', ADD_RE]]) {
    const hit = run(patterns, body, hasRef);
    if (!hit) continue;
    const found = matchRestrictionKeys(hit.item);
    // "remove everything" with no mention of the list could be about anything.
    if (found.bulk === 'all' && !hit.explicit && /^(?:remove|delete|clear|drop|erase)\b/.test(body)) return null;
    // "stop warning me about sunset" is about sunset times or reminders, not an option.
    if (!found.keys.length && !found.bulk && /\bsun ?(?:set|rise)\b/.test(body)) return null;
    return { action, ...found, explicit: hit.explicit };
  }
  return null;
}
