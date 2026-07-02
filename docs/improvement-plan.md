# Samta — Engineering & UX Improvement Plan

Source: code review of 2026-07-02 (Part 1 = engineering, Part 2 = conversational UX).
Each section below is scoped as ONE pull request. Order matters — dependencies noted.
Workflow per CLAUDE.md: feature branch → `npx wrangler deploy --env staging` → live-test
with a test phone number → PR → merge → prod deploy.

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done

---

## PR-1 `[~]` Quick hardening (built on `feature/pr1-pr2-hardening-events`, deployed to staging — pending live verification)

**What to fix**
1. Remove the `test_reminders` debug endpoint (`worker.js` ~lines 116–136). Marked
   "TEMPORARY — REMOVE after testing"; it can seed reminders and trigger dispatch in prod.
2. Await the dedup KV write. `ctx.waitUntil(env.KV.put('seen:…'))` (`worker.js` ~190)
   means a fast Meta retry can arrive before the key lands → double-processing.
   Change to a plain `await` (one KV write, ~10ms).
3. Hash phone numbers in ALL logs. `hashPhone()` exists in `worker.js` but
   `database.js`, `reminders.js`, `rebuild-city-journey.js` log raw `phone=${phone}`.
   Move `hashPhone` to `utils.js`, use it at every log site. (We ship a privacy
   policy; logs should match it.)
4. `callClaude` error sentinel. On API failure it currently returns a friendly
   *string* — which then flows through the verdict-correction regexes and is saved
   into `history_1_a` as if Claude said it. Change to return `null` on any failure;
   callers send the apology themselves and SKIP history write + pending write.
5. Centralize model/pricing constants. Model ID and per-token prices are hardcoded
   in `claude.js`, with a comment-coupled invariant (cache TTL multiplier 1.25 vs 2
   depends on `utils.js`). Put `MODEL_ID`, `PRICES`, `CACHE_TTL` in one exported
   const object in `claude.js`; `utils.js` imports `CACHE_TTL` from it.

**How to build**
- (4) is the only one with real surface. Call sites (verified by grep):
  `rebuild-food.js` (3 sites: identify call, retry call, main call),
  `rebuild-sunset.js:46`, `rebuild-tithi.js:42`, `route-fallback.js:29`.
  route-fallback already treats junk as `null` — returning `null` there is free.
  For the three journey handlers: `if (response === null) { await sendMessage(phone,
  FALLBACK_APOLOGY, env); return true; }` before any correction/history logic.

**What would break / look out for**
- (4) rebuild-food image Branch A/B logic branches on the *content* of `firstReply`
  (`startsWith('PRODUCT:')`, `cantReadIngredients` regex). A `null` must short-circuit
  BEFORE those checks or you get `TypeError: Cannot read properties of null`.
- (2) adds ~10ms to every request — acceptable; do NOT move the dedup read.
- (3) keep ONE canonical hash function; two different truncations would make log
  correlation impossible.

**Test cases**
- Unit: `callClaude`-shaped wrapper returns `null` on non-200, missing content, thrown fetch.
- Unit: history builder is not called when response is null (assert `updateUser` not
  invoked with `history_1_a` = apology text).
- Live (staging): kill `ANTHROPIC_KEY` env var on staging → send a food question →
  expect apology, then send "what did I just ask?" → history must NOT contain the apology.
- Live: send the same message twice rapidly (simulate retry with curl + same message id)
  → exactly one reply.

---

## PR-2 `[~]` Events table + retention metrics (built on `feature/pr1-pr2-hardening-events`, deployed to staging — REQUIRES `migrations/003_events.sql` run in Supabase SQL editor)

**What to fix**
No analytics exist. `console.log` → `wrangler tail` is ephemeral. We cannot measure
DAU/WAU, journey mix, D1/D7/D30 retention, or where new users stall — the exact
questions we're trying to answer.

**How to build**
- Migration `003_events.sql`:
  ```sql
  create table events (
    id bigint generated always as identity primary key,
    phone_hash text not null,        -- hashPhone(), never raw phone
    journey text not null,           -- resolved journey or early-exit name
    message_type text not null,      -- text | image | location
    community text,
    strictness_set boolean,
    is_new_user boolean,
    ts timestamptz not null default now()
  );
  create index events_phone_ts on events (phone_hash, ts);
  ```
