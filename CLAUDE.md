# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm test                                      # all vitest tests (pure logic + offline end-to-end tests against a fake Supabase/WhatsApp/Claude)
npx vitest run tests/foo.test.js              # run a single test file
npx wrangler deploy --env staging --dry-run   # bundle + check config, deploys NOTHING
npx wrangler deploy --env staging             # deploys the staging bot (worker asksamta-staging)
npx wrangler tail --env staging               # stream the staging bot's logs (hashed phone numbers only)
npx wrangler secret list --env staging        # secret NAMES (never values)
```

**Always pass `--env`.** A plain `npx wrangler deploy` or `npx wrangler secret put ...` without it targets the top-level `name = "asksamta-do-not-deploy-without-env"`, which is not a real worker, and wrangler creates it. (That is how the stray `greenbite` and `asksamta-jain` workers were made.)

There is no local dev server — the worker runs exclusively on Cloudflare. Logic is tested offline (`npm test`); live behaviour is checked by messaging the bot with `npx wrangler tail --env staging` running.

## Environments

| `--env` | Worker | Address | Meta app | Status |
|---|---|---|---|---|
| `staging` | `asksamta-staging` | `https://asksamta-staging.greenbitenyc.workers.dev` (webhook `/webhook`) | Ask Samta - Staging (test number +1 555-662-8859) | the only bot today |
| `production` | `asksamta` | `https://asksamta.greenbitenyc.workers.dev` | not created | commented-out block in `wrangler.toml`, with the steps to create it |

- Each environment is a block in `wrangler.toml` (`[env.staging]`, later `[env.production]`) with its own worker name, `vars`, KV namespace and secrets. Named environments do **not** inherit the top-level `[vars]`. Change settings in that environment's own `vars`.
- `PREFS_ORIGIN` must be the environment's own address: the form links are built from it.
- Staging has its own KV namespace and its own Supabase project (whichever its `SUPABASE_URL` secret points at), separate from `../ask-samta-ingredients`. Run migrations in **that** Supabase project's SQL editor; production will need its own project and every migration.
- The worker was renamed from `asksamta-jain` to `asksamta-staging` on 2026-12 (same code, same secrets). The old address is gone; anything still pointing at `asksamta-jain` is stale.
- **Deploy checklist:** `npm test` → `--dry-run` → deploy → smoke test → `tail` while messaging the bot.
  Smoke test: `curl -s -o /dev/null -w "%{http_code}" "https://asksamta-staging.greenbitenyc.workers.dev/prefs?token=x"` must be 200; an unsigned `POST /webhook` must be 401.
- **Commit and push the branch with the deploy**, so the deployed code is always in git.
- **Risky features ship behind a switch.** `PREFS_ENABLED` and `PREFS_CHAT_EDIT` are `"false"` (off), `"testers"` (only the phone hashes in `PREFS_TESTERS`) or `"true"` (everyone). Get a hash with `node scripts/phone-hash.mjs <digits with country code, no +>`. Rollback = set it back and redeploy.
- **GitHub Actions** (`.github/workflows/deploy.yml`) runs `npm test` then `wrangler deploy --env staging` on every push to `main`. It does not set secrets (they live on the worker). Needs repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. `test.yml` runs the tests on every push. Production, once it exists, is deployed by hand.
- **Crons:** the Cloudflare account is on Workers Free, which allows 5 cron triggers across all its workers; staging uses 2. A deploy that cannot add them prints "reached the Workers Free limit of 5 cron triggers" and the reminders stop.

### Secrets

Set a secret like this — the **name is typed in the command**, the **value comes from stdin**, so nothing ever asks you for a name:

```bash
pbpaste | tr -d '[:space:]' | npx wrangler secret put APP_SECRET --env staging
```

The success line must read `Uploaded secret APP_SECRET`. If it prints a long code instead, the value went in as the *name*: secret names are visible in plain text, so delete it and reset the real secret at its source.

Secrets the code reads: `ANTHROPIC_KEY`, `WHATSAPP_TOKEN`, `PHONE_NUMBER_ID`, `VERIFY_TOKEN`, `SUPABASE_URL`, `SUPABASE_KEY`, `BRAVE_API_KEY`, `GOOGLE_PLACES_KEY`, `APP_SECRET`. (Other old secrets on the staging worker — `CLAUDE_API_KEY`, `WHATSAPP_PHONE_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` — are not read by the code.) Each environment needs its own values, from its own Meta app and Supabase project.

`APP_SECRET` is the Meta app secret (Meta app → App settings → Basic; 32 hex characters). When it is set, every webhook POST must carry a valid `X-Hub-Signature-256`, so a wrong value makes the bot go silent: `npx wrangler secret delete APP_SECRET --env staging` recovers it. Check with a fake POST (must be 401) and a real message (must be answered).

### Known gaps (as of 2026-10-22 — prune when fixed)

- `GOOGLE_PLACES_KEY` is read by `src/location.js` (restaurant search) but is not among the live worker's secrets, so restaurant search is probably failing.
- The form links use the `workers.dev` address; a custom domain would look more trustworthy inside WhatsApp (`PREFS_ORIGIN`).

