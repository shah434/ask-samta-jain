// ============================================
// prefs-strings.js — every user-facing word of the preferences feature, in
// English, Hindi and Gujarati (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §7.7).
//
// STR[lang][key]; t() falls back to English PER KEY, so a missing translation
// never shows a blank. The page, the WhatsApp button, the confirmation and the
// profile view all read from here.
//
// *** The Hindi and Gujarati text is a DRAFT. A native reader of each language
// must approve it before launch (spec §10 step 7a): wording on dietary and
// religious rules is not something to ship unchecked. ***
//
// Style notes for reviewers:
//  - Phrasing avoids gendered first-person verb forms (no "करूँगा/करूँगी",
//    "કરીશ") so it reads correctly whoever "Samta" is taken to be.
//  - On the page, Hindi and Gujarati food names also show the English name in
//    brackets, because the packaging being checked is in English.
//  - The words "change my preferences" stay in English inside the Hindi and
//    Gujarati messages: that is the phrase the bot recognises when typed.
//  - Examples of foods (carrot, beetroot, paneer, ghee …) are shown in English,
//    as they appear on labels.
// ============================================

import { MEMBERS } from './strictness.js';
import { FOOD_KEYS, WARNING_KEYS } from './restrictions.js';

export const LANGS = ['en', 'hi', 'gu'];
export const LANG_NAMES = { en: 'English', hi: 'हिन्दी', gu: 'ગુજરાતી' };

export function normalizeLang(lang) {
  return LANGS.includes(lang) ? lang : 'en';
}

// Food names as they appear on a label, shown in brackets next to hi/gu names.
export const EN_NAME = {
  onion_garlic: 'onion & garlic',
  potato: 'potato',
  mushroom: 'mushrooms',
  honey: 'honey',
  other_root_veg: 'other root vegetables',
  brinjal_figs: 'brinjal & figs',
  yeast: 'yeast & fermented foods',
  sprouted_pulses: 'sprouted pulses',
  fresh_ginger_turmeric: 'fresh ginger & turmeric',
  dairy: 'dairy',
  leafy_veg: 'leafy vegetables',
  multi_seed_fruit: 'multi-seeded fruits',
  unclear_source: 'unclear-source ingredients',
  eating_after_sunset: 'eating after sunset',
  milk_with_pulses: 'milk mixed with pulses',
};

// Small grey examples under a checkbox. English in every language.
export const EXAMPLES = {
  onion_garlic: 'all forms: powder, extract, flakes',
  potato: 'including starch, chips, flour',
  other_root_veg: MEMBERS.other_root_veg,
  yeast: 'yeast extract, vinegar, idli/dosa batter, soy sauce, pickles',
  fresh_ginger_turmeric: 'dried powder is always fine',
  dairy: 'milk, paneer, ghee, curd, butter, cream',
  leafy_veg: MEMBERS.leafy_veg,
  multi_seed_fruit: MEMBERS.multi_seed_fruit,
};

