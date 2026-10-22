-- 005_prefs_sessions.sql — one-time links for the ingredient-list form
-- (docs/SPEC_INGREDIENT_RESTRICTIONS_2026-10-18.md §8). Copied from the sibling
-- app's select_sessions (../ask-samta-ingredients/migrations/024_select_sessions.sql)
-- and cut down.
--
-- Staging and prod use SEPARATE Supabase projects — run this in BOTH SQL
-- editors, BEFORE any code that uses the table ships to either one.
--
-- Nothing personal is stored here: no list, no prefill. The page is built from a
-- fresh profile when the link is opened, so the table holds only a random token,
-- a phone number and timestamps. `token` is the only thing the URL carries —
-- never the phone number or its hash.
create table if not exists prefs_sessions (
  token         text primary key,          -- crypto.randomUUID(); the primary key is also its index
  phone_number  text not null,

  -- Lease-then-commit: NULL = not currently being saved. Set right before the one
  -- verified profile write, cleared again on any failure, so a failed save retries
  -- on the SAME link. A double tap or a second tab cannot apply twice.
  leased_at     timestamptz,

  -- Set only once the verified write has actually landed. "Already used" means
  -- this is non-null, not that expires_at has passed.
  completed_at  timestamptz,

  created_at    timestamptz not null default now(),

  -- 12h: the link is sent as a reply, and WhatsApp only allows a normal send
  -- within 24h of the user's last message, so every save stays inside the window
  -- we can still confirm in. A live, unused link is REUSED for a new offer
  -- (it keeps this value), not replaced.
  expires_at    timestamptz not null
);

-- "One live link per person": find the unused link for a phone when making a new
-- offer. Also used to delete a phone's rows when the account is deleted.
create index if not exists prefs_sessions_phone_idx on prefs_sessions (phone_number)
  where completed_at is null;

-- Purge cron: delete rows past expires_at + 7 days (the grace is for "did my
-- link work?" support questions; there is nothing personal left to answer with).
create index if not exists prefs_sessions_expires_idx on prefs_sessions (expires_at);

-- RLS deliberately NOT enabled, same as `events` (migrations/003_events.sql): the
-- worker uses the anon key, and RLS with no policies would block its writes. A
-- token is a bearer credential, so the table must be deleted for a phone when the
-- account is deleted (src/database.js deleteUser). Moving to a service-role key
-- with RLS on is separate work.

-- Check it landed (must return HTTP 200), once per Supabase project:
--   curl -s -o /dev/null -w "%{http_code}\n" \
--     "$SUPABASE_URL/rest/v1/prefs_sessions?select=token&limit=1" \
--     -H "apikey: $SUPABASE_KEY"