- `src/events.js`: `logEvent(env, ctx, fields)` → `ctx.waitUntil(fetch(SUPABASE …insert))`.
  Fire-and-forget, never awaited on the critical path, try/catch swallows everything.
- Single choke point: in `worker.js`, right after `rbIntent` is computed (and the
  early-exits each call it with their own name: `greeting`, `help`, `delete_confirm`,
  `rate_limited`, `reminder_cancel`, …). Logging *intent* rather than *handled journey*
  is acceptable for v1 — it answers the retention questions. A `handled_journey`
  column can come later if intent vs outcome ever diverges enough to matter.
- Three saved Supabase SQL views to start: daily actives, weekly retention cohort
  (first-seen week × active week), journey mix by week.

**What would break / look out for**
- MUST be `ctx.waitUntil` — a slow insert must never add latency to the reply.
- Never log raw phone or message text (privacy). journey + type only.
- Supabase free-tier row growth: at even 10k msgs/month this is trivial; revisit at 1M.
- Don't forget the image path and location path — they exit before the text dispatch chain.

**Test cases**
- Unit: `logEvent` never throws when fetch rejects (mock fetch to reject → no unhandled).
- Live (staging): send one message of each journey type → `select journey, count(*)
  from events group by 1` matches what was sent.
- Live: verify reply latency unchanged (`[perf] sent=` log before/after).

---

## PR-3 `[ ]` WhatsApp interactive buttons & lists (biggest UX win, deletes a bug class)

**What to fix**
All menus are numbered text ("Reply 1–5"), which is why the codebase needs the
orphaned-bare-number guard, `upvas_pick`/`fast_pick`/`city_pick` parsing, and fuzzy
city matching. Worse: `SILENT_DROP_TYPES` in `worker.js` currently DROPS
`interactive` and `button` message types — if we ever sent a button, the reply
would vanish.

**How to build — two stages, ship in this order:**

*Stage A — accept interactive replies (no visible change):*
- Remove `interactive` and `button` from `SILENT_DROP_TYPES`.
- In `worker.js`, before classify: if `message.type === 'interactive'`, extract
  `message.interactive.button_reply.id` or `message.interactive.list_reply.id`
  and **inject it as `text`**. Design all payload IDs to be the exact token the
  existing text flow already accepts (`"3"` for strictness level 3, `"2"` for fast
  menu, `"yes"` for reminder confirm, `"YES"` for delete confirm, `"1"` for city
  pick). Zero downstream changes — buttons become just another way to type.

*Stage B — send interactive messages:*
- `whatsapp.js`: add `sendButtons(to, bodyText, buttons, env)` (≤3 reply buttons,
  title ≤20 chars) and `sendList(to, bodyText, buttonLabel, rows, env)`
  (≤10 rows, row title ≤24 chars).
- Convert, in order of value:
  1. Strictness question (5 options → LIST; rows: "Very Strict", … ; row description
     = the short blurb from `onboarding.js`). Keep "Type *details*…" in body text.
  2. Reminder confirm (`offerText` → body + one "Yes, remind me" BUTTON).
  3. Upvas pick (2 options → BUTTONS).
  4. Fast menu (8 options → LIST). NOTE: CLAUDE.md says the fasting menu is sent
     verbatim — the list rows must carry the same wording; update CLAUDE.md to say
     "verbatim as list rows".
  5. City picker (`formatCandidatePicker` → LIST, rows from `choices`).
  6. Delete confirm (BUTTONS: "Yes, delete me" id=`YES` / "Cancel" id=`cancel`).

**What would break / look out for**
- **Ship Stage A first and deploy it before any Stage B send goes out**, or replies
  to the first button will be silently dropped.
- Interactive messages only work inside the 24h session window — always true for us
  (we only reply), but the reminder-cron footer must stay plain text.
- Char limits: list row title 24 chars — "Very Strict (monk-level…)" won't fit;
  put blurbs in the row `description` field (72 chars).
- Users on very old WhatsApp clients get a degraded view — keep the numbered-text
  fallback path alive (it costs nothing; text "3" still works via existing code).
- The dedup key: interactive replies have their own message id — no change needed.
- `classify()` runs on injected text like `"3"` → defaults to `food` journey →
  exactly the bare-reply path pendings expect. Verify `isBareReply("yes")` is
  excluded from city claims (it is — acknowledgements list).
