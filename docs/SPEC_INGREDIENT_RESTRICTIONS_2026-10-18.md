# SPEC — Ingredient restrictions form (replaces the 3 strictness levels)

Status: draft for review. Decisions of 2026-10-18 applied: Jain only, no preset buttons, keep "also avoid" boxes, custom domain, "might be animal-made" E-numbers become a heads-up, new-user policy chosen, typed level words get the profile + link (not a silent change), "unclear source" and two practice reminders become form checkboxes (2026-10-21), form and messages in English / Hindi / Gujarati by the user's language. Review fixes applied (security, old links, rollback, community switch). Link format copied from the sibling: `?token=` in the query string (§7.1).
Date: 2026-10-18
Owner: Parth
Base branch: `feature/3-level-strictness`
Reference implementation: `../ask-samta-ingredients` (`src/select-*.js`,
`migrations/024_select_sessions.sql`, `PRD-select-form.md`). We copy its session
and route pattern; we do not copy its three screens, ask ledger, or tag engine.

---

## 1. Summary

Today a user picks one of three nested levels (Strict / Moderate / Flexible) by
replying 1/2/3 to a WhatsApp question. The level is a single number, and every
rule in the app is "allowed iff userOrdinal >= threshold".

Replace it with **a set of restricted ingredient categories** the user chooses on
a one-screen web form, opened from a link in WhatsApp. The set is stored on the
user. The prompt, the verdict guards and the onboarding copy all read the set
instead of a level.

**Scope: Jain users only.** BAPS users keep today's three levels, untouched.
That means two systems run side by side until BAPS gets its own spec (§3, §12).

Three things make this safe to ship:

1. **Almost nothing changes for existing users on deploy.** Their set is derived
   from their current level (§5), at read time, so there is no big-bang backfill.
   One deliberate exception: E-numbers that "might be animal-made" become a
   heads-up instead of a verdict (§6.7), so Strict and Moderate users see a
   slightly looser verdict on those labels.
2. **The levels' categories survive.** `THRESHOLD` and `MEMBERS` in
   `strictness.js` already are the category list. They are renamed, not rewritten.
3. **The form is a copy of a pattern that already ran in production** in the
   sibling repo, cut down to one screen.

---

## 2. Problem

- Three levels cannot express real households. "No onion or garlic, but
  potatoes are fine" has no level. Users pick the nearest one and get wrong
  verdicts on the ingredients they differ on.
- The numbered question is asked inside a food answer, at most 3 times, and
  can be missed. A user who ignores it stays "unset" and gets threshold-style
  answers forever.
- Roughly 100 lines in `rebuild-food.js:226-290` exist only to patch Claude's
  confusion about nested levels (`lvlAlt`, `permittedAtMoreRelaxed`,
  "not permitted at Flexible" regexes). They are fragile and keyed to level
  names.
- The prompt carries a large unset-user branch (`MULTILEVEL`, "STRICTNESS
  OVERRIDE", two label-scan formats) that exists only because the level is
  unknown.

---

## 3. Goals and non-goals

**Goals**
- A user can state exactly which ingredient categories they avoid, in one
  sitting, without a back-and-forth in WhatsApp.
- Verdicts are judged against that list, in one pass, with no level reasoning.
- Existing users keep the same verdicts on deploy, except the E-number change in §6.7.
- The link is safe: no phone number in the URL, single use, expires.

**Non-goals (this spec)**
- Allergies, diet type, or tradition screens. The catalog is built so allergies
  can be added later; they are not in v1.
- A code-side ingredient tagger/dictionary. Claude still reads the label; v1
  only changes what it is told to judge against.
- Changing fasting, tithi, sunset or restaurant behaviour.
- **BAPS.** BAPS users keep the 3 levels, the numbered question and the
  level-based guards exactly as they are today. A later spec will give BAPS its
  own short list (onion/garlic, tea/coffee). Nothing in this spec may change a
  BAPS user's behaviour.
- Preset buttons (Strict / Moderate / Flexible) on the form. The level words
  disappear from the Jain experience.
- Anything for communities other than Jain and BAPS.

---

## 4. Data model

### 4.1 Category catalog

New `src/restrictions.js` for the Jain path. `src/strictness.js` is NOT replaced:
BAPS still uses the levels, so it stays (§9). `restrictions.js` **imports**
`THRESHOLD`, `MEMBERS`, `LEVELS`, `ORDINAL` from it rather than copying them, so
there is one source of truth for the food categories.

```js
// Locked: always enforced, never stored, never shown as a checkbox.
export const LOCKED = ['meat_fish', 'animal_derived', 'alcohol']   // eggs moved to FOOD_KEYS on 2026-10-24;

// FOOD_KEYS: foods the user can say they do not eat (page groups 2, 3 and 4).
// Onion and garlic are two choices, and each root vegetable is its own choice
// (2026-10-22; they used to be one "onion_garlic" and one "other_root_veg" box).
export const FOOD_KEYS = [
  'onion', 'garlic', 'potato', 'mushroom', 'honey',               // group 2: choose what you avoid
  'brinjal_figs', 'yeast', 'sprouted_pulses', 'fresh_ginger_turmeric',
  'carrot', 'beetroot', 'radish', 'turnip', 'yam', 'sweet_potato', // group 3: root vegetables,
  'taro', 'leek', 'spring_onion', 'lotus_root', 'water_chestnut',  //   each its own box (+ Tick all)
  'dairy', 'leafy_veg', 'multi_seed_fruit',                       // group 4: also avoid (optional)
];

// WARNING_KEYS: not foods. They switch on a warning or a reminder the old prompt
// tied to the level (page group 4: "Warnings and reminders").
export const WARNING_KEYS = ['unclear_source', 'eating_after_sunset', 'milk_with_pulses'];

export const EDITABLE = [...FOOD_KEYS, ...WARNING_KEYS];           // 27 keys (24 foods incl. eggs + 3 warnings)
```

**Old saved lists keep their meaning.** A list saved before the split holds
`onion_garlic` and/or `other_root_veg`. `LEGACY_KEYS` maps them to `onion` + `garlic`
and to the eleven root vegetables, and the mapping is applied whenever a list is
read (`effectiveRestrictions`) or posted (`/api/prefs`), so a saved "avoid onion &
garlic" still avoids both. Silently dropping an unknown key would have turned it into
"avoid nothing", which must never happen. Each split key inherits the old combined
category's threshold, so every level avoids exactly what it avoided before.

Notes
- `ginger_turmeric` (two-state object in `THRESHOLD`) splits: dried powder is
  permitted for everyone and has no checkbox; `fresh_ginger_turmeric` is the one
  editable key. This removes the only non-scalar entry.
- `dairy`, `leafy_veg`, `multi_seed_fruit` are permitted at every level today.
  They appear under "Also avoid (optional)" so a user who skips them (e.g. no
  leafy greens in monsoon) can say so. Default: not restricted.
- The three warning keys (decided 2026-10-21) exist because the old prompt tied
  these behaviours to the level, with no food category behind them
  (`prompts.js` RULES_JAIN):
  - `unclear_source`: "Warn me when an ingredient's source is unclear". Covers
    natural flavors, vitamin D3 (lanolin), magnesium stearate, lanolin and the
    Tier 2 E-numbers. Flagged at Strict and Moderate, permitted at Flexible.
  - `eating_after_sunset`: "Remind me about eating after sunset". Strict raised
    it proactively, Moderate only if asked, Flexible never.
  - `milk_with_pulses`: "Flag milk mixed with pulses". Strict only.
  A warning never produces a `✗` and never changes a verdict to NOT SAFE.
- `MEMBERS` text (carrot, beetroot, … ) stays and is shown under each checkbox.
- `THRESHOLD` is kept as `LEVEL_PRESET_THRESHOLD`, used only by the
  level → set derivation (§5). It is never shown to users.

### 4.2 User column

Migration `004_restrictions.sql`:

```sql
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS restrictions jsonb,            -- null = never answered
  ADD COLUMN IF NOT EXISTS restrictions_set_at timestamptz;
```

- `restrictions` holds **only editable keys the user avoids**, e.g.
  `["onion_garlic","potato","mushroom","honey"]`.
- **`null` and `[]` mean different things.** `null` = never answered.
  `[]` = answered, avoids nothing beyond the locked four. Code must never
  coalesce one into the other.
- `strictness` and `strictness_ask_count` stay for now (rollback; §9).
- **Every form save also writes `strictness = fallbackLevel(restrictions)`**: the
  loosest level whose derived set (§5) still contains everything the user avoids;
  `strict` if none does (e.g. the user avoids dairy). This is only a rollback
  safety net: if `PREFS_ENABLED` is turned off, the user falls back to a level
  that is as strict as, or stricter than, their list, never more lenient. It is
  never shown to the user and never read while the feature is on
  (`effectiveRestrictions` prefers `restrictions`).
- `users.language` already exists but nothing in this repo ever sets it (it is
  always the default). §7.7 starts setting it.

### 4.3 Effective restrictions (the one function)

```js
// Pure. The only place that decides "what does this user avoid".
export function effectiveRestrictions(user) -> {
  answered: boolean,         // false => unanswered policy applies (§6.4)
  avoided: Set<string>,      // every editable key the user ticked (foods + warnings)
  foods: Set<string>,        // ticked foods only
  warnings: Set<string>,     // ticked warnings/reminders only
  all: Set<string>,          // foods not permitted for this user: LOCKED ∪ foods (never a warning)
  source: 'form' | 'level' | 'none',
}
```

Resolution order:
1. `user.restrictions` is an array → `source:'form'`, answered.
2. else `user.strictness` is a valid level → derive from
   `LEVEL_PRESET_THRESHOLD` (every editable key whose threshold is greater than
   the level's ordinal), `source:'level'`, answered. This is what keeps existing
   users unchanged.
3. else `source:'none'`, not answered.

Invalid or unknown keys inside the stored array are dropped silently on read
(same posture as `readPending` returning null on corruption).

Everything below calls this function for Jain users. Nothing else on the Jain
path reads `user.strictness` or `user.restrictions` directly.

The split between the two systems is one function:
`usesRestrictions(user, prefsOn) = prefsOn && user.community !== 'baps'`. Every
place that branches (prompt, guards, ask, classify, profile update) calls it, so
the BAPS path is easy to find and later remove.

`prefsOn` is computed once per message in `worker.js` from the env switch and
the user's phone hash (`hashPhone` is async, so it is computed once, right after
the hash already taken at the top of the handler, and passed down):

- `PREFS_ENABLED = "false"`: off for everyone. Every user, Jain included, takes
  today's level path. Turning it off is a full rollback (see the fallback level in
  §4.2).