export const STR = {
  en: {
    // ── the page ──
    page_title: 'Your list',
    page_intro: "Tick what you avoid. I'll check every label and dish against this.",
    lang_aria: 'Language',
    locked_heading: 'Always flagged, for everyone',
    locked_body: 'Meat & fish, eggs, alcohol, and animal-made ingredients like gelatin and rennet.',
    avoid_heading: 'Tick what you avoid',
    also_heading: 'Also avoid (optional)',
    warn_heading: 'Warnings and reminders',
    save: 'Save',
    saving: 'Saving…',
    saved_heading: 'Saved.',
    saved_body: "Head back to WhatsApp. I've sent you a summary.",
    saved_body_nomsg: 'Your list is updated. Send Samta any message to carry on.',
    back_to_whatsapp: 'Back to WhatsApp',
    save_failed: "That didn't save. Your link still works. Please tap Save again.",
    dead_heading: "This link isn't active any more.",
    dead_body: "Tap below and I'll send you a new one in WhatsApp.",
    dead_button: 'Get a new link',
    // ── food names ──
    cat_onion_garlic: 'Onion & garlic',
    cat_potato: 'Potato',
    cat_mushroom: 'Mushrooms',
    cat_honey: 'Honey',
    cat_other_root_veg: 'Other root vegetables',
    cat_brinjal_figs: 'Brinjal/eggplant & figs',
    cat_yeast: 'Yeast & fermented foods',
    cat_sprouted_pulses: 'Sprouted pulses',
    cat_fresh_ginger_turmeric: 'Fresh ginger & turmeric root',
    cat_dairy: 'Dairy',
    cat_leafy_veg: 'Leafy vegetables',
    cat_multi_seed_fruit: 'Multi-seeded fruits',
    cat_unclear_source: 'Unclear-source ingredients',
    cat_eating_after_sunset: 'Eating after sunset',
    cat_milk_with_pulses: 'Milk mixed with pulses',
    // ── warning rows (a sentence + one line of detail) ──
    warn_unclear_source: "Warn me when an ingredient's source is unclear",
    hint_unclear_source: 'Natural flavors, vitamin D3, some E-numbers',
    warn_eating_after_sunset: 'Remind me about eating after sunset',
    hint_eating_after_sunset: "I'll mention it when it matters",
    warn_milk_with_pulses: 'Flag milk mixed with pulses',
    hint_milk_with_pulses: "I'll mention it when it matters",
    // ── WhatsApp ──
    offer_body: "Tell me what you avoid and I'll remember it for every check 🙏🏾",
    offer_button: 'Set my list',
    change_body: 'Tap below to change what I flag for you.',
    change_button: 'Change my list',
    levels_reply: "I don't use levels any more. You choose exactly what to avoid 🙏🏾 Here's what I flag for you now:",
    levels_reply_unset: "I don't use levels any more. You choose exactly what to avoid 🙏🏾",
    link_unavailable: "I couldn't make your link just now. Please try again in a moment 🙏🏾",
    profile_title: "Here's what I flag for you 🙏🏾",
    profile_always_heading: 'Always flagged, for everyone:',
    profile_always: 'meat & fish, eggs, alcohol, animal-made ingredients (gelatin, rennet…)',
    profile_also_heading: 'You also avoid:',
    profile_none: 'nothing else',
    profile_warn_heading: 'Warnings on:',
    profile_updated: 'Updated {date}',
    profile_city: 'City: {city}',
    profile_city_unset: 'not set',
    profile_unset: "You haven't set your list yet 📋\n\nTap below and I'll remember it for every check.",
    profile_derived_note: 'Set earlier. Tap below to adjust.',
    conf_saved: 'Saved 🙏🏾',
    conf_flag: "I'll flag: {list}.",
    conf_flag_none: "I won't flag anything beyond the always-flagged foods.",
    conf_noflag: "I won't flag: {list}.",
    conf_warn_on: 'Warnings on: {list}.',
    conf_stopped: 'You stopped flagging: {list}.',
    conf_footer: 'Not right? Reply *change my preferences*.',
  },

  hi: {
    page_title: 'आपकी सूची',
    page_intro: 'जो चीज़ें आप नहीं खाते, उन पर निशान लगाएँ। हर लेबल और व्यंजन की जाँच इसी के आधार पर होगी।',
    lang_aria: 'भाषा',
    locked_heading: 'सभी के लिए हमेशा चिह्नित',
    locked_body: 'मांस और मछली, अंडे, शराब, और जिलेटिन व रेनेट जैसी पशु-स्रोत की सामग्री।',
    avoid_heading: 'जो आप नहीं खाते, उन पर निशान लगाएँ',
    also_heading: 'इन्हें भी टालें (वैकल्पिक)',
    warn_heading: 'चेतावनी और याद दिलाना',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है…',
    saved_heading: 'सहेज लिया गया।',
    saved_body: 'WhatsApp पर लौटें। आपको सारांश भेज दिया गया है।',
    saved_body_nomsg: 'आपकी सूची अपडेट हो गई। आगे बढ़ने के लिए Samta को कोई भी संदेश भेजें।',
    back_to_whatsapp: 'WhatsApp पर लौटें',
    save_failed: 'सहेजा नहीं जा सका। आपका लिंक अभी चालू है। कृपया फिर से ‘सहेजें’ दबाएँ।',
    dead_heading: 'यह लिंक अब चालू नहीं है।',
    dead_body: 'नीचे दबाएँ, WhatsApp में आपको नया लिंक मिल जाएगा।',
    dead_button: 'नया लिंक पाएँ',
    cat_onion_garlic: 'प्याज़ और लहसुन',
    cat_potato: 'आलू',
    cat_mushroom: 'मशरूम',
    cat_honey: 'शहद',
    cat_other_root_veg: 'अन्य जड़ वाली सब्ज़ियाँ',
    cat_brinjal_figs: 'बैंगन और अंजीर',
    cat_yeast: 'खमीर और किण्वित (फ़र्मेंटेड) खाद्य',
    cat_sprouted_pulses: 'अंकुरित दालें',
    cat_fresh_ginger_turmeric: 'ताज़ा अदरक और हल्दी',
    cat_dairy: 'डेयरी (दूध-दही आदि)',
    cat_leafy_veg: 'पत्तेदार सब्ज़ियाँ',
    cat_multi_seed_fruit: 'बहुत बीज वाले फल',
    cat_unclear_source: 'अस्पष्ट स्रोत वाली सामग्री',
    cat_eating_after_sunset: 'सूर्यास्त के बाद खाना',
    cat_milk_with_pulses: 'दूध के साथ दाल (द्विदल)',
    warn_unclear_source: 'जब किसी सामग्री का स्रोत अस्पष्ट हो, तब चेतावनी दें',
    hint_unclear_source: 'नैचुरल फ़्लेवर, विटामिन D3, कुछ E-नंबर',
    warn_eating_after_sunset: 'सूर्यास्त के बाद खाने की याद दिलाएँ',
    hint_eating_after_sunset: 'ज़रूरत पड़ने पर बताया जाएगा',
    warn_milk_with_pulses: 'दूध के साथ दाल (द्विदल) पर चेतावनी दें',
    hint_milk_with_pulses: 'ज़रूरत पड़ने पर बताया जाएगा',
    offer_body: 'आप क्या नहीं खाते, यह बता दें। फिर हर जाँच में इसका ध्यान रखा जाएगा 🙏🏾',
    offer_button: 'मेरी सूची बनाएँ',
    change_body: 'जो चिह्नित होना चाहिए उसे बदलने के लिए नीचे दबाएँ।',
    change_button: 'सूची बदलें',
    levels_reply: 'अब स्तर नहीं होते। आप ख़ुद चुनते हैं कि क्या नहीं खाना 🙏🏾 अभी आपके लिए यह चिह्नित है:',
    levels_reply_unset: 'अब स्तर नहीं होते। आप ख़ुद चुनते हैं कि क्या नहीं खाना 🙏🏾',
    link_unavailable: 'अभी आपका लिंक नहीं बन सका। कृपया थोड़ी देर में फिर कोशिश करें 🙏🏾',
    profile_title: 'आपके लिए यह चिह्नित है 🙏🏾',
    profile_always_heading: 'सभी के लिए हमेशा चिह्नित:',
    profile_always: 'मांस और मछली, अंडे, शराब, पशु-स्रोत की सामग्री (जिलेटिन, रेनेट…)',
    profile_also_heading: 'आप इन्हें भी टालते हैं:',
    profile_none: 'और कुछ नहीं',
    profile_warn_heading: 'चालू चेतावनियाँ:',
    profile_updated: 'अपडेट: {date}',
    profile_city: 'शहर: {city}',
    profile_city_unset: 'तय नहीं',
    profile_unset: 'आपकी सूची अभी तय नहीं है 📋\n\nनीचे दबाएँ, हर जाँच में इसका ध्यान रखा जाएगा।',
    profile_derived_note: 'पहले चुनी गई थी। बदलने के लिए नीचे दबाएँ।',
    conf_saved: 'सहेज लिया 🙏🏾',
    conf_flag: 'चिह्नित किया जाएगा: {list}।',
    conf_flag_none: 'हमेशा चिह्नित वस्तुओं के अलावा कुछ और चिह्नित नहीं किया जाएगा।',
    conf_noflag: 'चिह्नित नहीं किया जाएगा: {list}।',
    conf_warn_on: 'चालू चेतावनियाँ: {list}।',
    conf_stopped: 'अब चिह्नित नहीं: {list}।',
    conf_footer: 'ठीक नहीं? *change my preferences* भेजें।',
  },

  gu: {
    page_title: 'તમારી યાદી',
    page_intro: 'જે વસ્તુઓ તમે ખાતા નથી તેના પર નિશાન કરો. દરેક લેબલ અને વાનગીની તપાસ આના આધારે થશે.',
    lang_aria: 'ભાષા',
    locked_heading: 'બધા માટે હંમેશાં ચિહ્નિત',
    locked_body: 'માંસ અને માછલી, ઈંડાં, દારૂ, અને જિલેટિન-રેનેટ જેવી પ્રાણીજ સામગ્રી.',
    avoid_heading: 'જે ખાતા નથી તેના પર નિશાન કરો',
    also_heading: 'આ પણ ટાળો (વૈકલ્પિક)',
    warn_heading: 'ચેતવણી અને યાદ અપાવવું',
    save: 'સાચવો',
    saving: 'સાચવી રહ્યા છીએ…',
    saved_heading: 'સાચવી લીધું.',
    saved_body: 'WhatsApp પર પાછા જાઓ. તમને સારાંશ મોકલી દીધો છે.',
    saved_body_nomsg: 'તમારી યાદી અપડેટ થઈ ગઈ. આગળ વધવા Samta ને કોઈ પણ સંદેશ મોકલો.',
    back_to_whatsapp: 'WhatsApp પર પાછા જાઓ',
    save_failed: 'સાચવી શકાયું નહીં. તમારી લિંક હજી ચાલુ છે. કૃપા કરીને ફરી ‘સાચવો’ દબાવો.',
    dead_heading: 'આ લિંક હવે ચાલુ નથી.',
    dead_body: 'નીચે દબાવો, WhatsApp માં તમને નવી લિંક મળી જશે.',
    dead_button: 'નવી લિંક મેળવો',
    cat_onion_garlic: 'ડુંગળી અને લસણ',
    cat_potato: 'બટાકા',
    cat_mushroom: 'મશરૂમ',
    cat_honey: 'મધ',
    cat_other_root_veg: 'અન્ય કંદમૂળ',
    cat_brinjal_figs: 'રીંગણ અને અંજીર',
    cat_yeast: 'ખમીર અને આથાવાળા ખોરાક',
    cat_sprouted_pulses: 'ફણગાવેલા કઠોળ',
    cat_fresh_ginger_turmeric: 'તાજું આદું અને હળદર',
    cat_dairy: 'ડેરી (દૂધ, દહીં વગેરે)',
    cat_leafy_veg: 'પાંદડાવાળા શાક',
    cat_multi_seed_fruit: 'ઘણા બીજવાળા ફળ',
    cat_unclear_source: 'અસ્પષ્ટ સ્ત્રોતવાળી સામગ્રી',
    cat_eating_after_sunset: 'સૂર્યાસ્ત પછી ખાવું',
    cat_milk_with_pulses: 'દૂધ સાથે કઠોળ (દ્વિદળ)',
    warn_unclear_source: 'કોઈ સામગ્રીનો સ્ત્રોત અસ્પષ્ટ હોય ત્યારે ચેતવણી આપો',
    hint_unclear_source: 'નેચરલ ફ્લેવર, વિટામિન D3, કેટલાક E-નંબર',
    warn_eating_after_sunset: 'સૂર્યાસ્ત પછી ખાવા વિશે યાદ અપાવો',
    hint_eating_after_sunset: 'જરૂર પડે ત્યારે જણાવવામાં આવશે',
    warn_milk_with_pulses: 'દૂધ સાથે કઠોળ (દ્વિદળ) વિશે ચેતવણી આપો',
    hint_milk_with_pulses: 'જરૂર પડે ત્યારે જણાવવામાં આવશે',
    offer_body: 'તમે શું ખાતા નથી તે જણાવો. પછી દરેક તપાસમાં તેનું ધ્યાન રખાશે 🙏🏾',
    offer_button: 'મારી યાદી બનાવો',
    change_body: 'જે ચિહ્નિત થવું જોઈએ તે બદલવા નીચે દબાવો.',
    change_button: 'યાદી બદલો',
    levels_reply: 'હવે સ્તર નથી. તમે જાતે પસંદ કરો છો કે શું ન ખાવું 🙏🏾 હાલમાં તમારા માટે આ ચિહ્નિત છે:',
    levels_reply_unset: 'હવે સ્તર નથી. તમે જાતે પસંદ કરો છો કે શું ન ખાવું 🙏🏾',
    link_unavailable: 'હમણાં તમારી લિંક બની શકી નહીં. કૃપા કરીને થોડી વારમાં ફરી પ્રયાસ કરો 🙏🏾',
    profile_title: 'તમારા માટે આ ચિહ્નિત છે 🙏🏾',
    profile_always_heading: 'બધા માટે હંમેશાં ચિહ્નિત:',
    profile_always: 'માંસ અને માછલી, ઈંડાં, દારૂ, પ્રાણીજ સામગ્રી (જિલેટિન, રેનેટ…)',
    profile_also_heading: 'તમે આ પણ ટાળો છો:',
    profile_none: 'બીજું કંઈ નહીં',
    profile_warn_heading: 'ચાલુ ચેતવણીઓ:',
    profile_updated: 'અપડેટ: {date}',
    profile_city: 'શહેર: {city}',
    profile_city_unset: 'નક્કી નથી',
    profile_unset: 'તમારી યાદી હજી નક્કી નથી 📋\n\nનીચે દબાવો, દરેક તપાસમાં તેનું ધ્યાન રખાશે.',
    profile_derived_note: 'અગાઉ પસંદ કરેલી છે. બદલવા નીચે દબાવો.',
    conf_saved: 'સાચવી લીધું 🙏🏾',
    conf_flag: 'ચિહ્નિત થશે: {list}.',
    conf_flag_none: 'હંમેશાં ચિહ્નિત વસ્તુઓ સિવાય બીજું કંઈ ચિહ્નિત થશે નહીં.',
    conf_noflag: 'ચિહ્નિત નહીં થાય: {list}.',
    conf_warn_on: 'ચાલુ ચેતવણીઓ: {list}.',
    conf_stopped: 'હવે ચિહ્નિત નથી: {list}.',
    conf_footer: 'બરાબર નથી? *change my preferences* મોકલો.',
  },
};

