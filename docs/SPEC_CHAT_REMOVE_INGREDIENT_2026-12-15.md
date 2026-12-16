# Spec: remove one ingredient by typing, everything else on the form

Status: reviewed against the code (twice) and for UX, and patched (2026-12-15). **Built 2026-12-15, switched off** (`PREFS_CHAT_EDIT = "false"`). As built: the matcher and phrases are in `src/list-edit.js`, and the note on the intent is one param, `list_edit` (`action: 'remove' | 'add'`), instead of `remove` and `add`. A typed *No* is honoured however late it comes; only a late *Yes* asks again.
Builds on `SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md` (the personal list, §4 data model, §7 form, §7.6 typed words). Applies only to Jain users on the restrictions path (`usesRestrictions(user, prefsOn)`) with the new switch on (§10). BAPS, and anyone with either switch off, behave exactly as today.

## 1. Summary

Today every change to the list goes through the web form. Typing "remove onion from my list" is treated as a food question and changes nothing.

| The user types | The bot does |
|---|---|
| One ingredient to stop avoiding ("remove onion", "I eat garlic now") | If it is on their list: asks "Should I treat onion as fine for you from now on?" with two buttons. On Yes it removes that one item, says so in one line, and offers **Undo**. |
| Two or more ingredients, a whole group ("all root vegetables"), or "clear my list" | Names what they mentioned and sends the form button to untick it. |
| A clear request about the list that names nothing we recognise | Sends the form button. |
| Something to **start** avoiding ("I avoid honey now") | Sends the form button (§3.5). |
| A loose phrase ("I eat pasta", "I eat onion" when onion is not on the list) | Nothing new. It is answered exactly as today. |

The form stays the full editor: open it, tick or untick anything, save. The two ways of editing must not undo each other (§7).

Only **removal** changes the list from chat, plus undoing one (§4.4). Adding is recognised but done on the form (§3.5).

## 2. Why removal needs a confirm step

Removing an item makes the bot **less** strict: onion goes from ✋ to ✓, and a wrong ✓ is worse than a wrong ✋. The phrases are also ambiguous. So:

- A single removal always asks before it writes. No exceptions.
- Because of that, matching is generous (§3.1): a wrong guess costs the user one "No".
- Generosity has limits. A message that is a question, a recipe request, a negation ("I don't eat onion") or a limited statement ("I eat onion only when travelling") is never a removal.
- The confirm is only asked when the item **is on the user's list**. There is nothing to confirm otherwise.

## 3. Detecting the request

`classify.js` stays the only place raw text is read for routing.

**`classify` annotates; it does not re-route.** It works out its intent exactly as today, then, if the text matches §3.1, attaches:

```js
intent.params.remove = { keys: ['onion'], member: null, bulk: false, locked: false, explicit: true }
```

`journey`, `prompt_blocks` and every other param are left alone. This matters for two reasons:

- **Declining is free.** If the removal handler says "not mine", the original intent is still intact and the message is answered exactly as today. (Returning `profile_update` and then `false` would not do this: the Haiku router and the fasting rules in `worker.js` only act on the original journey and params.)
- **It works whatever the journey.** The profile block (5c) is skipped whenever a message mentions sunset, so "stop warning me about eating after sunset" is routed to `sunset` today. An annotation is not affected.

`remove` is **not** attached when the message is longer than 200 characters (checked before any pattern runs: long messages are not list edits, and it bounds the regex work), when the journey is `account`, when there is an image, when a fast is named (`fast_term`, or journey `pachkhan`), or when an existing `profile_update` route matched ("my profile", "change my list", "reset my list", "strict"). Those keep today's behaviour.

`explicit` is true when the message refers to the list or to flagging: it contains "my list / profile / preferences / restrictions / avoid list", or a verb that can only mean the list (flag, unflag, untick, uncheck, stop avoiding, stop warning). Everything else is a **loose** phrase.

### 3.1 Phrases

The removal phrase must start the message, after an optional greeting or polite opener ("hi", "please", "can you", "could you", "I want to", "I'd like to"). Extra words after it are fine ("remove onion because my wife cooks it") unless an exclusion below applies. A trailing `?` is allowed only with a polite opener addressed to the bot ("can you remove onion from my list?"). Case, spacing, punctuation, "the", "please", "pls", "now", "any more", "thanks" and emoji never change the result.