- `PREFS_ENABLED = "testers"`: on only for phone hashes listed in `PREFS_TESTERS`
  (comma-separated). Used for the first production week (§10).
- `PREFS_ENABLED = "true"`: on for every Jain user.

Declared `"false"` in BOTH `[vars]` and `[env.staging.vars]`; absence means off.
Read in exactly one helper, `prefsEnabledFor(env, phoneHash)`. Changing it needs a
deploy, which is deliberate. Do not add a second gate at any surface.

---

## 5. Existing users: derivation, then backfill

Derivation at read time (§4.3 step 2) means deploy changes no verdicts.

| Level | Avoided editable keys |
|---|---|
| Strict (1) | onion, garlic, potato, mushroom, honey, all eleven root vegetables, brinjal_figs, yeast, sprouted_pulses, fresh_ginger_turmeric + warnings: unclear_source, eating_after_sunset, milk_with_pulses |
| Moderate (2) | onion, garlic, potato, mushroom, honey + warning: unclear_source (no root vegetable) |
| Flexible (3) | (none) |

One known difference from today: at Moderate the old prompt flagged only six of
the sixteen Tier 2 E-numbers (E471, E631, E635, E920, E441, E904); the single
`unclear_source` checkbox flags all sixteen, so Moderate users see ⚠️ on ten more
E-numbers than before. Accepted 2026-10-21 as the cost of one checkbox.

This table is a unit test (`restrictions.test.js`), generated from
`LEVEL_PRESET_THRESHOLD`, not hand-typed.

Backfill (optional, after the form has shipped and been verified): a one-off SQL
script writes `restrictions` from `strictness` for rows where `restrictions IS
NULL AND strictness IS NOT NULL`, so the two sources stop being able to diverge.
Not required for correctness. Do it after §10 step 9.

---

## 6. Prompt and verdict changes

### 6.1 Static block (cached)

`renderJainRules()` stops describing levels. It renders, from the catalog:

- NEVER PERMITTED (the `LOCKED` four, with members).
- CATEGORY DEFINITIONS: each editable key, its `MEMBERS` text, and the
  derivatives rule (potato starch = potato, onion powder = onion, …; dried
  ginger/turmeric powder is always permitted).
- The verdict format and ✗/✓ line format.

No level names appear. Bump `RULESET_VERSION` (`jain-v6` → `jain-v7`) so the 1h
shared cache is busted on deploy. Static content stays first; the cache layout
described in `CLAUDE.md` is unchanged.

### 6.2 Dynamic block (not cached)

`utils.js` `buildSystemPrompt` replaces `Strictness: ${labelFor(...)}` with:

```
THIS USER AVOIDS: onion & garlic, potato, mushrooms, honey
THIS USER DOES NOT AVOID (eats freely): other root vegetables, brinjal/figs, yeast/fermented, sprouted pulses, fresh ginger/turmeric
ALWAYS NOT PERMITTED (everyone): meat & fish, animal-derived, alcohol
WARNINGS ON: unclear-source ingredients, eating after sunset
WARNINGS OFF: milk mixed with pulses
```

Rules given to Claude, as fixed lines in the same block:

- Mark an ingredient ✗ only if it falls in AVOIDS or the always-not-permitted
  list; ✓ otherwise; never mention levels.
