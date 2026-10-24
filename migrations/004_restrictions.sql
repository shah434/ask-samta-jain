-- 004_restrictions.sql — the user's personal ingredient list
-- (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §4.2).
--
-- Staging and prod use SEPARATE Supabase projects — run this in BOTH SQL
-- editors, and run it BEFORE any code that reads or writes these columns ships
-- to either one. A column the code names but the table lacks makes PostgREST
-- reject the WHOLE request: profile refresh then silently falls back to stale
-- KV data, and writes fail.
--
-- Additive and nullable; existing rows are untouched and keep working because
-- the app derives their list from `strictness` while this column is NULL.
--
--   restrictions         jsonb array of editable category keys the user ticked,
--                        e.g. ["onion_garlic","potato","unclear_source"].
--                        NULL  = never answered.
--                        []    = answered, avoids nothing beyond the always-
--                                not-permitted foods. These two must never be
--                                treated as the same.
--   restrictions_set_at  when the list was last saved from the form.
--
-- `strictness` and `strictness_ask_count` stay: BAPS still uses levels, and the
-- form writes a fallback level there so turning the feature off never makes
-- anyone's verdicts more lenient than their list.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS restrictions jsonb,
  ADD COLUMN IF NOT EXISTS restrictions_set_at timestamptz;

-- Check it landed (must return HTTP 200, not 400), once per Supabase project:
--   curl -s -o /dev/null -w "%{http_code}\n" \
--     "$SUPABASE_URL/rest/v1/users?select=restrictions&limit=1" \
--     -H "apikey: $SUPABASE_KEY"