**Every phrase below is a test case.**

| Style | Examples (X = onion) |
|---|---|
| Direct command | "remove onion", "remove onion from my list", "delete onion from my profile", "take onion off my list", "take onion out", "drop onion", "unflag onion", "untick onion", "uncheck onion", "cross off onion", "clear onion" |
| Stop flagging / avoiding | "stop flagging onion", "stop avoiding onion", "don't flag onion", "do not flag onion any more", "no longer flag onion", "stop warning me about onion", "stop alerting me about onion", "don't warn me about onion" |
| Polite request | "can you remove onion from my list?", "could you please take onion off", "please remove onion", "pls remove onion", "would you remove onion from my restrictions?", "I'd like to remove onion", "I want to remove onion from my list", "I want to stop avoiding onion", "I need to take onion off my list" |
| First-person statement | "I eat onion", "I eat onion now", "I can eat onion", "I do eat onion", "I'm okay with onion", "I'm fine with onion", "I don't avoid onion", "I do not avoid onion any more", "I no longer avoid onion", "I don't mind onion", "onion is fine for me", "onion is okay for me now" |
| Changed circumstances | "I started eating onion", "I've started eating onion", "I eat onion these days", "we eat onion now", "my family eats onion now", "my doctor said I can have onion", "I'm allowed onion now" |
| Mistake / correction | "I ticked onion by mistake", "onion shouldn't be on my list", "onion was added by mistake", "I don't need onion on my list", "I never avoided onion", "onion isn't something I avoid", "onion is not on my avoid list" |
| Allow / permit | "allow onion", "allow me onion", "let me eat onion", "okay onion", "onion is allowed for me" |
| Short and informal | "no onion flag", "no more onion warning", "onion ok", "onion ok now", "remove onion pls" |
| Romanized Hindi / Gujarati | "onion remove karo", "pyaz hata do", "lehsun nikaal do", "aloo hata do", "ab pyaz khata hu", "pyaz khata hoon" |
| Warning rows | "stop warning me about eating after sunset", "turn off the milk and pulses warning", "don't flag milk with pulses", "stop warning me about unclear ingredients" |
| Several or all (→ form) | "remove onion and garlic", "remove onion, garlic and potato", "I eat onion and garlic now", "take off onion & garlic", "remove all the roots", "I eat all root vegetables", "remove everything from my list", "clear my list", "remove all my restrictions", "I don't avoid anything", "I eat everything now" |