## Branch Workflow

- Feature work happens on a branch: `git checkout -b feature/my-feature`. CI runs `npm test` on every push.
- A deploy from a branch goes to the staging bot that testers use. Deploy deliberately, behind a switch if the change is risky, and push the branch.
- Open a PR → merge to `main` once `deploy.yml` is fixed.

## Architecture

See `ARCHITECTURE.md` for the full picture. Key points for day-to-day work:

**Entry point:** `worker.js` handles WhatsApp webhook POSTs. It does dispatch only — no business logic lives here. A scheduled cron (midnight UTC) pre-warms the Jain calendar in KV; the 15-minute cron purges old form links and sends due reminders. The form routes (`GET /prefs`, `POST /api/prefs`) are checked **first** in `fetch`, before the webhook's own GET/POST checks, which would otherwise answer 403/401.

**Classify → dispatch.** `classify.js` is the only place raw text is read for routing. It returns one structured intent:
```js
{ journey, params: { city_raw?, food_text?, fast_term?, sun_kind?, sun_date?, has_image?, strictness_level?, community?, show_profile?, change_prefs?, list_edit? }, prompt_blocks: [] }
```
`worker.js` never re-reads `text` to decide routing — only the intent object.

**Journey list** (must stay in sync between `classify.js` and `ALLOWED_JOURNEYS` in `pending.js`):
`food | tithi | sunset | restaurant | city_update | profile_update | pachkhan | greeting | offtopic`

**City-needing journeys** (sunset, restaurant, tithi, city_update) all share one resolve/pending/resume core in `rebuild-city-journey.js`. To add a new city journey, supply only an `askCityPrompt` string and an `answer(phone, user, place, intent, env)` function — the shared core handles geocoding, picker, pending, and resume.

**Pending state** is ONE validated JSON column (`users.pending_action`). Shape:
```js
{ need: 'city' | 'city_pick' | 'strictness' | 'fast_pick', intent, choices? }
```
`readPending()` returns `null` on any corruption — always treat null as "start fresh". `serializePending()` refuses unknown `need` values or journeys. Never write `pending_action` directly to KV — always use `updateUser`.

