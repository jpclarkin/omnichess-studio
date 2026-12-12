---
name: add-migration
description: Add a Supabase schema change for optional cloud sync - write a new migration file, show the full SQL to the owner, and only after explicit approval apply it to the project and verify it. Use when the app needs a new table, column, constraint or policy.
disable-model-invocation: true
---

# Add a Supabase migration

Cloud sync is optional and the database belongs to the owner. **Never apply SQL (Supabase `apply_migration`, `execute_sql` writes, CLI push) without explicit approval of the exact SQL in this conversation.** Reads (list tables, advisors) are fine.

1. **Look first.** Read the existing files in `supabase/migrations/` and list the live tables (read-only) so you extend what exists rather than duplicating it.
2. **Write the file** `supabase/migrations/<YYYYMMDDHHMMSS>_<snake_name>.sql`, timestamp later than every existing file. Follow the conventions in `20261211000000_practice_log.sql`:
   - `enable row level security` on every new table, with owner policies: `using ((select auth.uid()) = user_id and (select private.is_project_owner()))` and the same in `with check`.
   - Size checks on free-form data (`jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 4096`, `char_length(...) <= N`).
   - Functions and triggers: `set search_path = ''`, fully qualified names, `security invoker` unless there is a reason.
   - Changing a check constraint: drop and re-add it, as `20261212000000_practice_events_engine_match.sql` does for `practice_events_kind_check` when adding a kind (`engine_match`). Existing rows must still satisfy it.
3. **Keep the app compatible.** Client code that reads or writes the new table or column must tolerate it not being migrated yet (catch the error, keep the local copy working, no crash, no data loss). `supabase/README.md` lists the migrations; add the new file there if it enumerates them.
4. **Show the owner the full SQL** (paste the file) and what it changes, then stop and wait. Approval for one migration doesn't carry to the next.
5. **After explicit approval only:** apply with the Supabase `apply_migration` tool using the same name and SQL as the file. Then verify read-only: tables and columns, `pg_policies`, constraints (`pg_constraint`), and RLS enabled. Run the security advisor (`get_advisors`, type security) and report anything new.
6. Commit the file on a feature branch and ship it with the `ship-pr` skill. Tell the owner whether it was applied.