**Never a removal (each is a test case; the answer must be identical to today's, except that some negations are requests to *add*, §3.5):**

| Why | Examples |
|---|---|
| Question | "can I eat onion", "is onion allowed?", "can Jains eat onion", "should I avoid onion", "onion ok?", "I eat onion sometimes, is this ok" |
| **Negation: the opposite meaning** | "I don't eat onion", "I can't eat onion", "I never eat onion", "I stopped eating onion", "we no longer eat onion", "don't remove onion", "don't stop flagging onion", "main pyaz nahi khata" |
| One-off slip | "I ate onion by mistake", "I ate onion yesterday" |
| Limited or conditional (only, sometimes, except, unless, if, when, but not) | "I eat onion only when travelling", "I eat onion but not at home". The list cannot hold a condition. |
| **"Free from" words: the opposite meaning** | "I eat eggless cake", "I eat egg-free cake", "I eat onion-free food", "I eat dairy-free", "I eat food without onion" |
| Recipe or substitution | "remove onion from this recipe", "remove onion from the dish", "make it without onion", "replace onion with something", "what can I use instead of onion" |
| Restaurant order | "no onion no garlic", "no onion in the curry please", "can you make it without onion?" |
| Fasting | "I eat onion on ekadashi", "what should I avoid on ekadashi" |
| **Reminders** | "stop the sunset reminder", "no more sunset reminders", "stop reminding me about sunset". The bot has a separate reminders feature (*cancel*), so these are not about the list. Only the full phrase "eating after sunset" names the warning. |
| Account | anything `classify` already sends to `account` ("stop using", "opt out", "remove me") |
| Too vague | "start over", "remove everything" with no mention of the list |

Build the patterns from small named lists (openers, verbs, statements, exclusions) so a phrasing is added by editing one list and one test row. Exclusions are checked first.

### 3.2 Matching words to an item

New pure function in `src/restrictions.js`:

```js
matchRestrictionKeys(text) -> { keys: string[], member: string|null, bulk: boolean, locked: boolean }
```

- **Aliases** per key: English plus common romanized names. onion = onion(s), pyaz, pyaaz, dungri; garlic = garlic, lehsun, lasan; potato = potato(es), aloo, batata; honey = honey, shahad, madh; eggs = egg(s), anda; mushroom = mushroom(s); brinjal_figs = brinjal, eggplant, baingan, fig(s), anjeer; fresh_ginger_turmeric = ginger, fresh turmeric; and so on for all 27 options.
- **Longest alias wins:** "spring onion" is `spring_onion`, "sweet potato" is `sweet_potato`, "milk with pulses" is the warning, not dairy.
- **Members.** Some options cover several foods. A member word matches its option and is returned in `member`: ghee, paneer, curd, butter → `dairy`; vinegar, soy sauce, pickles, idli batter → `yeast`; mayonnaise → `eggs`; a named leafy vegetable or multi-seeded fruit → its option. Take members from `CATEGORY_TEXT` / `MEMBERS`; do not keep a second list. The confirm then says what else goes with it (§4.1).
- **Look-alikes match nothing:** almond / soy / oat / coconut milk, peanut / almond / cocoa butter, ginger ale. Check these before the aliases.
- The matcher returns keys and fixed member names from our own lists. Replies never echo the user's raw text.
- "dried ginger", "ginger powder" and "turmeric powder" match nothing: dried powder is always allowed.
- "root vegetables", "roots", "everything", "all", "clear my list" set `bulk`.
- Always-flagged words (meat, fish, chicken, gelatin, rennet, alcohol, wine) set `locked`.
- **Romanized verbs:** remove = `hata do | hatao | nikaal do | nikalo | remove karo | kadhi nakho`; eat = `khata hu | khati hu | khata hoon | khau chhu`. `nahi`, `nathi` and `mat` are negations.

### 3.3 The decision (removal handler, new `src/prefs-remove.js`)

`worker.js` calls it once the user is loaded and the keyword checks are done, **just before** `track(rbIntent.journey)` and the sunset handler, when `intent.params.remove` is set and both switches are on for this user. It returns `true` (handled) or `false`. On `false`, carry on as today.

`worker.js` takes `remove` off the intent **for every message, whether or not the switches are on**, and passes it to the handler separately. Otherwise it would be saved inside any later pending question, because those store the whole intent.

Let `have` = `effectiveRestrictions(user).avoided`. First match wins:

| # | Case | Explicit phrase | Loose phrase |
|---|---|---|---|
| 1 | Always-flagged food | "Those are always flagged for everyone, so I can't switch them off." No button. | `false` |
| 2 | User has no list (`answered` is false) | `profile_unset` text + **Set my list** button | `false` |
| 3 | `bulk` | Form handoff | Form handoff |
| 4 | Two or more items | Form handoff | Form handoff if at least one is in `have`, else `false` |
| 5 | Nothing matched | Form handoff | `false` |
| 6 | One item, in `have` | **Confirm** (§4) | **Confirm** (§4) |
| 7 | One item, not in `have` | "Onion isn't on your list, so I'm not flagging it." + **Change my list** | `false` |

A user who only ever had an old level counts as having a list (`answered` is true, `source: 'level'`).

### 3.4 Hindi and Gujarati script

Ingredient names in native script are not matched in v1, but such a message must not be silently ignored. If the text contains a native-script removal word together with a word for "list" (a short fixed list supplied by the native readers), `classify` attaches `remove` with no keys and `explicit: true`, so the user gets the form button in their language (row 5).

### 3.5 Requests to add

People who can type "remove onion" will also type "I avoid honey now". In v1 this opens the form instead of quietly changing nothing. `classify` attaches `intent.params.add = { keys, explicit }`, with the same matcher, limits and exclusions (questions, recipes, fasting, conditions, one-off slips), and `worker.js` strips it the same way.

- **Phrases:** "I avoid honey", "I avoid honey now", "add honey to my list", "start flagging honey", "flag honey", "I don't eat honey", "I can't eat honey", "I never eat honey", "I stopped eating honey", "I no longer eat honey", "main pyaz nahi khata". (Not "don't remove onion" or "don't stop flagging onion": those are answered as today.)
- **Explicit** = refers to the list or flagging. "I avoid…" also counts. The rest are loose.

| Case | Reply |
|---|---|
| At least one item not on the list, or no list yet | `add_form`: "Tap below and tick *Honey*, and I'll flag it for you." + form button |
| All named items already on the list | `add_already`: "*Honey* is already on your list 🙏🏾" |
| Always-flagged food | `rm_always_flagged_add`: "That's already flagged for everyone 🙏🏾" |
| Nothing matched | Explicit → `rm_handoff_unknown` + form button. Loose ("I don't eat pasta") → as today |

It never writes to the list.

## 4. The one-item flow

```
User:   I eat onion now
Samta:  Got it 🙏🏾 Should I treat onion as fine for you from now on?
        This includes onion powder, extract and flakes.
        [ Yes, it's fine ]  [ Keep flagging ]
User:   (taps Yes, it's fine)
Samta:  Done 🙏🏾 I won't flag onion any more.
        [ Undo ]
```

### 4.1 Ask

Say what will change in the user's terms, and put the actions on the buttons. Use the option's full name, never just the word typed, because one option can cover several foods.

| Case | Text | Buttons |
|---|---|---|
| A food | `rm_confirm`: "Got it 🙏🏾 Should I treat *onion* as fine for you from now on?" plus "This includes …" where `EXAMPLES` has a line of foods | `rm_yes` "Yes, it's fine" / `rm_no` "Keep flagging" |
| A two-food option ("I eat brinjal") | Same, with "*brinjal & figs*" | Same |
| A member word ("I eat ghee") | `rm_confirm_member`, limit first: "Ghee comes under *dairy* on your list, so this would also cover milk, paneer, curd, butter and cream. Should I treat all of it as fine for you?" | Same |
| A warning | `rm_confirm_warning`: "Should I stop reminding you about *eating after sunset*?" | `rm_yes_warning` "Yes, stop" / `rm_no_warning` "Keep it on" |

- For fresh ginger & turmeric, `EXAMPLES` is a note ("dried powder is always fine"), not a list of foods, so leave the "includes" line out.
- Labels are at most 20 characters in every language. They are generic on purpose: long item names would not fit.

**Buttons.** New `sendReplyButtons(to, body, [{ id, title }], env, fallback)` in `whatsapp.js`, modelled on `sendCtaUrl` (`interactive` type `button`, up to 3). If WhatsApp refuses it, send the same text plus "Reply *Yes* or *No*".

Ids: `rm_yes:<key>:<nonce>`, `rm_no:<key>:<nonce>`, `rm_undo:<key>`. The nonce is random and also saved with the question, so a tap is tied to **its own question**.

**Save first, then ask.** Write `pending_action = { need: 'prefs_remove_confirm', intent, remove_key, nonce }` through `updateUserVerified`, and send the question only if that succeeded. On failure send `rm_failed`. There is one pending slot, so this replaces any older pending question.

### 4.2 Read a tap

Today `worker.js` silently drops every `interactive` message. Let through **only** `interactive.type === 'button_reply'` whose id has one of the three forms above and a key in `EDITABLE`. Every other interactive message is still dropped.

A tap goes through the same signature, duplicate, rate-limit and user-loading steps as any message, always re-reads pending from Supabase, is never passed to `classify` or Claude, and is handled beside `delete_confirm`. If typed removal is off for this user, change nothing: send the form button (`change_body`) when the form is available to them, and ignore the tap otherwise (BAPS, or `PREFS_ENABLED` off).

| Tap | State | Result |
|---|---|---|
| Yes | Nonce matches, question under 10 minutes old | Remove (§4.4) |
| Yes | Expired, replaced, or cancelled by a form save; item still on the list | Ask again with `rm_ask_again`: "That was a while ago, so let me check again." + the question |
| Yes | Item not on the list | `rm_already`: "I'm already not flagging *onion* 🙏🏾" |
| Keep | Item on the list | Clear this question if it is the one waiting; `rm_cancelled`: "Okay, I'll keep flagging *onion* 🙏🏾" |
| Keep | Item not on the list (they tapped Yes earlier) | `rm_already` with an **Undo** button |
| Undo | Any time | §4.4 |

### 4.3 Read a typed reply (backup)

Some people will type instead, and the fallback message asks them to. **Read this next to `delete_confirm` in `worker.js`, before the keyword checks** ("delete", "help", "cancel"). The "cancel" keyword **deletes all the user's reminders**, so it must not run first.

The whole reply must be one of these (after trimming punctuation, and emoji that follow a word):

- **Yes:** yes, y, yeah, yep, yes please, remove it, haan, ha, haa, **हाँ, हां, હા**, or the button's own words.
- **No:** no, n, nope, cancel, keep it, leave it, 👎, nahi, na, **नहीं, ना, ના**, or the button's own words.
- **Not a yes:** ok, okay, sure, 👍, 🙏, thanks, जी. People send these to acknowledge any message, such as a reminder that arrived meanwhile. Reply `rm_need_yes` ("Tap a button above, or reply *Yes* or *No*."), keep the question, do not extend its time.

Yes and No do the same as the taps. **A typed yes or no after 10 minutes but within 24 hours** gets `rm_ask_again`, not an unrelated food answer. Anything else, including a photo or location, clears the question and is handled as a fresh message.

So the pending record lives 24 hours (`TTL_MS` in `pending.js`; a `need` with no entry never expires), `readPending` returns its `created_at`, and **the handler enforces the 10 minutes**. `worker.js` only re-reads pending from Supabase for messages classified as `food`, so every word above must classify as `food` (add a test).

### 4.4 Write

Repeated webhooks are already dropped by `worker.js`, and a second Yes finds the item gone. In order:

1. **Read the fresh row, including `pending_action`, and stop if that read fails.** Act only if the database still holds this same question; a cached copy may already have been answered. `loadFreshUser` falls back to the cached copy when Supabase does not answer, which is not safe here because the new list is built from the old one. On a failed read: `rm_failed`, no write.
2. **Re-check.** If the user switched to BAPS, clear the pending and stop. If the key is no longer on the list, clear the pending, send `rm_already`, write nothing.
3. **Build the new list** from `effectiveRestrictions(fresh).avoided` minus the key. Starting from the *effective* list protects three groups:
   - *Old keys:* a stored `onion_garlic` is expanded, so removing garlic keeps onion.
   - *Level users:* they have no stored list, so the derived list is written out in full minus the key.
   - *Eggs:* a list saved before 2026-10-24 still avoids eggs. `restrictions_set_at` is written at or after `EGGS_OPTION_SINCE_MS`, as the form does. Without it, removing eggs would have no effect; and removing anything else must keep eggs on the list.
4. **Save** `restrictions` (in `EDITABLE` order), `restrictions_set_at` and `strictness = fallbackLevel(list)` through `updateUserVerified`, with `pending_action` set to the undo record in the same write, which also retires the question. Check the returned row. Do not write `language`.
5. **On failure:** clear the pending and send `rm_failed` ("I couldn't save that just now. Please try again 🙏🏾"). Never say it was removed.
6. **On success:** expire open form links (§7), then send **one line** with an **Undo** button: `rm_done` "Done 🙏🏾 I won't flag *onion* any more." (for a warning, `rm_done_warning` "Done 🙏🏾 I won't remind you about *eating after sunset*."). Do not use `buildConfirmationText`: it repeats both full lists. The full list is in "my profile".

If the last item is removed, the saved list is `[]` ("avoids nothing extra"), never `null` ("never answered").

**Undo** puts the item back, with no question, because adding is the strict direction.

- **Tapped:** works at any time, since the button names the item. **Typed** ("undo", "put it back", "add it back", "put onion back", "go back", "wapas", and native-script equivalents): works for 10 minutes, using `pending_action = { need: 'prefs_remove_undo', intent, remove_key }`.
- Adds the key to the **fresh** effective list through the same writer and checks, expires open form links, and replies `rm_undone`: "Okay, I'm flagging *onion* again 🙏🏾". If it is already back, same reply, no write.
- While undo is waiting, any other message clears it and is handled normally; "cancel" keeps its usual meaning.

**One shared writer.** `loadFreshUser`, `writeMatches` and the save fields are private to `prefs-route.js` today. Move them to `src/prefs-save.js` and use them from both the form route and this flow. `loadFreshUser` must report whether the read was really fresh, and `writeMatches` must compare only the fields that were written (it checks `language` today, which this flow does not send). The form's saving behaviour does not change.

### 4.5 Letting people know

Nobody will guess this exists, so say it in the two places where people are looking at their list:

- "my profile", under the list, and the form's WhatsApp receipt: `rm_hint` "To stop flagging one, just type *remove onion*."
- Use the first food on **their** list as the example, as a word the matcher understands (a new `EXAMPLE_WORD` per option). In Hindi and Gujarati the sentence is translated but the typed example stays in Latin letters, because native-script names are not matched in v1.
- Leave it out when the list has no foods, and whenever typed removal is off for that user.

## 5. The form handoff

Uses the existing `sendPrefsButton(...)` with `buttonKey: 'change_button'` and `noLinkText: link_unavailable`. It writes nothing to the list and sets no pending.

| Why | Text |
|---|---|
| Two or more items | `rm_handoff_multi`: "Tap below and untick *onion* and *garlic*, and I'll stop flagging them." Name only the ones on their list (one or more). If none are, "None of those are on your list" + the button. |
| Group, "all", "clear my list" | "To change a lot at once, tap below and untick what you like." |
| Could not match | "I'm not sure which one you mean. Tap below to change your list." |

## 6. Strings and events

- All text goes in `src/prefs-strings.js` in English, Hindi and Gujarati with key parity and the 20-character button limit.
  - *Ask and answer:* `rm_confirm`, `rm_confirm_member`, `rm_confirm_warning`, `rm_yes`, `rm_no`, `rm_yes_warning`, `rm_no_warning`, `rm_reply_yes_no`, `rm_need_yes`, `rm_ask_again`, `rm_cancelled`, `rm_done`, `rm_done_warning`, `rm_undo`, `rm_undone`, `rm_already`, `rm_failed`.
  - *Other replies:* `rm_not_on_list`, `rm_none_on_list`, `rm_always_flagged`, `rm_always_flagged_add`, `rm_handoff_multi`, `rm_handoff_bulk`, `rm_handoff_unknown`, `add_form`, `add_already`, `rm_hint`.
  - *Form page:* `dead_heading_changed`, `dead_body_changed`.
- **Tone:** never comment on the choice or ask why. What someone eats is a religious matter, and the bot only records it.
- Events go through `logEvent`. The `events` table has **no `reason` column**, and an unknown field makes the insert fail, so the reason is part of the name: `chat_remove_asked`, `chat_remove_confirmed`, `chat_remove_cancelled`, `chat_remove_undone`, `chat_remove_failed`, `chat_remove_not_on_list`, `chat_remove_locked`, `chat_remove_no_list`, `chat_remove_form_multi`, `chat_remove_form_bulk`, `chat_remove_form_unknown`, `chat_remove_asked_again`, `chat_add_form`, `chat_add_already`. There is no whitelist of names, so no migration.
- One event per message for `weekly_journey_mix`: a handled removal logs its own name and not the original journey. (`sendPrefsButton` also logs `prefs_link_sent`, as it does today.)
- **Log the outcome and the hashed phone only: never the ingredient, the message text or a button id (ids contain the ingredient).** `hashPhone` is short and unsalted, so it can be matched back to likely numbers, and a dietary choice beside it is religious data. `worker.js` already logs the first 80 characters of `pending_action`, and `fetchPendingAction` the first 60; change both to log `need` only, since they would now contain the key.

## 7. The form stays the editor

1. Opening the form shows the **current** list, including typed removals. The page is built from a fresh profile on every open. Add a test.
2. Save, "Now flagging / Stopped flagging", the WhatsApp receipt (apart from the added hint, §4.5), the language switch, Tick all / Clear all and the `v: 2` eggs rule are unchanged.
3. **New: no silent undo.** The form posts the whole list, so a page opened *before* a typed removal would put the item back when saved. After a successful typed removal, `expireOpenSessions(phone, env)` (new, in `prefs-session.js`) sets `expires_at` to now on this phone's uncompleted links. `leaseSession` already refuses an expired link, so the old page cannot save.
   - **Say why.** A bare "This link isn't active any more" would look like a fault. When a link was closed early, show "Your list changed in chat." / "Get a new link to see the latest." with the same button. No new column is needed: a link closed early has `expires_at` less than 12 hours after `created_at`. `POST /api/prefs` returns `reason: 'list_changed'`, and opening the old link shows the same screen.
   - **Accepted cost:** unsaved ticks on that open page are lost. A version check at save time would lose them too (the page has to reload either way) and needs changes to the page and the API, so expiry is the simpler choice.
   - **If the expiry call fails,** log it and still confirm the removal, which did save. The worst case is the item being flagged again: the strict direction, and the form's receipt tells the user.
4. **New: saving the form cancels a waiting Yes/No or undo.** The form route adds `pending_action: null` to its write, but only when the pending `need` is one of the two new ones, so a city or fasting question is not lost. Otherwise a later "yes" would act on a list the user has just reviewed. (A later *tap* on Yes asks again, §4.2.)
5. **Links are reused, not minted each time** (`createOrReuseSession`, on purpose, so a second offer does not kill a page being edited). That is fine here: a handoff changes nothing, and the page always loads the current list.
6. **Accepted race:** if a form save already in progress (its link leased) overlaps a typed Yes, the later write wins. The user gets a message for each, showing the result.

## 8. Other edge cases

- "onions" → one item. "remove carrot" when every root is ticked → removes carrot, keeps the other ten.
- "remove onion", Yes, "remove garlic", Yes → two separate writes.
- "yes" with no pending → handled as today.
- A pending city or fast question is replaced when a removal is asked; the user can ask again.
- A typed removal never changes the always-flagged foods; they are not in `EDITABLE`.
- WhatsApp emoji *reactions* are not read by the bot, so reacting 👍 to the question does nothing.
- After a removal, older chat history still says "you avoid onion". The prompt already tells Claude to judge only by the list in the profile; a live check confirms it.

## 9. Security

| Risk | Handling |
|---|---|
| **Forged messages.** WhatsApp's signature is the only proof of who sent a message, and `worker.js` skips that check when `APP_SECRET` is not set. Anyone could then send "remove onion" and "Yes" for any number. | Typed removal is **off whenever `APP_SECRET` is missing**, whatever the switch says. The rest of the bot is unchanged. |
| **A changed list the owner did not ask for.** | Every successful change sends the owner a WhatsApp message naming what changed. |
| **Faked button ids.** | Ids arrive inside the signed webhook. The key is checked against `EDITABLE`, and Yes also needs the matching saved nonce. |
| **Prompt injection** from a label or search result. | Not possible on this path: Claude never reads the request or writes the list. |
| **Dietary data in logs.** | §6. |
| **Forwarded form link.** Whoever has it can edit the list until it is used, for up to 12 hours. | Accepted, as in the parent spec. The owner gets the receipt. |
| **Database access.** The migration notes say the worker uses the anon key with row-level security off on `events` and `prefs_sessions`, so anyone holding the key could read phone numbers and live links. The `users` table has not been checked. | Already exists; not made worse here. **Separate work:** service-role key with row-level security on. |

## 10. Rollout

- New switch **`PREFS_CHAT_EDIT`** = `"false"` | `"testers"` | `"true"`, in `[env.staging.vars]` (the live worker), read next to `prefsEnabledFor`, sharing `PREFS_TESTERS`. Absent means off. **It only counts when `PREFS_ENABLED` is also on for that user and `APP_SECRET` is set.**
- Turning it off stops new questions. A confirm or undo already waiting is cleared, not acted on, and old buttons change nothing.
- No migration. `pending.js` gains `prefs_remove_confirm` and `prefs_remove_undo` in `ALLOWED_NEEDS` and `TTL_MS`, and both `serializePending` and `readPending` validate `remove_key` against `EDITABLE` and carry it through with `nonce` and `created_at` (`readPending` drops unknown fields today).
- Order: move the shared writer first as its own commit with the form tests green → build → `npm test` → `--dry-run` → deploy `"false"` → `"testers"` with 3 to 5 phones for a few days → `"true"` in a separate deploy. Rollback = set it back and redeploy.
- Before `"true"`: native Hindi and Gujarati readers approve the `rm_*` strings, the yes/no words, the button labels and the §3.4 words; the live checks below pass on a real phone.
- Watch `chat_remove_cancelled` against `chat_remove_asked`. A high share of No means matching is too generous.

**Live checks, on both iPhone and Android:** the buttons show in full in all three languages; one removal by tapping Yes, and a scan that now passes; one with Keep flagging; tap Undo; tap an old Yes the next day; answer "cancel" with a reminder set, and the reminder is still there; two items → form; open the form, remove by typing, then Save the old page → "Your list changed in chat"; the confirm in Hindi answered "हाँ"; typed "undo" after a removal; "I avoid honey now" → form; "ok" to the question changes nothing; after a removal, ask about the same food and the answer uses the new list.

## 11. Non-goals

- Changing the list directly when someone types something to add. It opens the form (§3.5); writing it from chat is a good next step.
- Removing several items in one message (the form does that).
- Ingredient names in Hindi or Gujarati script (§3.4 sends the form instead).
- Using Claude to read the request. v1 is word lists only: no cost, no surprises.
- Pre-ticking or highlighting the named items on the form. The message names them instead.
- Any change for BAPS or the level path.

## 12. Tests

Offline, using `tests/helpers/fake-backend.js`:

1. **classify:** every phrase in both §3.1 tables. For every "never" row, and for every phrase with `remove` deleted, the intent equals today's.
2. **matchRestrictionKeys:** aliases for all 27 options, longest match, plurals, members, dried ginger/turmeric, bulk, locked, nothing.
3. **Length:** a 201-character message is never a removal.
4. **Decision table:** every row of §3.3, explicit and loose.
5. **Switches:** off, testers, on; `PREFS_CHAT_EDIT` on while `PREFS_ENABLED` is off; BAPS. With the switch off, replies and stored data are identical to today.
6. **Pending:** round trip; bad `remove_key` → `null`; no removal after 10 minutes; Yes and No in all three languages; a longer sentence starting with "yes"; a photo; switch turned off while waiting.
7. **"cancel" as the answer keeps the user's reminders.** "cancel" with no pending still cancels them.
8. **Writer:** old `onion_garlic` list; level-only user; pre-cutoff list removing eggs (gone) and removing onion (eggs stay); form saved between ask and Yes (the Yes removes nothing); last item gives `[]`; failed fresh read writes nothing; failed write never says removed; a second Yes does nothing.
9. **Form:** shows the list after a typed removal; a page opened before the removal cannot save; a link closed early says the list changed, a naturally expired one shows today's text; all existing form tests stay green.
10. **Confirm text:** brinjal names figs; ghee names Dairy.
11. **Strings and events:** key parity and button length; events contain only real columns.
12. **Prompt baselines** unchanged. `prompts.js` is not touched.
13. **Asking:** a failed pending save sends no question. "ok", "sure" and 👍 change nothing and do not extend the time limit.
14. **Undo:** typed works for 10 minutes only, tapped works later too; the rest of the list is untouched; gone once the form is saved; "cancel" during undo still cancels reminders.
15. **Form save** clears a waiting confirm or undo, and leaves a city or fasting question alone.
16. **Stale cache:** the cache holds the question but the database does not → "yes" removes nothing.
17. **No leak:** with the switch off, no saved pending contains `remove`.
18. **Security:** with `APP_SECRET` unset, typed removal is off. Captured logs contain no option key.
19. **Taps:** every row of the §4.2 table; wrong nonce; unknown key; another kind of interactive message is still dropped; a tap never calls Claude; a repeated webhook acts once; switch off; BAPS.
20. **Button send fails:** the text version goes out and typed "Yes" works.
21. **Late typed yes:** after 11 minutes asks again and removes nothing; after 25 hours is handled as today.
22. **Adding:** every §3.5 phrase and row; the list is never written.
23. **Hint:** the example is on the user's list and `matchRestrictionKeys` understands it, for every option and language; absent with the switch off or no foods.

## 13. Decisions (2026-12-15)

1. **Adding by typing:** recognised, and sent to the form. Writing it from chat: later.
2. **Confirm:** WhatsApp buttons, with typed Yes/No as a backup. (Changed after the UX review; it was typed only.)
3. **Ingredient names in native script:** later. Native-script yes/no words are in v1.
4. **Open forms:** expired on every successful typed removal (§7.3).
5. **Matching is generous,** because the user confirms, with the exclusions in §3.1.
6. **Sunset *reminder* phrases** belong to the reminders feature, not the list.
7. **Undo:** a button that keeps working, plus typed "undo" for 10 minutes.
8. **Only a clear yes counts.** "ok" and 👍 do not.
9. **Short confirmation.** One line and Undo. The full list lives in "my profile".