- Payload IDs are a public contract with in-flight pendings: if a user gets a list
  today and taps it tomorrow after a deploy renamed IDs, the tap must still resolve
  or fall through gracefully (unrecognized → existing "What would you like help
  with?" guard already catches it).

**Test cases**
- Unit: webhook-body parser extracts `button_reply.id` and `list_reply.id` → text.
- Unit: `serializePending`/`readPending` untouched (no schema change) — regression run.
- Live (staging), full matrix: strictness list → tap 3 → verdicts use Moderate;
  reminder button → tap yes → `my reminders` shows it; delete buttons → cancel and
  YES paths; fast list → tap Ayambil → verbatim rules; city picker list → tap row →
  sunset answered for that city; tap a STALE button after asking something else →
  no misroute.

---

## PR-4 `[~]` Onboarding magic moment + forward-ready verdicts (built on `feature/pr1-pr2-hardening-events`, deployed to staging — pending live verification)

**What to fix**
1. Welcome message is a 6-bullet menu with no single first action. The wow feature
   is the label scan; drive every new user to it.
2. Verdicts forwarded into family groups lose all context — no product framing, no
   attribution, no way for the recipient to find the bot. Forwards are the entire
   acquisition channel on WhatsApp.

**How to build**
- `onboarding.js` `getWelcomeMessage()`: lead with ONE call to action —
  "Send me a photo of any packaged food label 📸 and I'll tell you if it's safe" —
  then a short "You can also ask…" line with 2–3 examples max. Keep tone per PRODUCT.md.
- Verdict footer: in `rebuild-food.js`, after all correction logic and BEFORE the
  strictness ask, append to **label-scan responses only** (`messageType === 'image'`
  or Branch B):
  `\n\n— checked with Samta 🙏🏾 wa.me/<BOT_NUMBER>`
  Put the number in a `BOT_WA_LINK` env var (wrangler.toml `[vars]`), not hardcoded.
- Strip the footer before writing history (`buildHistoryUpdate`) so Claude never
  sees/mimics it.

**What would break / look out for**
- The CORE_IDENTITY "ONE CLOSE PER RESPONSE" rule: the footer is attribution, not a
  close — but Claude may see it in history and start imitating it. Stripping from
  history (above) prevents this.
- Do NOT footer conversational text verdicts (3-line max rule) — label scans only.
- The strictness question appends AFTER the footer if ordering is wrong — footer
  must be added after `needsStrictnessAsk` handling, or the wa.me line lands in the
  middle of the message. Order: verdict → strictness ask → footer.
- Welcome copy change: `isBareGreeting` + `help` both send it — one string, two
  entry points, no logic change.

**Test cases**
- Unit: footer present on image-branch responses, absent on text verdicts, absent
  from history fields.
- Live: new test number → welcome shows single CTA; send label photo → verdict ends
  with footer; forward the verdict to another phone → link opens chat with the bot.

---

## PR-5 `[ ]` Model-based classifier (shadow first, then flip)

**What to fix**
`classify.js` is ~15 ordering-sensitive regexes; `worker.js` dispatch encodes their
interactions. Recent git history is dominated by routing fixes. And the regexes are
English-only — Gujarati/Hindi messages (the stated core persona) fall through to the
food catch-all. `route-fallback.js` already proves the model-router pattern; invert
it from fallback to primary.

**How to build**
- Extend the `ROUTER_PROMPT` in `route-fallback.js` into a full classifier returning
  the complete intent schema:
  `{"journey": …, "city": …, "food_text": …, "fast_term": …, "sun_kind": …,
    "sun_date": …, "cuisine": …, "place_type": …, "language": "en|gu|hi"}`
  Validate every field against allow-lists (as `routeFallback` does today); any
  junk → fall back to the regex result.
- Keep a **deterministic fast-path** that never goes to the model: exact keywords
  (`delete me`, `help`, `cancel`, `details`), bare numbers, bare level words,
  bare greetings, `detectFastTerm` exact hits, and interactive-payload IDs (PR-3).
  These are latency-free and cheap, and they're the inputs where determinism matters.
- Mark the classifier system prompt with `cache_control: ephemeral` (it's static —
  today `routeFallback` passes an uncached plain string; every call pays full price).
- **Latency**: today `classify()` is sync and runs BEFORE Phase 1 so its result can
  decide `needsFreshPending`. A model call is 300–600ms. Restructure: kick off the
  classifier fetch AND `fetchPendingAction` unconditionally inside the same
  `Promise.all` as `getUser`/`getCalendarCached`. The pending fetch we sometimes
  skipped costs one indexed Supabase read (~50ms inside an existing parallel block)
  — always fetching it is simpler and free in wall-clock terms.
- **Rollout — shadow mode**: for 1–2 weeks, run BOTH classifiers, dispatch on regex,
  log `{regex_journey, model_journey, match: bool}` to the events table (PR-2).
  Review disagreements; tune the prompt; flip dispatch per-journey (sunset first,
  food catch-all last) once agreement is >95% and disagreements favor the model.

**What would break / look out for**
- HIGHEST blast radius in this plan: every message routes through it. Shadow mode
  is not optional.
- Cost: one extra Haiku call per non-fast-path message. With the cached prompt this
  is ~$0.0001–0.0003/msg; update the spend-tracking math if the model changes.
- The classifier must NEVER claim journeys that carry pendings mid-flight — the
  fast-path handles pending-typed replies (numbers, level words, bare city names via
  `isBareReply`) before the model is consulted, same precedence as today.
- `stripTags`/negation cases the regexes handle ("it's not paryushan") must be in
  the prompt's rules — port every guard-comment in `classify.js` into prompt rules;
  those comments are a bug-report archive.
- Timeout: wrap in `fetchWithTimeout` (~1.5s) → regex fallback, so a slow API never
  blocks a reply.

**Test cases**
- Reuse `tests/test-classify.js` cases as the golden set; add every disagreement
  found in shadow mode as a labeled case.
- New: Gujarati/Hindi routing — "સૂર્યાસ્ત ક્યારે છે?" → sunset; "આજે તિથિ છે?" → tithi;
  "क्या मैं आलू खा सकता हूँ?" → food with food_text.
- Adversarial: "not looking for restaurants, recipe ideas" → food; "menu of Saravana
  Bhavan" → NOT restaurant journey (regression from commit ea59a57).
- Shadow-mode exit criteria: ≥95% agreement over ≥500 real messages, zero cases of
  model hijacking a pending city/strictness reply.

---

## PR-6 `[ ]` Code-computed label verdicts (kill the correction layer)

**What to fix**
`rebuild-food.js` contains ~150 lines of regex surgery on Claude's prose (verdict
flips, self-correction stripping, header upgrades, level-menu removal). Every guard
is a patched symptom of the same root cause: the verdict is computed in prose by the
model instead of in code from `strictness.js`'s threshold table.