// t('hi', 'profile_updated', { date: 'Oct 18' }). Falls back to English per
// key; unknown key → ''.
export function t(lang, key, vars) {
  const l = normalizeLang(lang);
  let s = STR[l][key];
  if (s == null) s = STR.en[key];
  if (s == null) return '';
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

// A food or warning name for messages ("Onion & garlic").
export function label(lang, key) {
  return t(lang, `cat_${key}`);
}

// Same name for the PAGE: Hindi and Gujarati also show the English label name in
// brackets so it can be matched against the packaging.
export function pageLabel(lang, key) {
  const l = normalizeLang(lang);
  const name = label(l, key);
  return l === 'en' ? name : `${name} (${EN_NAME[key]})`;
}

// "Onion & garlic, Potato" in the user's language.
export function formatList(lang, keys) {
  return keys.map((k) => label(lang, k)).join(', ');
}

// Everything the page needs in every language, so switching language is instant
// and needs no round trip. Plain strings only.
export function buildPageI18n() {
  const out = {};
  const pageKeys = [
    'page_title', 'page_intro', 'lang_aria', 'locked_heading', 'locked_body',
    'avoid_heading', 'also_heading', 'warn_heading', 'save', 'saving',
    'saved_heading', 'saved_body', 'saved_body_nomsg', 'back_to_whatsapp',
    'save_failed', 'dead_heading', 'dead_body', 'dead_button',
  ];
  for (const lang of LANGS) {
    const d = {};
    for (const k of pageKeys) d[k] = t(lang, k);
    for (const k of FOOD_KEYS) d[`cat_${k}`] = pageLabel(lang, k);
    for (const k of WARNING_KEYS) {
      d[`warn_${k}`] = t(lang, `warn_${k}`);
      d[`hint_${k}`] = t(lang, `hint_${k}`);
    }
    out[lang] = d;
  }
  return out;
}
