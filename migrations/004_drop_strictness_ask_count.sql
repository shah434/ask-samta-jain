-- Migration 004 — drop strictness_ask_count
-- Run in the Supabase SQL editor (or psql) AFTER deploying the diet-nudge
-- feature (fix/change-my-diet-phrase). shouldAskStrictness() no longer
-- takes an askCount or a lifetime cap — every MULTILEVEL verdict to an
-- unset user now gets the reactive nudge, so nothing in the codebase
-- reads or writes this column anymore.

ALTER TABLE users
  DROP COLUMN IF EXISTS strictness_ask_count;
