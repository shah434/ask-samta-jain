-- 000_users_columns.sql — idempotent baseline for the `users` table.
-- Prod accumulated several columns manually over time; a fresh Supabase
-- project (e.g. staging) created from the old schema is missing them, and a
-- single missing column makes EVERY PostgREST PATCH that includes it fail
-- wholesale (symptom: city/reminders silently never save; tail shows
-- [db] updateUser_error status=400 "Could not find the '<col>' column").
--
-- Safe to run repeatedly, in ANY environment. Staging and prod use separate
-- Supabase projects — run in BOTH SQL editors when standing up a new env.

alter table users
  add column if not exists community            text,
  add column if not exists strictness           text,
  add column if not exists language             text,
  add column if not exists observance           text,
  add column if not exists city                 text,
  add column if not exists timezone             text,
  add column if not exists latitude             double precision,
  add column if not exists longitude            double precision,
  add column if not exists pending_action       text,
  add column if not exists message_count        integer default 0,
  add column if not exists history_1_q          text,
  add column if not exists history_1_a          text,
  add column if not exists history_2_q          text,
  add column if not exists history_2_a          text,
  add column if not exists history_3_q          text,
  add column if not exists history_3_a          text,
  add column if not exists scheduled_reminders  jsonb default '[]'::jsonb,
  add column if not exists last_message_at      timestamptz,
  add column if not exists strictness_ask_count integer default 0;
