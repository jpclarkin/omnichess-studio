-- Safety fixes from review.
--
-- 1. updated_at uses clock_timestamp() (the moment of the write) instead of
--    now() (the start of the transaction), so the app's pull cursor sees rows in
--    the order they were written.
-- 2. An upload that carries no analysis never erases analysis already in the
--    cloud (e.g. a browser that hasn't analysed a game yet re-uploads it).
-- 3. Only the project's owner (the first account created) can read or write
--    data, so an account someone else creates on the project can't use it.

alter table public.games alter column updated_at set default clock_timestamp();
alter table public.sync_accounts alter column updated_at set default clock_timestamp();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

create or replace function public.games_keep_analysis()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.analysis is null and old.analysis is not null then
    new.analysis = old.analysis;
    new.analysis_error = old.analysis_error;
  end if;
  return new;
end;
$$;

-- Runs before games_touch (triggers fire in name order).
create trigger games_keep_analysis before update on public.games
  for each row execute function public.games_keep_analysis();

-- The owner is the earliest account on the project. Kept in a schema the API
-- doesn't expose, so it can't be called over REST.
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.is_project_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from (select id from auth.users order by created_at, id limit 1) o
    where o.id = (select auth.uid())
  );
$$;

revoke all on function private.is_project_owner() from public, anon;
grant execute on function private.is_project_owner() to authenticated;

drop policy "own sync account" on public.sync_accounts;
drop policy "own games" on public.games;

create policy "owner's sync account" on public.sync_accounts
  for all to authenticated
  using ((select auth.uid()) = user_id and (select private.is_project_owner()))
  with check ((select auth.uid()) = user_id and (select private.is_project_owner()));

create policy "owner's games" on public.games
  for all to authenticated
  using ((select auth.uid()) = user_id and (select private.is_project_owner()))
  with check ((select auth.uid()) = user_id and (select private.is_project_owner()));