**How to build**
- Scope: **label scans only** (image Branch A/B + medicine labels). Conversational
  text verdicts stay on the prompt (their 3-line warm format is where the model
  belongs).
- New extraction contract: the image/search call asks Claude ONLY to extract, via a
  forced tool call (`tool_choice`), against a fixed taxonomy:
  ```json
  { "product_name": "…",
    "ingredients": [
      { "name": "potato starch",
        "bucket": "potato",          // one of the THRESHOLD keys in strictness.js
                                     //   + "safe" + "uncertain_source" + "always_banned"
        "sub_components": ["…"],     // parenthesized compounds, each bucketed too
        "note": "anti-caking" } ],
    "label_readable": true }
  ```
- New `src/verdict.js` (pure logic):
  `computeVerdict(ingredients, userOrdinalOrNull)` →
  `{ verdict: 'safe'|'not_safe'|'uncertain', threshold: ordinal|null,
     failing: […], uncertain: […], multiLevel: bool }`
  using `THRESHOLD`/`ORDINAL` directly. Unset user → compute the cut-off level
  (max threshold across ingredients) — `multiLevel` replaces the MULTILEVEL prompt
  marker entirely.
- New `renderLabelScan(result, user)` — deterministic message assembly matching the
  current format (verdict line, `*Ingredients:*` list with ✓/⚠️/✗, threshold line,
  closing tip). All wording in one template function.
- DELETE once stable: `stripLeadingFalseVerdict`, the UNCERTAIN→NOT-SAFE upgrade,
  both SAFE-header gap guards, verdict-correction Cases 1–2, the "Wait —" stripper,
  and the MULTILEVEL marker plumbing for label scans. `stripLevelMenu` stays (text
  verdicts still use the prompt).

