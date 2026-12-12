-- Allow the new `eval_guess` practice event kind (Engine Trainer: Guess the evaluation).
-- The check was last recreated in 20261212000000_practice_events_engine_match.sql as `practice_events_kind_check`.
alter table public.practice_events drop constraint practice_events_kind_check;
alter table public.practice_events add constraint practice_events_kind_check
  check (kind in ('drill_attempt', 'task_done', 'bot_game', 'puzzle_attempt', 'engine_match', 'eval_guess', 'plan_built', 'feedback'));
