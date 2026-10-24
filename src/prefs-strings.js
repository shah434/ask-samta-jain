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
import { FOOD_KEYS, WARNING_KEYS, ALL_ROOTS, collapseRoots } from './restrictions.js';

export const LANGS = ['en', 'hi', 'gu'];
export const LANG_NAMES = { en: 'English', hi: 'हिन्दी', gu: 'ગુજરાતી' };

export function normalizeLang(lang) {
  return LANGS.includes(lang) ? lang : 'en';
}

// Food names as they appear on a label, shown in brackets next to hi/gu names.
export const EN_NAME = {
  onion: 'onion',
  garlic: 'garlic',
  potato: 'potato',
  mushroom: 'mushrooms',
  honey: 'honey',
  eggs: 'eggs',
  carrot: 'carrot',
  beetroot: 'beetroot',
  radish: 'radish',
  turnip: 'turnip',
  yam: 'yam',
  sweet_potato: 'sweet potato',
  taro: 'taro',
  leek: 'leek',
  spring_onion: 'spring onion',
  lotus_root: 'lotus root',
  water_chestnut: 'water chestnut',
  all_roots: 'all root vegetables',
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
  eggs: 'including egg white, yolk, powder, mayonnaise',
  onion: 'all forms: powder, extract, flakes',
  garlic: 'all forms: powder, extract, flakes',
  potato: 'including starch, chips, flour',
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
    locked_body: 'Meat & fish, alcohol, and animal-made ingredients like gelatin and rennet.',
    avoid_heading: 'Tick what you avoid',
    roots_heading: 'Root vegetables',
    roots_hint: 'Tick each one you avoid, or tick them all.',
    tick_all: 'Tick all',
    clear_all: 'Clear all',
    also_heading: 'Also avoid (optional)',
    warn_heading: 'Warnings and reminders',
    save: 'Save',
    saving: 'Saving…',
    saved_heading: 'Saved.',
    saved_body: "Head back to WhatsApp. I've sent you a summary.",
    saved_body_nomsg: 'Your list is updated. Send Samta any message to carry on.',
    saved_added: 'Now flagging: {list}',
    saved_removed: 'Stopped flagging: {list}',
    saved_nochange: 'No changes to your list.',
    back_to_whatsapp: 'Back to WhatsApp',
    save_failed: "That didn't save. Your link still works. Please tap Save again.",
    dead_heading: "This link isn't active any more.",
    dead_body: "Tap below and I'll send you a new one in WhatsApp.",
    dead_button: 'Get a new link',
    // ── food names ──
    cat_onion: 'Onion',
    cat_garlic: 'Garlic',
    cat_potato: 'Potato',
    cat_mushroom: 'Mushrooms',
    cat_honey: 'Honey',
    cat_eggs: 'Eggs',
    cat_carrot: 'Carrot',
    cat_beetroot: 'Beetroot',
    cat_radish: 'Radish (mooli)',
    cat_turnip: 'Turnip',
    cat_yam: 'Yam (suran)',
    cat_sweet_potato: 'Sweet potato',
    cat_taro: 'Taro (arbi)',
    cat_leek: 'Leek',
    cat_spring_onion: 'Spring onion (white part)',
    cat_lotus_root: 'Lotus root',
    cat_water_chestnut: 'Water chestnut',
    cat_all_roots: 'All root vegetables',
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
    // Ten different sentences, one per offer, so the user never reads the same one
    // twice (offerText picks by how many offers they have had).
    offer_1: "Tell me what you avoid and I'll remember it for every check 🙏🏾",
    offer_2: "Want straighter answers? Set what you avoid once and I'll use it every time.",
    offer_3: "A quick list of what you avoid, and I'll stop guessing 🙏🏾",
    offer_4: "Some foods depend on your family's rules. Tell me yours and I'll check against them.",
    offer_5: "It takes about a minute: choose what you avoid, and every label check gets personal.",
    offer_6: "I can only be exact if I know what you avoid. Set it here whenever you like.",
    offer_7: "Onion, garlic, roots, honey: tell me which ones you skip, and I'll flag only those.",
    offer_8: "Make my answers fit you: pick what you avoid, just once.",
    offer_9: "Still getting the general answer? Your own list makes every check sharper 🙏🏾",
    offer_10: "Last gentle reminder from me: set what you avoid and I'll keep it for you.",
    offer_button: 'Set my list',
    change_body: 'Tap below to change what I flag for you.',
    change_button: 'Change my list',
    levels_reply: "I don't use levels any more. You choose exactly what to avoid 🙏🏾 Here's what I flag for you now:",
    levels_reply_unset: "I don't use levels any more. You choose exactly what to avoid 🙏🏾",
    link_unavailable: "I couldn't make your link just now. Please try again in a moment 🙏🏾",
    profile_title: "Here's what I flag for you 🙏🏾",
    profile_always_heading: 'Always flagged, for everyone:',
    profile_always: 'meat & fish, alcohol, animal-made ingredients (gelatin, rennet…)',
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
    conf_added: 'Newly flagged: {list}.',
    conf_warn_on: 'Warnings on: {list}.',
    conf_stopped: 'You stopped flagging: {list}.',
    conf_footer: 'Not right? Reply *change my preferences*.',
  },

  hi: {
    page_title: 'आपकी सूची',
    page_intro: 'जो चीज़ें आप नहीं खाते, उन पर निशान लगाएँ। हर लेबल और व्यंजन की जाँच इसी के आधार पर होगी।',
    lang_aria: 'भाषा',
    locked_heading: 'सभी के लिए हमेशा चिह्नित',
    locked_body: 'मांस और मछली, शराब, और जिलेटिन व रेनेट जैसी पशु-स्रोत की सामग्री।',
    avoid_heading: 'जो आप नहीं खाते, उन पर निशान लगाएँ',
    roots_heading: 'जड़ वाली सब्ज़ियाँ',
    roots_hint: 'जिन्हें आप नहीं खाते उन पर निशान लगाएँ, या सभी पर।',
    tick_all: 'सभी चुनें',
    clear_all: 'सभी हटाएँ',
    also_heading: 'इन्हें भी टालें (वैकल्पिक)',
    warn_heading: 'चेतावनी और याद दिलाना',
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है…',
    saved_heading: 'सहेज लिया गया।',
    saved_body: 'WhatsApp पर लौटें। आपको सारांश भेज दिया गया है।',
    saved_body_nomsg: 'आपकी सूची अपडेट हो गई। आगे बढ़ने के लिए Samta को कोई भी संदेश भेजें।',
    saved_added: 'अब चिह्नित: {list}',
    saved_removed: 'अब चिह्नित नहीं: {list}',
    saved_nochange: 'आपकी सूची में कोई बदलाव नहीं।',
    back_to_whatsapp: 'WhatsApp पर लौटें',
    save_failed: 'सहेजा नहीं जा सका। आपका लिंक अभी चालू है। कृपया फिर से ‘सहेजें’ दबाएँ।',
    dead_heading: 'यह लिंक अब चालू नहीं है।',
    dead_body: 'नीचे दबाएँ, WhatsApp में आपको नया लिंक मिल जाएगा।',
    dead_button: 'नया लिंक पाएँ',
    cat_onion: 'प्याज़',
    cat_garlic: 'लहसुन',
    cat_potato: 'आलू',
    cat_mushroom: 'मशरूम',
    cat_honey: 'शहद',
    cat_eggs: 'अंडे',
    cat_carrot: 'गाजर',
    cat_beetroot: 'चुकंदर',
    cat_radish: 'मूली',
    cat_turnip: 'शलगम',
    cat_yam: 'जिमीकंद (सूरन)',
    cat_sweet_potato: 'शकरकंद',
    cat_taro: 'अरबी',
    cat_leek: 'लीक (गंदना)',
    cat_spring_onion: 'हरी प्याज़ (सफ़ेद हिस्सा)',
    cat_lotus_root: 'कमल ककड़ी',
    cat_water_chestnut: 'सिंघाड़ा',
    cat_all_roots: 'सभी जड़ वाली सब्ज़ियाँ',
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
    offer_1: 'आप क्या नहीं खाते, यह बता दें। फिर हर जाँच में इसका ध्यान रखा जाएगा 🙏🏾',
    offer_2: 'सीधा जवाब चाहिए? एक बार बता दें कि आप क्या नहीं खाते, फिर हर बार वही इस्तेमाल होगा।',
    offer_3: 'आप जो नहीं खाते उनकी छोटी-सी सूची बना दें, फिर अंदाज़ा लगाने की ज़रूरत नहीं रहेगी 🙏🏾',
    offer_4: 'कुछ चीज़ें आपके परिवार के नियमों पर निर्भर करती हैं। अपने नियम बता दें, जाँच उन्हीं के अनुसार होगी।',
    offer_5: 'बस एक मिनट लगेगा: चुनें कि आप क्या नहीं खाते, फिर हर लेबल की जाँच आपके अनुसार होगी।',
    offer_6: 'सटीक जवाब तभी मिल सकता है जब पता हो कि आप क्या नहीं खाते। जब मन हो, यहाँ बता दें।',
    offer_7: 'प्याज़, लहसुन, कंद-मूल, शहद: जो आप छोड़ते हैं वही बता दें, केवल उन्हीं पर चेतावनी मिलेगी।',
    offer_8: 'जवाब आपके अनुसार बनाएँ: एक बार चुन लें कि आप क्या नहीं खाते।',
    offer_9: 'अभी सामान्य जवाब मिल रहे हैं। अपनी सूची बनाने पर हर जाँच और सटीक होगी 🙏🏾',
    offer_10: 'आख़िरी हल्की याद: अपनी सूची बना दें, फिर वह आपके लिए सहेजी रहेगी।',
    offer_button: 'मेरी सूची बनाएँ',
    change_body: 'जो चिह्नित होना चाहिए उसे बदलने के लिए नीचे दबाएँ।',
    change_button: 'सूची बदलें',
    levels_reply: 'अब स्तर नहीं होते। आप ख़ुद चुनते हैं कि क्या नहीं खाना 🙏🏾 अभी आपके लिए यह चिह्नित है:',
    levels_reply_unset: 'अब स्तर नहीं होते। आप ख़ुद चुनते हैं कि क्या नहीं खाना 🙏🏾',
    link_unavailable: 'अभी आपका लिंक नहीं बन सका। कृपया थोड़ी देर में फिर कोशिश करें 🙏🏾',
    profile_title: 'आपके लिए यह चिह्नित है 🙏🏾',
    profile_always_heading: 'सभी के लिए हमेशा चिह्नित:',
    profile_always: 'मांस और मछली, शराब, पशु-स्रोत की सामग्री (जिलेटिन, रेनेट…)',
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
    conf_added: 'नया चिह्नित: {list}।',
    conf_warn_on: 'चालू चेतावनियाँ: {list}।',
    conf_stopped: 'अब चिह्नित नहीं: {list}।',
    conf_footer: 'ठीक नहीं? *change my preferences* भेजें।',
  },

  gu: {
    page_title: 'તમારી યાદી',
    page_intro: 'જે વસ્તુઓ તમે ખાતા નથી તેના પર નિશાન કરો. દરેક લેબલ અને વાનગીની તપાસ આના આધારે થશે.',
    lang_aria: 'ભાષા',
    locked_heading: 'બધા માટે હંમેશાં ચિહ્નિત',
    locked_body: 'માંસ અને માછલી, દારૂ, અને જિલેટિન-રેનેટ જેવી પ્રાણીજ સામગ્રી.',
    avoid_heading: 'જે ખાતા નથી તેના પર નિશાન કરો',
    roots_heading: 'કંદમૂળ',
    roots_hint: 'જે ન ખાતા હો તેના પર નિશાન કરો, અથવા બધા પર.',
    tick_all: 'બધા પસંદ કરો',
    clear_all: 'બધા હટાવો',
    also_heading: 'આ પણ ટાળો (વૈકલ્પિક)',
    warn_heading: 'ચેતવણી અને યાદ અપાવવું',
    save: 'સાચવો',
    saving: 'સાચવી રહ્યા છીએ…',
    saved_heading: 'સાચવી લીધું.',
    saved_body: 'WhatsApp પર પાછા જાઓ. તમને સારાંશ મોકલી દીધો છે.',
    saved_body_nomsg: 'તમારી યાદી અપડેટ થઈ ગઈ. આગળ વધવા Samta ને કોઈ પણ સંદેશ મોકલો.',
    saved_added: 'હવે ચિહ્નિત: {list}',
    saved_removed: 'હવે ચિહ્નિત નથી: {list}',
    saved_nochange: 'તમારી યાદીમાં કોઈ ફેરફાર નથી.',
    back_to_whatsapp: 'WhatsApp પર પાછા જાઓ',
    save_failed: 'સાચવી શકાયું નહીં. તમારી લિંક હજી ચાલુ છે. કૃપા કરીને ફરી ‘સાચવો’ દબાવો.',
    dead_heading: 'આ લિંક હવે ચાલુ નથી.',
    dead_body: 'નીચે દબાવો, WhatsApp માં તમને નવી લિંક મળી જશે.',
    dead_button: 'નવી લિંક મેળવો',
    cat_onion: 'ડુંગળી',
    cat_garlic: 'લસણ',
    cat_potato: 'બટાકા',
    cat_mushroom: 'મશરૂમ',
    cat_honey: 'મધ',
    cat_eggs: 'ઈંડાં',
    cat_carrot: 'ગાજર',
    cat_beetroot: 'બીટ',
    cat_radish: 'મૂળા',
    cat_turnip: 'સલગમ',
    cat_yam: 'સૂરણ',
    cat_sweet_potato: 'શક્કરિયાં',
    cat_taro: 'અળવી',
    cat_leek: 'લીક',
    cat_spring_onion: 'લીલી ડુંગળી (સફેદ ભાગ)',
    cat_lotus_root: 'કમળકાકડી',
    cat_water_chestnut: 'સિંગોડા',
    cat_all_roots: 'બધા કંદમૂળ',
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
    offer_1: 'તમે શું ખાતા નથી તે જણાવો. પછી દરેક તપાસમાં તેનું ધ્યાન રખાશે 🙏🏾',
    offer_2: 'સીધો જવાબ જોઈએ છે? એક વાર જણાવો કે તમે શું ખાતા નથી, પછી દર વખતે એ જ વપરાશે.',
    offer_3: 'તમે જે ખાતા નથી તેની નાની યાદી બનાવો, પછી અંદાજ લગાવવાની જરૂર નહીં રહે 🙏🏾',
    offer_4: 'કેટલીક વસ્તુઓ તમારા પરિવારના નિયમો પર આધાર રાખે છે. તમારા નિયમો જણાવો, તપાસ તે મુજબ થશે.',
    offer_5: 'ફક્ત એક મિનિટ લાગશે: પસંદ કરો કે તમે શું ખાતા નથી, પછી દરેક લેબલની તપાસ તમારા મુજબ થશે.',
    offer_6: 'ચોક્કસ જવાબ ત્યારે જ મળે જ્યારે ખબર હોય કે તમે શું ખાતા નથી. જ્યારે મન થાય ત્યારે અહીં જણાવો.',
    offer_7: 'ડુંગળી, લસણ, કંદમૂળ, મધ: જે તમે છોડો છો તે જ જણાવો, ફક્ત તેના પર ચેતવણી મળશે.',
    offer_8: 'જવાબ તમારા મુજબ બનાવો: એક વાર પસંદ કરી લો કે તમે શું ખાતા નથી.',
    offer_9: 'હમણાં સામાન્ય જવાબ મળે છે. તમારી યાદી બનાવશો તો દરેક તપાસ વધુ ચોક્કસ બનશે 🙏🏾',
    offer_10: 'છેલ્લું હળવું સ્મરણ: તમારી યાદી બનાવી દો, પછી તે તમારા માટે સચવાયેલી રહેશે.',
    offer_button: 'મારી યાદી બનાવો',
    change_body: 'જે ચિહ્નિત થવું જોઈએ તે બદલવા નીચે દબાવો.',
    change_button: 'યાદી બદલો',
    levels_reply: 'હવે સ્તર નથી. તમે જાતે પસંદ કરો છો કે શું ન ખાવું 🙏🏾 હાલમાં તમારા માટે આ ચિહ્નિત છે:',
    levels_reply_unset: 'હવે સ્તર નથી. તમે જાતે પસંદ કરો છો કે શું ન ખાવું 🙏🏾',
    link_unavailable: 'હમણાં તમારી લિંક બની શકી નહીં. કૃપા કરીને થોડી વારમાં ફરી પ્રયાસ કરો 🙏🏾',
    profile_title: 'તમારા માટે આ ચિહ્નિત છે 🙏🏾',
    profile_always_heading: 'બધા માટે હંમેશાં ચિહ્નિત:',
    profile_always: 'માંસ અને માછલી, દારૂ, પ્રાણીજ સામગ્રી (જિલેટિન, રેનેટ…)',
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
    conf_added: 'નવું ચિહ્નિત: {list}.',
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

// How many different offer sentences exist (offer_1 … offer_N in every language).
export const OFFER_VARIANTS = 10;

// The sentence for the user's next "set your list" offer. `askCount` is how many
// offers they have already had (0 for the first), so each offer reads
// differently: 0 → offer_1, 1 → offer_2 … 9 → offer_10, then it wraps round.
export function offerText(lang, askCount) {
  const n = Number.isInteger(askCount) && askCount >= 0 ? askCount : 0;
  return t(lang, `offer_${(n % OFFER_VARIANTS) + 1}`);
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
  return collapseRoots(keys).map((k) => label(lang, k)).join(', ');
}

// Everything the page needs in every language, so switching language is instant
// and needs no round trip. Plain strings only.
export function buildPageI18n() {
  const out = {};
  const pageKeys = [
    'page_title', 'page_intro', 'lang_aria', 'locked_heading', 'locked_body',
    'avoid_heading', 'roots_heading', 'roots_hint', 'tick_all', 'clear_all',
    'also_heading', 'warn_heading', 'save', 'saving',
    'saved_heading', 'saved_body', 'saved_body_nomsg', 'saved_added',
    'saved_removed', 'saved_nochange', 'back_to_whatsapp',
    'save_failed', 'dead_heading', 'dead_body', 'dead_button',
  ];
  for (const lang of LANGS) {
    const d = {};
    for (const k of pageKeys) d[k] = t(lang, k);
    // every option's name (and "all root vegetables"), for the options and for
    // the "what changed" lines on the saved screen
    for (const k of [...FOOD_KEYS, ...WARNING_KEYS, ALL_ROOTS]) d[`cat_${k}`] = pageLabel(lang, k);
    for (const k of WARNING_KEYS) {
      d[`warn_${k}`] = t(lang, `warn_${k}`);
      d[`hint_${k}`] = t(lang, `hint_${k}`);
    }
    out[lang] = d;
  }
  return out;
}