**What would break / look out for**
- Extraction quality is now the single failure point: an ingredient bucketed wrong
  gives a confidently wrong verdict with no prose hedging. Mitigations: the taxonomy
  includes `uncertain_source` (natural flavors, E-numbers with Tier-2 status —
  encode the E-number tiers from `prompts.js` as a code lookup so the model doesn't
  bucket those at all, code does); unknown bucket value → treat as
  `uncertain_source`, never `safe`.
- Compound ingredients: sub-components must each be bucketed; the worst
  sub-component fails the compound (mirrors the DERIVATIVES RULE).
- BAPS: thresholds differ (roots fine, onion/garlic strict). `computeVerdict` needs
  a community parameter; BAPS needs its own threshold table (currently prose-only in
  `RULES_BAPS`) — build `BAPS_THRESHOLD` in `strictness.js` alongside, with the same
  monotonicity assert.
- The strictness-ask flow: `multiLevelVerdict` now comes from code — simpler and
  more reliable than the marker, but re-verify `shouldAskStrictness` inputs.
- Token budget: extraction output is JSON, not prose — `max_tokens` needs raising
  for long labels (~800 for a 30-ingredient list).
- Keep the old prose path behind a flag for one release (`env.LABEL_V2`) so staging
  A/Bs both.

**Test cases** (this is the payoff — the verdict finally becomes pure-logic testable)
- Unit, exhaustive: every THRESHOLD bucket × all 5 levels × unset → expected verdict
  + expected threshold line. Table-driven from `strictness.js` itself.
- Unit: gelatin + natural-flavors → NOT SAFE (always-banned beats uncertain) — the
  Sour Patch Kids case from the prompt examples.
- Unit: compound "Vegetable Extracts (spinach, beet)" → fails at Strict via beet.
- Unit: BAPS user, potato + onion powder → potato ✓, onion ✗.
- Eval (PR-7): 20 real label photos with hand-labeled expected buckets → extraction
  accuracy ≥ target before flipping the flag.

---

## PR-7 `[ ]` Prompt behavior eval suite (~$0.07/run — stop deferring it)

**What to fix**
Zero automated coverage on the highest-risk surface (prompt behavior). The full test
matrix is already specced in `docs/future-considerations.md` — implement it.

**How to build**
- `scripts/eval-prompts.js` (node, not vitest — hits the real API): fixture users
  (jain × 5 levels × unset, baps × 3), fixture calendar blocks (tithi true/false/
  tomorrow), assertion helpers (`expectVerdict`, `expectContains`, `expectAbsent`).
- Port the case list from future-considerations.md sections: strictness routing,
  Jain/BAPS cross-contamination, calendar/tithi awareness, sunset verbatim-time,
  response continuity, format rules.
- Output: pass/fail table + total cost. Non-zero exit on failure.
- Wire as a manual npm script (`npm run eval`) + a GitHub Action with a path filter
  on `src/prompts.js`, `src/strictness.js`, `src/utils.js` only.

**What would break / look out for**
- Needs `ANTHROPIC_KEY` as a GitHub secret — scope a separate low-limit key.
- Model nondeterminism: assert on structure (verdict emoji, marker presence, absence
  of forbidden strings) not exact prose; allow 1 retry per case before failing.
- Keep it OUT of `npm test` (CLAUDE.md: vitest is pure-logic only).

**Test cases** — the suite IS the test cases; seed minimum viable set (~25):
- potato / onion / paneer / eggs / alcohol / gelatin × {unset, strict, moderate, relaxed}.
- BAPS: potato SAFE, mushroom SAFE, onion NOT SAFE, "tithi" never primary term.
- TODAY_IS_TITHI:false + food question → response contains no tithi vocabulary.
- Sunset block "8:14 PM" → reply contains "8:14", not "8:15".

---

## PR-8 `[ ]` Gujarati / Hindi end-to-end (depends on PR-5)

**What to fix**
The prompt tells Claude to mirror the user's language, but routing (regexes), all
code-driven texts (welcome, menus, strictness question, fasting rules, reminders,
error messages) are English-only. The stated core persona can't use the product in
their language.

**How to build**
- Routing: PR-5's classifier handles Gujarati/Hindi intent + returns `language`;
  persist it to `users.language` on first detection (field already exists).
- Strings: introduce `src/strings.js` — every code-driven user-facing string keyed
  `{ en, gu, hi }`, accessor `t(user, key, params)` defaulting to `en`. Migrate in
  order of user impact: welcome → strictness question/details → fasting menus &
  rules → city prompts → reminder texts → error/apology strings.
