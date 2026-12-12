-- Allow the new `engine_match` practice event kind (Engine match training mode).
-- Postgres names the unnamed column check in 20261211000000_practice_log.sql `practice_events_kind_check`.
alter table public.practice_events drop constraint practice_events_kind_check;
alter table public.practice_events add constraint practice_events_kind_check
  check (kind in ('drill_attempt', 'task_done', 'bot_game', 'puzzle_attempt', 'engine_match', 'plan_built', 'feedback'));