**Prompt cache.** `buildSystemPrompt(user, calendarData, sunData, searchSnippets, opts)` returns a two-block array. Block 1 (CORE_IDENTITY + community rules + ALL use cases) is `cache_control: ephemeral` (the 5-minute default; see the comment in `utils.js` before changing it) — shared across all users on the same path. Block 2 (profile, the user's list, history, calendar, search data) is dynamic and never cached. Static content must stay first or the cache breaks. There are two static blocks per community path: the level text and the restrictions text (below).

**Storage write order.** `updateUser` always writes Supabase then merges into KV (profile fields — see `PROFILE_SELECT_FIELDS` — delete the KV copy instead). Never write user data KV-only — it won't survive eviction.

**Ingredient list (Jain) — replaces the three strictness levels.** Spec: `docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md`.
- A Jain user has a personal list: `users.restrictions`, a jsonb array of keys (`null` = never answered, `[]` = answered "nothing"; never treat them as the same). BAPS keeps Strict/Moderate/Flexible (`strictness.js`). 27 options: 24 foods (onion and garlic are separate; each of 11 root vegetables is its own option; eggs are a choice) + 3 warnings. Always flagged for everyone: meat & fish, animal-derived ingredients, alcohol.
- **Eggs became a choice on 2026-10-24** (`EGGS_OPTION_SINCE` in `restrictions.js`). Before that they were always banned, so a list saved before the cutoff (or with no readable save time) still avoids eggs, and every level still avoids them. The form stamps `restrictions_set_at` no earlier than the cutoff, and a page without `v: 2` (opened before the change) cannot change the eggs setting. Do not move the cutoff after deploy.
- **Renaming or splitting an option is a data migration.** Saved lists hold the keys. When `onion_garlic` and `other_root_veg` were split (2026-10-22), `LEGACY_KEYS` in `restrictions.js` was added and is applied on every read and every post: dropping an unknown key would turn "avoid onion & garlic" into "avoid nothing". Do the same for any future rename, and test it with an old list.
- `src/restrictions.js` is the **only** place that decides what a user avoids: `effectiveRestrictions(user)` (their list → else derived from their old level → else none). Do not read `user.strictness` or `user.restrictions` directly on the Jain path.
- `usesRestrictions(user, prefsOn)` is the one split between the two systems; `prefsOn` comes from `prefsEnabledFor(env, hashPhone)` computed once per message in `worker.js`. Anything that is not exactly `true` keeps the level path **byte-identical** (`tests/prompt-baseline.test.js` pins it).
- Prompt: `prompts.js` holds the level text and `_R` (restrictions) variants built from it by `swapExact` exact-string swaps, which throw at import if the base text changes. Change a rule in both. The per-user list goes in the uncached block (`renderUserLists`).
- Form: `src/prefs-route.js` (`GET /prefs?token=`, `POST /api/prefs`), one-time links in `src/prefs-session.js` (table `prefs_sessions`, 12h, lease-then-commit), page in `src/prefs-page.js`, text in `src/prefs-strings.js` (English / Hindi / Gujarati). A save also writes `strictness = fallbackLevel(list)` — only a rollback safety net, never read while the feature is on.
- WhatsApp side: `profile-view.js` ("my profile"), `prefs-offer.js` (`sendPrefsButton` → a tappable button), the "set your list" offer in `rebuild-food.js` (after a user's first scan, then whenever the answer depends on their list — the prompt ends with `PREFS_OFFER:true` and the system strips it — up to `PREFS_OFFER_MAX` = 10 times, a different sentence each time via `offerText`), typed level words get the profile + button and change nothing.
- **Removing one item in chat** ("remove onion", "I eat garlic now"). Spec: `docs/SPEC_CHAT_REMOVE_INGREDIENT_2026-12-15.md`. Switch: `PREFS_CHAT_EDIT` (`"false"` / `"testers"` / `"true"`, same `PREFS_TESTERS`); it also needs `PREFS_ENABLED` on for the user and `APP_SECRET` set (`chatEditEnabledFor`).
  - `src/list-edit.js` (pure) decides whether a message is about the list; `classify` attaches the answer as `params.list_edit` **without changing the journey**, and `worker.js` deletes it from the intent for every message before anything can store it. When the handler declines, the message is answered as if the note were not there.
  - `src/prefs-remove.js` asks with two buttons and removes **one** item, only after a clear Yes to its own question (nonce, 10 minutes). "ok" and 👍 are not a yes. Several items, "clear my list" and adding go to the form. Undo puts the item back.
  - Its pending answers are read **before** the keyword checks in `worker.js`: "cancel" there means no, and the cancel keyword deletes reminders.
  - `src/prefs-save.js` is the only writer of `users.restrictions` (form and chat). A removal expires the user's open form links, because the form posts the whole list.
  - Never log an option key, a button id or a pending record: log `pendingNeedForLog()`.
- Verdict clean-up lives in `src/verdict-guards.js` (pure; has a level path and a restrictions path).

## Key Conventions

- All dietary rules and prompt text live in `src/prompts.js` (including the `_R` variants). Edit there; nowhere else. The category list and its labels live in `restrictions.js` and `prefs-strings.js`.
- Every user-facing string of the preferences feature goes in `src/prefs-strings.js` in all three languages (English is the per-key fallback; tests enforce key parity and the 20-character button limit). The Hindi and Gujarati text is a draft until a native reader approves it.
- The form saves through `saveRestrictionList` (`prefs-save.js`, on top of `updateUserVerified`), never plain `updateUser`, so "Saved" is only said when it saved. `sendMessage` returns `true`/`false`.
- New columns are only SELECTed once the switch is not `"false"` (`profileSelectFields(env)`), so code can ship before a migration — keep that property. Migrations `004` (users.restrictions) and `005` (prefs_sessions) must exist in the live Supabase project before turning the switch on.
- One list of profile fields: `PROFILE_SELECT_FIELDS` in `database.js` (used by `fetchProfile`, `updateUser` cache invalidation, `worker.js` and the form route).
- The `events.strictness_set` column name is historical; for a user on the restrictions path it means "has a list".
- `resolveLocation()` returns `resolved | ambiguous | missing | error`. `missing` = re-ask; `error` = geocoder down. Never conflate them.
- `routeFallback()` (Haiku, JSON-only) is called only when classify defaults to `food` with no food signal AND text is ≥ 3 chars. It re-routes to `sunset` or `restaurant` only. (It also fires first for a sentence with no extractable food word, e.g. Gujarati — tests must queue its reply.)
- Fasting is code-driven (`fasting-rules.js`) for named fasts 1–7. Claude is only invoked for option 8 (complex fasts). The fasting menu is sent verbatim — never paraphrase it.
- Tests: pure logic (`classify`, `readPending`/`serializePending`, `cityJourneyClaims`, `detectFastTerm`, `stripTags`, `hashPhone`, `verdictFooter`, `effectiveRestrictions`, the prompts, the verdict guards, the strings) plus offline end-to-end tests that drive the real worker and route handlers against `tests/helpers/fake-backend.js` (a fake Supabase / WhatsApp / Claude / KV). Network-dependent code beyond that is checked live. `tests/fixtures/prompt-baseline.json` pins the level prompt; regenerate it only when changing a level rule on purpose.
- `callClaude` returns `null` on any API failure. Every caller must handle null: send `CLAUDE_UNAVAILABLE` and skip history/pending writes. Never let an apology string reach verdict correction or history.
- Never log a raw phone number — use `hashPhone()` from `src/utils.js` (same hash keys the `events` analytics table, and `PREFS_TESTERS`).
- `sun_date: 'tomorrow'` in intent params causes `getSunForPlace(place, 'tomorrow')` to fetch the next day's times. The sunrise-sunset.org API accepts a `date` param.
- Spend tracking in `claude.js` is best-effort (KV has no atomic increment). Thresholds are set conservatively; the Anthropic billing alert is the real backstop.
