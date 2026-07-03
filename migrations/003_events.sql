-- 003_events.sql — analytics events table (one row per handled message).
-- Staging and prod use SEPARATE Supabase projects — run this in BOTH SQL
-- editors: staging's now (for staging testing), prod's before the prod deploy.

create table if not exists events (
  id bigint generated always as identity primary key,
  phone_hash text not null,          -- hashPhone() output; never a raw phone
  journey text not null,             -- resolved intent journey or early-exit name
  message_type text not null,        -- text | image | location | audio
  community text,                    -- null when user not loaded yet (early exits)
  strictness_set boolean,
  is_new_user boolean,
  ts timestamptz not null default now()
);

create index if not exists events_phone_ts on events (phone_hash, ts);
create index if not exists events_ts on events (ts);

-- RLS is ON. The worker's SUPABASE_KEY is the service_role key (switched
-- 2026-07-03 in BOTH the Cloudflare secret and the GitHub Actions secret —
-- the deploy workflow re-pushes secrets on every merge, so updating only one
-- place silently reverts). service_role bypasses RLS; anon/public get nothing.
alter table events enable row level security;
revoke all on events from anon, authenticated;

-- Starter views ---------------------------------------------------------------

create or replace view daily_actives as
select ts::date as day, count(distinct phone_hash) as dau, count(*) as messages
from events
group by 1 order by 1 desc;

create or replace view weekly_journey_mix as
select date_trunc('week', ts)::date as week, journey, count(*) as messages
from events
group by 1, 2 order by 1 desc, 3 desc;

create or replace view weekly_retention as
with firsts as (
  select phone_hash, date_trunc('week', min(ts))::date as cohort_week
  from events group by 1
),
activity as (
  select distinct phone_hash, date_trunc('week', ts)::date as active_week
  from events
)
select f.cohort_week,
       ((a.active_week - f.cohort_week) / 7)::int as weeks_since_first,
       count(distinct a.phone_hash) as users
from firsts f
join activity a using (phone_hash)
group by 1, 2 order by 1 desc, 2;

-- View hardening (must come AFTER the views are created): views respect the
-- base table's security and are dashboard-only — the worker never reads them.
alter view daily_actives       set (security_invoker = on);
alter view weekly_journey_mix  set (security_invoker = on);
alter view weekly_retention    set (security_invoker = on);
revoke all on daily_actives, weekly_journey_mix, weekly_retention from anon, authenticated;
