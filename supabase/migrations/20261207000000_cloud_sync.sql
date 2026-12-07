-- OmniChess cloud sync: a copy of each user's game archive that a scheduled
-- server job keeps up to date, so games (and the app's Stockfish analysis)
-- are reachable outside one browser.

create table public.sync_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  lichess_username text,
  chesscom_username text,
  initial_games integer not null default 60 check (initial_games between 1 and 500),
  last_synced_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

create table public.games (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  platform text not null,
  end_time timestamptz not null,
  -- The app's GameRecord without its analysis fields.
  record jsonb not null,
  analysis jsonb,
  analysis_error text,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index games_user_end_time_idx on public.games (user_id, end_time desc);
create index games_user_updated_at_idx on public.games (user_id, updated_at);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger games_touch before update on public.games
  for each row execute function public.touch_updated_at();
create trigger sync_accounts_touch before update on public.sync_accounts
  for each row execute function public.touch_updated_at();

alter table public.sync_accounts enable row level security;
alter table public.games enable row level security;

-- Each signed-in user sees and changes only their own rows. The sync job uses
-- the service role, which bypasses these policies.
create policy "own sync account" on public.sync_accounts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own games" on public.games
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