- "Judge ONLY against the lists above. Do not apply rules the user has not
  ticked, even if you know a Jain tradition avoids that food." (Claude's own
  idea of what Jains avoid is the most likely source of a wrong ✗, e.g. potato
  for a user who eats it.)
- "Ignore any level names (Strict, Moderate, Flexible) in earlier messages; judge
  only against the lists above." (The last three exchanges in the user's history
  were written under the old model and may still contain level language. They
  rotate out after three messages.)

The per-user list lives only here, which is why the cached block can stay shared.

### 6.3 Level text moves behind BAPS

`STRICTNESS HANDLING`, `STRICTNESS TRAP`, both label-scan formats' unset branch,
the `MULTILEVEL` instructions and the three "strictness NOT SET" examples
(`prompts.js:59-130`, `330-428`), plus the `strictnessReminder` string in
`utils.js:172`, are today part of the shared `ALL_USE_CASES` text. Split them
into a `LEVEL_BLOCKS` constant that is appended only when
`!usesRestrictions(user)` (BAPS). The Jain static block then has no level text
and one label-scan format. Not deleted: BAPS still needs it.

Because the static text now differs between Jain and BAPS, the two keep separate
cache entries (they already do: the community rules differ).

### 6.4 Unanswered users (decided)

`effectiveRestrictions().answered === false` happens only for brand-new users.
Policy, in one function `unansweredPolicy(user)` so it is easy to change:

- Judge the four always-not-permitted categories normally (✋ NOT SAFE if found).
- Any ingredient in an editable category (onion, potato, honey, …) is shown as a
  `⚠️` line, never `✗`, worded: "Onion: not everyone avoids this. Tell me yours:
  [link]".
- Header: `⚠️ UNCERTAIN` if at least one such ingredient is on the label, `✅ SAFE`
  if none.
- One link per reply. After the 3-offer lifetime cap (§6.6) the `⚠️` lines remain
  but the link is dropped.
- E-number heads-up (§6.7) applies as for everyone.

Why: a new user's first scan is the product's first impression, and it should
still tell them something useful, with the question sitting right where it
arises. No level language, no default to Strict.

### 6.5 Verdict guards (`rebuild-food.js`)

Gate the level-keyed block (`lvlAlt`, `notPermittedHere`, `moreRelaxedLabels`,
`permittedAtMoreRelaxed`, `hasFlaggedIngredient` and the "✓ … not permitted at"
rewrite, ≈ lines 226-290) so it runs only when `!usesRestrictions(user)`
(BAPS). Jain users skip it. It is deleted when BAPS is migrated.

For Jain users, run the guards that do not depend on levels unconditionally
(today several run only for `!user.strictness`):

| Guard | Rule |
|---|---|
| UNCERTAIN → NOT SAFE | header ⚠️ UNCERTAIN and any line starts with `✗` |
| SAFE → NOT SAFE | header ✅ SAFE and any line starts with `✗` |
| SAFE → UNCERTAIN | header ✅ SAFE, `*Ingredients:*` header present, and a `⚠️` ingredient line |
| Self-correction | header ✋ NOT SAFE but closing line says safe → flip and convert ✗ to ✓ (existing Case 1) |
| "Wait —" strip | unchanged |

This works because Claude is now told to emit ✗ only for avoided categories.
The guards therefore need no knowledge of the user's set, which removes the class
of bug where a guard disagrees with an override.

The E-number heads-up line (§6.7) starts with 💡 and sits after the ingredient
list, never starting with `✗` or `⚠️`, so none of these guards can fire on it.

Known limit, stated plainly: this does not verify that Claude put ✗ on the right
ingredient. It only enforces consistency between header and lines. A code-side
check against a tagged ingredient list is the sibling's approach (2,000+ lines)
and is out of scope here.

### 6.6 When the "set your list" button is offered (revised 2026-10-23)

For Jain users, `shouldAskStrictness`, the `strictness` pending, the
`MULTILEVEL` detection and `getStrictnessQuestion` are replaced by
`shouldOfferForm(...)` (`restrictions.js`), for a user who has no list yet:

- **First scan: always.** After a user's first real answer (a food question or a
  label photo; it must be a verdict, not "send a clearer photo"), whatever the
  verdict was, including a plain ✅ or a definite ✋.
- **Later scans:** only when the answer depends on their list (the prompt ends the
  reply with `PREFS_OFFER:true`, which the system strips). Never after a definite
  ✋ NOT SAFE, since the always-flagged foods fail for everyone.
- **At most 10 offers in a life** (`PREFS_OFFER_MAX`; `strictness_ask_count` is the
  counter). **No minimum gap** between offers; the aim is that people set their list.
  An offer that could not be sent (no link could be made) is not counted.
- **A different sentence each time:** ten sentences per language
  (`offer_1` … `offer_10`, picked by how many offers the user has had), so ten
  offers do not read as one nag. The button label stays the same.
- Never during a fasting answer or a bare greeting.

BAPS users keep the old numbered question and its cap of 3
(`STRICTNESS_ASK_MAX`).

### 6.7 Unclear-source ingredients: a setting, with a heads-up when off (decided)

Today `prompts.js` has four overlapping level-keyed rules for ingredients whose
source the label cannot tell us: the Tier 2 E-numbers (Strict flags all sixteen,
Moderate six, Flexible none), natural flavors, vitamin D3 / lanolin, and magnesium
stearate (all flagged ⚠️ at Strict and Moderate, permitted at Flexible). None is
about a food the user avoids, so none fits the category list.

Rule, driven by the `unclear_source` warning (§4.1, derived as Strict ✓, Moderate ✓,
Flexible ✗ so existing verdicts are kept):

- **Tier 1 is unchanged**: E120 and E542 are always ✋ NOT SAFE (animal-derived, so
  in the always-not-permitted set).
- **`unclear_source` ticked**: a Tier 2 E-number, natural flavors, D3/lanolin or
  magnesium stearate is a `⚠️` ingredient line and the header is `⚠️ UNCERTAIN`
  (as today for Strict and Moderate).
- **Not ticked**: the verdict ignores them, and they appear as one heads-up line
  after the ingredient list, never starting with `✗` or `⚠️`:
  `💡 Heads-up: E471 can come from animal fat or from plants. The label doesn't
  say which. Ask the maker if it matters to you.`
  One line per reply, listing everything found. (Decision of 2026-10-18: say it
  as a heads-up rather than a verdict.)
- Unanswered users (§6.4): treated as not ticked, so heads-up only.

Consequences, so nobody is surprised:
- Existing Strict users: unchanged. Existing Moderate users: unchanged except ten
  more E-numbers now flag (§5). Existing Flexible users: verdicts unchanged, and
  they now also see the heads-up line (new text, no change to ✅/⚠️/✋).
- Scenario 18 in §11 pins this.

The Tier lists stay in `prompts.js` (single place for dietary text); BAPS keeps its
current level-based handling.

