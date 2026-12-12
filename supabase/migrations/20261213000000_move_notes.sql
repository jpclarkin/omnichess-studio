-- Notes on a move, for the optional cloud copy.
-- The browser stays the primary store; this table only matters once the user turns on cloud sync.
-- Same access rule as practice events and coaching prefs: only the project's owner, and only their own rows.

-- One row per note. The id is the app's note key (`<gameId>#<ply>` or `h:<position hash>`), so there is one note per position.
create table public.move_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  -- The note as the app keeps it: text (at most 1000 characters), fen, san, game id, ply, created/updated times.
  -- The size limit leaves room for 1000 characters of multi-byte text.
  note jsonb not null check (jsonb_typeof(note) = 'object' and pg_column_size(note) <= 8192),
  -- Set by the app (the time of the edit) so devices can compare edits; see the trigger below.
  updated_at timestamptz not null default clock_timestamp(),
  -- A deleted note stays as a tombstone so the delete reaches the user's other browsers.
  deleted boolean not null default false,
  primary key (user_id, id)
);

create index move_notes_user_updated_idx on public.move_notes (user_id, updated_at);

-- A client clock set far ahead must not win every future conflict: never accept a time later than the server's.
create or replace function public.move_notes_clamp_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = least(coalesce(new.updated_at, clock_timestamp()), clock_timestamp());
  return new;
end;
$$;

create trigger move_notes_clamp before insert or update on public.move_notes
  for each row execute function public.move_notes_clamp_time();

alter table public.move_notes enable row level security;

create policy "owner's move notes" on public.move_notes
  for all to authenticated
  using ((select auth.uid()) = user_id and (select private.is_project_owner()))
  with check ((select auth.uid()) = user_id and (select private.is_project_owner()));
