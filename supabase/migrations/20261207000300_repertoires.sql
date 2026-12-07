-- Optional cloud copy of the user's opening repertoire: one PGN per (user, color).
-- The browser stays the primary store; this only exists when the user turns on cloud sync.

create table public.repertoires (
  user_id uuid not null references auth.users (id) on delete cascade,
  color text not null check (color in ('w', 'b')),
  -- Empty text with a newer updated_at means "removed on purpose".
  pgn text not null default '' check (char_length(pgn) <= 1500000),
  -- Set by the app (the time of the edit) so devices can compare edits; see the trigger below.
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, color)
);

-- A client clock set far ahead must not win every future conflict: never accept a time later than the server's.
create or replace function public.repertoires_clamp_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = least(coalesce(new.updated_at, clock_timestamp()), clock_timestamp());
  return new;
end;
$$;

create trigger repertoires_clamp before insert or update on public.repertoires
  for each row execute function public.repertoires_clamp_time();

alter table public.repertoires enable row level security;

-- Same rule as games: only the project's owner, and only their own rows.
create policy "owner's repertoires" on public.repertoires
  for all to authenticated
  using ((select auth.uid()) = user_id and (select private.is_project_owner()))
  with check ((select auth.uid()) = user_id and (select private.is_project_owner()));