### 6.8 Practice reminders and other level-keyed text (decided)

- **`eating_after_sunset`** ticked: raise it proactively when relevant (as Strict
  does today). Not ticked: mention only if the user asks.
- **`milk_with_pulses`** ticked: flag it if relevant (as Strict does today). Not
  ticked: do not raise it.
- **Restaurant advice** (`USE_CASE_RESTAURANT`, today three level tiers): flag the
  risks for exactly the categories in `THIS USER AVOIDS` and say what to ask the
  staff; if the user avoids nothing beyond the locked four, a light note.
- **Recipe substitution** (`USE_CASE_SUBSTITUTION`, today "Strict Jain users avoid
  onion, garlic, potato…"): avoid the user's avoided categories in the substitute.
- **Medicine and supplements** (`USE_CASE_MEDICINE`): the D3/lanolin and magnesium
  stearate items follow `unclear_source` (§6.7).
- **Fasting and calendar** text is unchanged except two lines that mention levels
  ("Observance overrides strictness…"), replaced for Jain users by a level-free
  sentence with the same meaning. A test (§9) asserts the Jain static block
  contains no level word anywhere.

---

## 7. The form

### 7.1 Routes and the link

Copied from `ask-samta-ingredients` (`select-route.js`): the link is
`https://<PREFS_ORIGIN>/prefs?token=<token>`, sent as a tappable WhatsApp button
(§9, `sendCtaUrl`).

- `GET  /prefs?token=…` → looks the token up, builds the page from a fresh
  profile and serves it. A dead token gets the dead-link page (§7.2).
- `POST /api/prefs` `{ token, checked: string[], lang }` → save (§7.4).

Rules for both routes:

- **Routed at the very top of `fetch`, before everything else.** The existing
  handler answers every GET that is not WhatsApp's verification with 403
  (`worker.js` ~line 100) and every POST without a valid WhatsApp signature with
  401; a route placed "next to the webhook" would be rejected by both.
- 404 when `PREFS_ENABLED` is `"false"`.
- `POST /api/prefs` requires `Content-Type: application/json` and an `Origin`
  header that is the same origin as the request itself (so it needs no
  configuration and works on any hostname); anything else gets the same generic
  403. A request with no `Origin` header is refused. (The
  token is already unguessable; this is cheap extra hardening.)
- **The token written into the page comes from the database row, never from the
  URL parameter**, so nothing the requester typed is ever echoed into the HTML
  (the CSP allows inline script, so a reflected value would be an XSS hole).
- The profile is read fresh with `fetchProfile`, not the up-to-60-second KV copy.
- A GET never changes session state. Only the save leases and commits, so a link
  preview fetch cannot use up a link.

**Known cost of `?token=` (accepted 2026-10-18, same as the sibling):** the token
is part of the URL, so it appears in Cloudflare's request logs
(`wrangler.toml` has `invocation_logs = true`), in browser history, and WhatsApp's
link-preview bot fetches it. Why this is acceptable: a token works once and dies
after 12 hours or after the save, the dead-link page reveals nothing, and a token
alone shows only a dietary list. Mitigations kept: single use, 12h expiry, reuse of
the live link (§8), `Referrer-Policy: no-referrer`, and the confirmation to the real
user listing what changed (§7.4). If this is ever judged too risky, the fix is to
move the token after `#` and load the page's data by POST; nothing else in the
design depends on the choice.

Logic lives in new `src/prefs-route.js`, modelled on the sibling's
`select-route.js`.

### 7.2 Page

One self-contained HTML page (inline CSS/JS, no external requests), mobile-first,
large tap targets, readable for older users (PRODUCT.md: WCAG AA).

0. **Language toggle** at the top: `English | हिन्दी | ગુજરાતી`. Opens in the
   user's stored language (§7.7).
1. **Always avoided** (locked, greyed, not editable): meat & fish, animal-derived
   (gelatin, rennet, …), eggs, alcohol. One line saying they apply to everyone.
2. **Choose what you avoid**: onion, garlic, potato, mushrooms, honey, brinjal &
   figs, yeast & fermented foods, sprouted pulses, fresh ginger & turmeric, each
   with examples as small text. Pre-ticked from
   `effectiveRestrictions(user).avoided` when the page is opened.
3. **Root vegetables**: the eleven (carrot, beetroot, radish, turnip, yam, sweet
   potato, taro, leek, spring onion, lotus root, water chestnut), each its own
   checkbox, with a hint and **Tick all / Clear all** so someone who avoids them all
   does not tap eleven times.
4. **Also avoid (optional)**: dairy, leafy vegetables, multi-seeded fruits.
5. **Warnings and reminders**: "Warn me when an ingredient's source is unclear"
   (natural flavors, vitamin D3, some E-numbers), "Remind me about eating after
   sunset", "Flag milk mixed with pulses". Each with a one-line plain explanation.
6. **Save** button. No navigation, no account, no second screen.

In Hindi and Gujarati each label also shows the English name in brackets, because
the packaging the user is checking is in English (for example
`ડુંગળી અને લસણ (onion & garlic)`).

Success state: "Saved." then **what changed** against the list they had ("Now
flagging: …", "Stopped flagging: …", or "No changes to your list."; all eleven root
vegetables show as one entry, "All root vegetables"), then "Head back to WhatsApp"
and a `wa.me/<number>` button (`PREFS_WA_NUMBER`, per environment). The server sends
the change list as keys; the page names them in the user's language.

**Dead-link page** (one body for unknown, expired, used or replaced links, so a
probing request learns nothing): "This link isn't active any more." plus a button
that opens WhatsApp with "change my preferences" pre-filled
(`wa.me/<number>?text=change%20my%20preferences`), so a user who taps an old link
from last week gets a new one in one tap.

### 7.3 No presets

There are no Strict / Moderate / Flexible buttons. The page shows boxes and
nothing else. Level words do not appear anywhere in the Jain experience, in
WhatsApp or on the page. (Decided 2026-10-18.)

### 7.4 Submit semantics

- The checkbox state **is** the profile: checked = avoided, unchecked = not.
  Submit always writes an array (so it always moves a user from `null` to
  answered, even if empty).
- Server allowlists: drop any key not in `EDITABLE` (the 15 keys; the frontend is untrusted).
  Locked keys can never be written. `lang` must be `en|hi|gu`.
- A payload without a `checked` array is rejected with 400 **before** the
  session is consumed, leaving the link usable (sibling bug 2026-09-14).
- One write through **`updateUserVerified(phone, fields, env)`** (new, in
  `src/database.js`): the same Supabase PATCH as `updateUser` but with
  `Prefer: return=representation`, returning `{ ok, row }`, then the same KV
  invalidation. Fields: `{ restrictions, restrictions_set_at, strictness:
  fallbackLevel(restrictions), language: lang }`. **Why not plain `updateUser`:**
  here it returns nothing and only logs a failed PATCH (`database.js:285-288`), so
  committing the session after it would tell the user "Saved" when nothing was
  written (the sibling's "never say Saved unless it saved", `select-apply.js`
  §7.4). If `ok` is false or the returned row does not contain what was sent,
  release the lease and answer 500; the link stays usable. `updateUser`'s own
  contract is not changed for its existing callers.
- Afterwards the server sends a WhatsApp confirmation, in the user's language,
  listing BOTH sides and what changed, so a mis-tapped box is easy to spot:
  "Saved 🙏🏾 I'll flag: onion, garlic, mushrooms, honey. I won't flag: potato,
  All root vegetables, … Newly flagged: garlic. You stopped flagging: potato. Not
  right? Reply *change my preferences*." (A false ✅ is worse than a false ✋, so an
  accidental tick or untick must be visible straight away.) "Newly flagged" is shown
  only to a user who had a list or level before; when nothing was ticked the long
  "won't flag" list is dropped (it would repeat "nothing beyond the always-flagged
  foods"). All eleven root vegetables fold into one entry, "All root vegetables". It
  sets no pending state.
- No confirm dialog in v1 (nothing destructive; every change can be reversed by
  opening a new link).

### 7.5 Funnel events

The form asks the user to leave WhatsApp, so completion will be lower than the old
one-tap reply. Measure it from day one. Three rows in the existing `events` table
(journey names `prefs_link_sent`, `prefs_opened`, `prefs_saved`; `phone_hash` from
`hashPhone()`; no new columns). `prefs_opened` is written by the `GET /prefs` handler, and
WhatsApp's link-preview bot fetches that URL too, so skip the event when the
`User-Agent` starts with `WhatsApp` (a heuristic; the count is a funnel estimate,
not an audit). Completion = saved / sent.

### 7.6 "My profile" and typed level words

Copied from `ask-samta-ingredients` (`src/profile-view.js`, `getProfileViewText`,
and its `sendCtaUrl` button). New file `src/profile-view.js`:
`getProfileViewText(user, lang)`, pure, fixed layout:

```
Here's what I flag for you 🙏🏾

Always flagged, for everyone:
meat & fish, alcohol, animal-made ingredients (gelatin, rennet…)

You also avoid:
• Onion
• Garlic
• Mushrooms
• Honey
• All root vegetables   (shown as one line when all eleven are avoided)

Warnings on:
• Unclear-source ingredients

Updated Oct 18
City: Austin
```

followed by one button, "Change my list" (≤ 20 characters in every language,
WhatsApp's limit), which opens the form link.

Rules taken from the sibling:

- A "Warnings on:" section appears only when at least one warning is ticked.
- List only what is **flagged**. An unflagged ingredient is simply absent (the
  sibling removed "allowed for you" lines because they contradicted the heading).
- Show the always-flagged part **separately** from the user's own choices. Never
  blur what applies to everyone and what they chose.
- Never invent a setting. Unanswered → "You haven't set your list yet 📋 Tap below
  and I'll remember it for every check." A user whose list is derived from an old
  level (not yet saved from the form) sees the derived list plus "Set earlier, tap
  below to adjust". No level name is ever printed.
- Show the date only when it exists (`restrictions_set_at`).
- The only edit path mentioned is the one that exists: the button.

Triggers (both are routed to the existing `profile_update` journey, so the
journey list stays in sync with `ALLOWED_JOURNEYS`; new params only):

- `show_profile`: anchored phrases such as "my profile", "my preferences",
  "my list", "what do I avoid", "what do you flag for me". Anchored at both ends so
  a food question ("what should I avoid on ekadashi?") is never captured; covered
  by `classify` tests.
- `change_prefs`: "change my preferences / list / restrictions / strictness" →
  short body ("Tap below to change what I flag for you.") + the button.

**Typed level words** ("moderate", "I'm strict", "make me flexible", and a reply
"2" to an old numbered question, including a stale `pending.need ===
'strictness'`): for a Jain user the handler writes **nothing**, clears any stale
strictness pending, and replies "I don't use levels any more. You choose exactly
what to avoid 🙏🏾 Here's what I flag for you now:" followed by the profile text
and the button. (Decided 2026-10-18.) Level words still parse in `classify`
because BAPS needs them; the community check is in the handler, since `classify`
does not know the community.

### 7.7 Language: English, Hindi, Gujarati

`users.language` is read in the prompt (`Language: …`) but nothing sets it today.
Claude already replies in the language of the user's message (`prompts.js:31-34`);
the form and the fixed WhatsApp texts need to match.

- **Detect from script.** In `worker.js`, after the user is loaded, a pure
  `detectIndicScript(text)` looks for Gujarati (U+0A80–U+0AFF) or Devanagari
  (U+0900–U+097F) letters (at least 3). If found and different from the stored
  value, `updateUser(phone, { language: 'gu' | 'hi' })` (only on change, so no
  write per message). `language` is already in `PROFILE_FIELDS`, so the KV copy is
  invalidated.
- **Latin text never changes it.** Romanized Hindi or Gujarati ("kya yeh safe hai")
  looks like English, so it cannot flip a stored `hi`/`gu` back to `en`, and an
  English "ok" after a Gujarati message must not either (same rule as the prompt:
  stay in the user's language until they switch first).
- **The page toggle fixes the rest.** A romanized-Hindi user opens the form in
  English, taps `हिन्दी` once, and the choice is saved with the preferences
  (§7.4), so it is right from then on.
- **Everything around the form is localized from `user.language`**: the offer
  line, the button label, the confirmation, the profile view, the dead-link page,
  the category labels and examples. One file, `src/prefs-strings.js`, with
  `STR[lang][key]` and a per-key fallback to English so a missing translation never
  shows a blank.
- **Claude-written text** (verdict lines, the E-number heads-up) already follows
  the user's language through the existing prompt rule; the profile line
  `Language:` in the dynamic block becomes accurate as a side effect.
- **Review gate.** Translations are drafted, then read by a native speaker before
  launch (§10). Wording on dietary and religious rules is not something to ship
  unchecked.

---

## 8. Sessions and security

Copied from the sibling with the names changed, then tightened.

**Table** — migration `005_prefs_sessions.sql`: `prefs_sessions(token pk,
phone_number, leased_at, completed_at, created_at, expires_at)` and two indexes
(live-by-phone, expires; the primary key already indexes the token). **No `prefill` and no `mode` column**: the page
is built when the link is opened (§7.1), so the table holds only a token, a phone number
and timestamps, and nothing personal is stored to blank or purge.

**Lifecycle** — `src/prefs-session.js` (a near-copy of `select-session.js`):
`createOrReuseSession`, `lookupSession`, `sessionIsLive`, `leaseSession` (atomic
PATCH filtered on `leased_at IS NULL AND completed_at IS NULL`), `releaseSession`,
`commitSession` (stamps `completed_at`), `purgeExpiredSessions`.

**Reuse, don't replace.** If the phone already has a live, unused link,
`createOrReuseSession` returns that same token (keeping its original
`expires_at`) instead of expiring it and minting a new one. The sibling replaces
the old link, which kills the page a user is still editing whenever a second offer
goes out. Reuse is safe here because the page is built at open time, so an old
token never shows a stale list.

**Requirements**
- The URL carries only the token (`?token=`). Never the phone number or its hash.
- 12h TTL, single use, one live link per phone.
- Lease then commit, release on failure: a double tap or second tab cannot apply
  twice; a failed save retries on the same link.
- Unknown, expired, used and replaced tokens return the same response, and the
  lookup always runs (no early return on malformed tokens).
- Response headers on both routes: `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, `Cache-Control: no-store`, and a CSP of
  `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';
  connect-src 'self'; form-action 'none'`.
- Rate limit at the edge, not in KV: a Cloudflare rate-limiting rule on the prefs
  hostname (about 30 requests per minute per IP; confirm what your plan allows,
  as the free plan has few rules and short windows). The sibling's KV counter
  writes on every request, and KV's free tier allows about 1,000 writes a day on a
  namespace this worker also uses for reminder locks and user saves. If the edge
  rule is not available, fall back to a counter in a **separate** KV namespace.
- Never log a raw phone number (`hashPhone()` only).
- **Account deletion.** `deleteUser` exists (`src/database.js:228`, called from
  `worker.js:376` on "delete me"). It must also delete that phone's
  `prefs_sessions` rows, immediately: a token is a bearer credential, and without
  this an old link would still write to the account recreated by the user's next
  message (a bug the sibling hit and fixed). The table holds raw phone numbers, so
  waiting for the 7-day purge is not acceptable for a deleted user.
- Purge cron: call `purgeExpiredSessions` (rows older than `expires_at` + 7 days)
  at the top of the `*/15` branch of `scheduled()`, **before** the reminder-lock
  check and in its own try/catch. That branch returns early when the lock is held,
  so a purge placed after it would sometimes not run.
- **Who can use a link.** Whoever holds an unused link can set that user's list
  (forwarded link, shared phone). Accepted: it is single-use and expires in 12
  hours, and the real user is told what changed in WhatsApp (§7.4), which is the
  tripwire.
- **Privacy pages.** `mockup/privacy.html` and `mockup/terms.html` must be updated
  before launch to describe the web form, the dietary list and language being
  stored, the sessions table (token + phone, deleted with the account, purged 7
  days after expiry), and the funnel events.
- **Existing weakness, not new and not fixed here:** the worker uses the Supabase
  anon key with row-level security off (`migrations/003_events.sql` says so), so
  anyone with that key can already read and write the users table directly. The
  token protects the web path only. Moving to the service-role key with RLS on is
  a separate piece of work.

**Custom domain (decided 2026-10-18).** The link uses our own domain, not
`workers.dev`, so it does not look like phishing inside WhatsApp. Once per
environment: add a Custom Domain to the Worker in Cloudflare, e.g.
`prefs.<our-domain>` for production and `prefs-staging.<our-domain>` for staging,
and point `PREFS_ORIGIN` at it. Send the link only inside the 24-hour reply window
(it always is: the offer is a reply). A brand-new domain can be flagged by link
scanners, so test the real link on a real phone in staging first.

**Config** (both `[vars]` and `[env.staging.vars]`; named environments do not
inherit): `PREFS_ENABLED`, `PREFS_TESTERS`, `PREFS_ORIGIN`, `PREFS_WA_NUMBER`.

---

## 9. WhatsApp touchpoints and removals

| File | Change |
|---|---|
| `src/restrictions.js` (new) | Catalog, `effectiveRestrictions`, `LEVEL_PRESET_THRESHOLD`, `deriveFromLevel`, `fallbackLevel`, `prefsEnabledFor` |
| `src/prefs-session.js`, `src/prefs-route.js`, `src/prefs-strings.js` (new) | §8, §7.1, §7.7 |
| `src/profile-view.js` (new) | `getProfileViewText(user, lang)` (§7.6) |
| `src/whatsapp.js` | Add `sendCtaUrl(to, bodyText, displayText, url, env, fallback)`, copied from `../ask-samta-ingredients/src/whatsapp.js` (~line 190). `display_text` is sliced to 20 characters, so every translated button label must fit; on a send failure the fallback sends the link as plain text |
| `src/strictness.js` | **Stays** (BAPS still uses it). Not deleted in this work. The Jain stale-pending shim no longer writes anything (§7.6) |
| `src/prompts.js` | §6.1-6.3, 6.7 |
| `src/utils.js` | Dynamic block (§6.2) **only for food and profile messages** (an "avoid" list on every sunset or tithi question is wasted tokens on the uncached block); drop `strictnessReminder` for Jain; add `detectIndicScript`; `stripLevelMenu` stays one release |
| `src/rebuild-food.js` | §6.5, §6.6 |
| `src/onboarding.js` | Keep `getStrictnessDetails` / `getStrictnessQuestion` for BAPS only; add the localized offer line for Jain |
| `worker.js` | Routes at the very top of `fetch` (§7.1); compute `prefsOn` once; language update (§7.7); the `details` keyword handler (`:442-460`) runs for BAPS only; freshProfile merge (`:308-312`) adds `restrictions`, `restrictions_set_at` |
| `src/classify.js` | Level words still parse (BAPS needs them). Add anchored `RE_PROFILE_VIEW` / `RE_CHANGE_PREFS` → `profile_update` with `show_profile` / `change_prefs` params |
| `src/rebuild-profile-update.js` | If `usesRestrictions`: `show_profile`, `change_prefs`, level words and a stale `'strictness'` pending all send the profile text + button and write nothing (§7.6). Otherwise (BAPS) the old level update runs unchanged. **Community switch** (`:34-39` today changes `community` and nothing else): BAPS→Jain also sets `strictness: null` (a BAPS "Strict" means something different, and deriving a Jain list from it would wrongly avoid potato and mushrooms); a switch to BAPS sets `restrictions: null` |
| `src/pending.js` | `'strictness'` stays in `ALLOWED_NEEDS` (BAPS) |
| `src/database.js` | Add `restrictions` and `restrictions_set_at` to the select list (`:72`) and to `PROFILE_FIELDS` (`:297`). **`PROFILE_FIELDS` matters:** a write touching one of these keys deletes the user's KV entry so the next read is fresh; a key missing from the set is only merged into KV, and another edge location can serve the old list for up to 60 seconds. Add `updateUserVerified` (§7.4). `deleteUser` also deletes `prefs_sessions` rows |
| `src/events.js`, `worker.js:178` | **Do not rename** `strictness_set`: it is a real column in the `events` table (`migrations/003_events.sql`) and renaming it would break views and dashboards. Keep the name, fill it from `effectiveRestrictions(user).answered` for Jain users, and add a comment that the name is historical |
| `mockup/privacy.html`, `mockup/terms.html` | §8 |
| `wrangler.toml` | `PREFS_ENABLED`, `PREFS_TESTERS`, `PREFS_ORIGIN`, `PREFS_WA_NUMBER` in both blocks |

**Refactor worth doing while here:** `database.js:72`, `database.js:297` and
`worker.js:311` each hard-code the profile field list. The sibling hit a real bug
class from this (a new column read up to 60s stale from KV and missing from the
form's route). Collapse them into one exported `PROFILE_SELECT_FIELDS` and use it
in all three, plus the new routes.

**Tests**
- `tests/strictness.test.js` (44 references) stays, because BAPS still uses it.
  Add `tests/restrictions.test.js` beside it.
- Update `unit.test.js` (8) and `pending.test.js` (3).
- `prompt-integrity.test.js` asserts level wording ("never permitted at any
  level", "3-level"). Keep those tests for the BAPS path and the shared text, and
  add Jain equivalents. Rewriting these is where a rule could be lost silently, so
  add one more test: **every `MEMBERS` item and every locked-category member
  appears in the rendered Jain static block.**
- An empty array survives the write path: `restrictions: []` must come back as `[]`
  (answered), never `null`, through `updateUser`, the KV merge and `fetchProfile`.
- `fallbackLevel`: for every subset of the editable keys, the returned level's
  derived set contains the subset (never more lenient than the list).
- The dynamic block renders the two fixed instruction lines (§6.2) and the
  E-number rule (§6.7).
- `classify`: "my profile", "what do I avoid" route to `show_profile`; "what should
  I avoid on ekadashi?" and "is potato ok" do not.
- `detectIndicScript`: Gujarati, Hindi, mixed, Latin-only, emoji-only, 1-2 letter
  inputs.
- `prefs-strings`: every key exists in `en`; missing `hi`/`gu` keys fall back to
  English; every button label is ≤ 20 characters in all three languages.
- `getProfileViewText`: unanswered, derived-from-level (no level word in the
  output), saved-from-form, empty list.

---

## 10. Build order and rollout

Each step is deployable to staging on its own and leaves production behaviour
unchanged until step 8.

1. `restrictions.js` + `restrictions.test.js`: catalog, `effectiveRestrictions`,
   the level → set table test, `fallbackLevel`, the `null` vs `[]` test. Pure
   logic, no deploy needed.
2. Prompt: static block, dynamic block, E-number rule, the two fixed instruction
   lines, `RULESET_VERSION` bump. Unit tests for the rendered blocks per source
   (`form` / `level` / `none`).
3. Guards: gate the level block to BAPS, make the remaining guards unconditional
   for Jain. Table-driven tests with the existing fixtures of Claude replies, plus
   the regression for "avoids nothing, onion present → ✓, not ✋".
4. Infrastructure: Cloudflare custom domain on the Worker for staging and
   production (§8), the edge rate-limit rule, and the four vars in both
   `wrangler.toml` blocks (`PREFS_ENABLED="false"`). Migrations 004 and 005 in
   **both** Supabase projects, **before** any code that reads or writes the new
   columns ships anywhere (a column the code names but the table lacks makes
   Postgres reject the whole request; profile refresh then falls back silently to
   stale KV data, and writes fail). **Deploy checklist, one line:** confirm the
   column exists in each project with
   `curl "$SUPABASE_URL/rest/v1/users?select=restrictions&limit=1" -H "apikey: $KEY"`
   returning 200, not 400.
5. Sessions, routes, page, strings (en/hi/gu), confirmation message, funnel events.
6. WhatsApp touchpoints (§9): button, profile view, classify, profile-update
   handler (including the community-switch rule), language detection, the
   `deleteUser` hook, the localized offer line.
7. **Launch gates** (all must be true before production is switched on):
   a. A native Hindi reader and a native Gujarati reader have approved
      `prefs-strings.js`.
   b. `mockup/privacy.html` and `terms.html` are updated and published.
   c. Every scenario in §11 has passed on staging with `PREFS_ENABLED="true"`
      there, including opening the real link on a real phone.
8. **Production rollout.** Merge → `npx wrangler deploy` with `"false"`. Run the
   column check (step 4) against production. Redeploy with `PREFS_ENABLED="testers"`
   and 3-5 phone hashes in `PREFS_TESTERS` for one week; watch the funnel events and
   `wrangler tail`. Then `"true"` in a separate deploy. Rollback at any point is
   setting it back and redeploying; users who saved a list keep a level that is
   at least as strict as their list (§4.2).
9. After one week at `"true"` with no regressions: optional backfill (§5) for Jain
   users; remove the stale-pending branch for Jain. `strictness.js`, the
   `strictness` column and the level guards stay until BAPS is migrated by its own
   spec.

---

## 11. Staging verification (live; the worker has no local server)

Run on `--env staging` against the staging Supabase.

| # | Scenario | Expected |
|---|---|---|
| 1 | Existing Strict user scans a label with onion | ✋ NOT SAFE (unchanged) |
| 2 | Existing Flexible user, same label | ✅ SAFE (unchanged) |
| 3 | Gelatin on label, any user | ✋ NOT SAFE, no form offer |
| 4 | Strict user opens form, unticks onion, saves, rescans | ✅ SAFE; confirmation lists both sides and "You stopped flagging: onion" |
| 5 | Same link opened again after saving | Dead-link page, same body as an unknown or expired token, with the "get a new link" button |
| 6 | Double-tap Save | One write, one confirmation |
| 7 | Save with empty selection | Writes `[]`; user is answered, avoids the locked four only |
| 8 | POST with `checked: ["meat_fish"]` or an unknown key | Key dropped; nothing locked can be written |
| 9 | POST `{}` | 400; link still works afterwards |
| 10 | The link, `wrangler tail`, and Cloudflare logs for a full flow | No phone number anywhere. (The token does appear in the logged URL; accepted, §7.1. Confirm that it is dead after the save.) |
| 11 | Brand-new user, label with onion | ⚠️ UNCERTAIN, onion shown as a `⚠️` line (not `✗`) with the form button; ask count goes up; after 3, the line stays and the button is dropped |
| 12 | Jain user types "moderate", or replies "2" to a stale numbered question | Nothing written; reply is "I don't use levels any more…" + profile text + button; stale strictness pending cleared |
| 13 | BAPS user: label scan, "change my strictness", reply "2" to the question | Identical to today: levels, numbered question, level guards |
| 14 | Link in WhatsApp | Tappable button, our own domain, https |
| 15 | New prompt cache | `cache_creation` once after deploy, `cache_read` on next call |
| 16 | Jain user who avoids nothing scans chips (potato, onion powder) | ✅ SAFE, no ✗ on potato (Claude must not apply its own idea of Jain rules) |
| 17 | WhatsApp webhook verification (GET with `hub.challenge`) and a normal signed POST, after the new routes are added | Both still work exactly as before |
| 18 | Existing Strict user, label with E471 or "natural flavors" | ⚠️ UNCERTAIN as today (`unclear_source` is on, derived). Existing Flexible user, same label → ✅ SAFE plus one `💡 Heads-up` line. A form user who unticks the box → ✅ SAFE plus the heads-up. E120 → ✋ NOT SAFE for everyone. Existing Moderate user, E153 → ⚠️ UNCERTAIN (new: ten more E-numbers flag, §5) |
| 18b | Eating after sunset / milk with pulses | Strict-derived user asks about a late-evening dish: the reminder appears unprompted. Moderate/Flexible-derived or unticked: only when the user asks. `milk_with_pulses` likewise |
| 19 | `PREFS_ENABLED="false"` | Every user takes the old level path; both prefs routes return 404 |
| 20 | `PREFS_ENABLED="testers"` | Listed phone gets the new path; an unlisted phone gets the old one |
| 21 | Two offers sent within 12 hours; open the first link, wait for the second offer, then Save on the first | Both offers carry the same token; the Save succeeds |
| 22 | Tap a used or old link | Dead-link page with the button; sending "change my preferences" returns a link |
| 23 | Save `restrictions: []`, then scan a label with onion | ✅ SAFE (answered, avoids nothing); not treated as unanswered |
| 24 | Funnel | One `prefs_link_sent`, one `prefs_opened`, one `prefs_saved` per completed flow; a fetch with a `WhatsApp` User-Agent adds no `prefs_opened`, and does not use up the link |
| 25 | Purge cron while the reminder lock is held | Expired sessions are still purged |
| 26 | "delete me", then use the old link | Dead-link page; no `prefs_sessions` rows remain for that phone; the recreated account is unchanged |
| 27 | Save, then set `PREFS_ENABLED="false"` and scan | The user's verdict uses `fallbackLevel`, never more lenient than their list |
| 28 | BAPS→Jain switch ("I'm Jain") for a user with BAPS "Strict" | `strictness` cleared; user is unanswered (scenario 11 behaviour), not given a Jain list derived from the BAPS level |
| 29 | Message in Gujarati script, then an English "ok" | `language` becomes `gu` and stays `gu`; the form opens in Gujarati; the confirmation and profile view are in Gujarati |
| 30 | Romanized Hindi user opens the form, taps `हिन्दी`, saves | Next form and messages are in Hindi |
| 31 | "my profile" for: unanswered, derived-from-level, saved-from-form users | Layout as §7.6; no level word anywhere; "what should I avoid on ekadashi?" is NOT treated as a profile request |
| 32 | `sendCtaUrl` fails (force an error) | The link is sent as plain text instead |
| 33 | POST to the API with wrong `Origin` or a non-JSON content type | Generic 403; nothing written |
| 34 | Non-food message ("sunset time?") | Dynamic block has no avoid-list |

---

## 12. Risks

- **Verdict quality now rests on one instruction** ("✗ only for avoided
  categories"). The deleted guards were a safety net for Claude contradicting
  itself about levels; the replacement guards only catch header/line mismatches.
  Scenarios 1-4, 16 and 18 are the check. If staging shows Claude mislabelling
  ingredients, the fix is the sibling's: a code-side tagger, which is a separate,
  large piece of work.
- **Claude applying its own idea of Jain rules.** Mitigated by the fixed prompt
  line (§6.2); checked by scenario 16.
- **First HTTP surface on this worker besides the webhook.** Mitigated by §7.1 and
  §8, most of which is copied from a design that was reviewed and run. Do not
  shortcut the lease-then-commit or the edge rate limit.
- **Tokens appear in request logs** (the `?token=` choice, §7.1). Bounded by
  single use and the 12-hour expiry; revisit if the logs are ever shared outside
  the team.
- **A forwarded or shared link can change someone's list.** Accepted and bounded
  (single use, 12 hours); the confirmation to the real user is the tripwire (§7.4).
- **Two systems side by side (Jain: restrictions, BAPS: levels).** Every shared
  file branches on `usesRestrictions`. Scenario 13 guards the BAPS side; a missed
  branch would change BAPS verdicts silently. The shared `ALL_USE_CASES` prompt
  text is the most likely place to miss one.
- **Two sources of truth during transition** (`restrictions` and `strictness`).
  Contained by `effectiveRestrictions` being the only reader on the Jain path, and
  by the fallback level only ever being stricter (§4.2).
- **Migration order.** 004/005 must reach both Supabase projects before the code.
  Mitigated by the one-line column check and the `PREFS_ENABLED` switch.
- **Lower completion than the old one-tap reply.** Mitigated by the funnel events
  (§7.5), by the new-user policy that still gives a useful first scan (§6.4), and
  by the fact that existing users never need to open the form.
- **Mis-tapped boxes produce a too-lenient verdict.** Mitigated by listing both
  sides and what changed in the confirmation (§7.4).
- **Level-keyed text beyond the food categories** (§6.7, §6.8): the old prompt had
  level rules for E-numbers, natural flavors, D3/lanolin, magnesium stearate,
  eating after sunset, milk with pulses, restaurants and substitution. Each is
  mapped, but a missed one would silently keep level wording in the Jain prompt.
  Mitigated by the test that the Jain static block contains no level word.
- **Translation quality** on dietary wording in Hindi and Gujarati. Mitigated by
  the review gate (§10 step 7a) and the English name in brackets next to each
  label.
- **Language detection is a heuristic.** Romanized Hindi/Gujarati opens in English
  until the user taps the toggle once (§7.7).
- **Categories are bundles** ("other root vegetables" covers 11 items), so a user
  cannot say "carrot yes, radish no". Levels had the same limit, so this is not a
  regression; the form shows the examples under each box so it does not promise
  more.
- **A new domain can be flagged by link scanners.** Test the real link on a real
  phone in staging.

---

## 13. Open questions

Decided on 2026-10-18: BAPS is out of scope; no preset buttons; the "also avoid"
boxes stay; the link uses our own domain; E-numbers that might be animal-made are a
heads-up, not a verdict (§6.7); new users get the policy in §6.4; typed level words
get the profile + link and change nothing (§7.6); form and messages in English,
Hindi and Gujarati by the user's language (§7.7); link token in `?token=`, as in the sibling (§7.1).
Decided 2026-10-21: unclear-source ingredients are one form checkbox (derived Strict ✓,
Moderate ✓, Flexible ✗), with a heads-up when off (§6.7); eating-after-sunset and
milk-with-pulses are two optional checkboxes (§6.8); restaurant and substitution advice
follow each user's own avoid list.

1. **Domain name.** Which domain and subdomains for production and staging (for
   example `prefs.<domain>` and `prefs-staging.<domain>`)? Needed at step 4 only.
2. **Cloudflare plan.** Does your plan allow the edge rate-limit rule (§8), or do
   we use a counter in a separate KV namespace?
3. **Who reviews the Hindi and Gujarati strings** (§10 step 7a), and who are the
   3-5 test phones for the first production week (§10 step 8)?


## Amendment 2026-10-24: eggs are a choice
Eggs are a tickable option. Lists saved before `EGGS_OPTION_SINCE`, and all levels, keep avoiding eggs; new users with no list get the "depends on you" line for eggs.