- Interactive payloads (PR-3) are language-independent IDs — translation only
  touches display text. This is another reason PR-3 precedes PR-8.

**What would break / look out for**
- **Religious content translation is not a machine-translation job.** The fasting
  rules and pachkhan wording must be reviewed by a community elder / native speaker
  before shipping — a mistranslated fast rule is the worst possible failure for this
  brand. Budget review time; ship `gu` first (larger share of the community), `hi` second.
- CLAUDE.md "fasting menu sent verbatim — never paraphrase": now verbatim per
  language; the reviewed translation becomes the verbatim source.
- WhatsApp counts characters, not glyphs — Gujarati strings are fine but re-check
  the 24-char list-row limits (Gujarati titles run long).
- `detectFastTerm` fuzzy matching must gain Gujarati script variants (પચ્ચક્ખાણ
  exists; ઉપવાસ, એકાસણ, આયંબિલ etc. do not).
- History language continuity already handled in CORE_IDENTITY; verify with evals.

**Test cases**
- Unit: `t()` fallback chain (missing gu key → en), param interpolation.
- Unit: `detectFastTerm('આયંબિલ')` → ayambil.
- Eval: Gujarati question → fully Gujarati reply (no English verdict line);
  "હા" follow-up stays Gujarati.
- Live: full journey in Gujarati on staging with a native-speaker reviewer on the
  test phone.

---

## PR-9 `[ ]` Voice note support

**What to fix**
Elders voice-note by default; we reply "I can only read text messages." Biggest
accessibility barrier for the core persona.

**How to build**
- Accept `messageType === 'audio'` in `worker.js` (remove from the reject branch).
- `whatsapp.js`: `getAudioBuffer(mediaId, env)` — same two-step media fetch as
  `getImageAsBase64` (metadata → binary), return ArrayBuffer.
- Transcribe on-platform: Workers AI Whisper (`@cf/openai/whisper-large-v3-turbo`)
  via an `AI` binding in `wrangler.toml` — no new vendor, handles Gujarati/Hindi/
  English, near-free at this volume.
- Feed the transcript through the normal pipeline as if typed (`text = transcript`),
  send a quick "🎙️ Heard: "…"" prefix line with the reply so mis-transcriptions are
  visible and self-correcting.
- Cap: reject audio over ~60s with a friendly ask to keep it short.

**What would break / look out for**
- Gujarati transcription quality is the risk — test with real elder voice notes
  before announcing the feature; if quality is poor for `gu`, ship English/Hindi
  first and say so in the transcript-echo line.
- Latency: download + Whisper adds 1–3s — send the "Reviewing… 🔍" holding message
  (same pattern as images).
- Rate/spend: voice runs the same per-user daily cap; Whisper cost is negligible but
  add it to the spend log for visibility.
- Dedup/session logic unchanged (audio messages carry normal message ids).

**Test cases**
- Live (staging): clear English note → correct verdict; Gujarati note → routed +
  answered in Gujarati (needs PR-5/PR-8 for full effect, degrade gracefully before);
  90s note → polite rejection; silent/noise audio → "couldn't hear that" fallback.
- Unit: audio-type webhook body parsing (fixture payload → media id extracted).

---

## Suggested sequence & dependency graph

```
PR-1 (hardening)      — independent, first
PR-2 (events)         — independent, second; PR-5 shadow mode depends on it
PR-3 (buttons)        — Stage A immediately after PR-1; Stage B anytime
PR-4 (onboarding+fwd) — independent, anytime; pairs well with PR-3 Stage B
PR-7 (evals)          — before PR-5/PR-6 land (they change model behavior)
PR-5 (classifier)     — needs PR-2 (shadow logging); unlocks PR-8
PR-6 (code verdicts)  — needs PR-7 (extraction evals); independent of PR-5
PR-8 (language)       — needs PR-5 + PR-3; elder review is the long pole
PR-9 (voice)          — needs nothing; best after PR-5 so transcripts route well
```

Rough effort: PR-1 ~half day · PR-2 ~1 day · PR-3 ~2–3 days · PR-4 ~half day ·
PR-7 ~1–2 days · PR-5 ~3–4 days + 2 weeks shadow · PR-6 ~4–5 days · PR-8 ~1 week
elapsed (translation review) · PR-9 ~1–2 days.
