-- Run the sync-games Edge Function every 3 hours. The function skips any
-- account synced in the last 10 minutes, so extra calls are harmless.
-- Before applying, replace YOUR-PROJECT-REF with your project ref.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'omnichess-sync-games',
  '7 */3 * * *',
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/sync-games',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);
