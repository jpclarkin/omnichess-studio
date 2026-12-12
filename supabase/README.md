# Cloud sync (optional)

OmniChess works entirely in the browser by default. This folder adds an optional
[Supabase](https://supabase.com) backend so your games aren't tied to one browser:

- **`sync_accounts`**: your Chess.com / Lichess usernames, saved from the app's Accounts panel.
- **`games`**: every synced game, plus the Stockfish analysis the app computes in your browser.
- **`repertoires`**: your opening repertoire PGN (one row per color), so clearing browser data doesn't lose it.
  The browser copy stays primary; the newest edit per color wins.
- **`practice_events`** and **`coaching_prefs`**: the practice log (drill and puzzle attempts, plan ticks, bot games)
  and your coaching preferences, so they follow you across browsers. The browser copy stays primary; events are
  uploaded in batches and merged by id, and the newest preferences edit wins.
- **`sync-games` Edge Function**: fetches new games for each account. A `pg_cron` job calls it every 3 hours,
  so games arrive even while the app is closed. It skips an account synced in the last 10 minutes.

Only the project's owner (the first account created on it) can read or write data, and only their own rows.
The Edge Function uses the service role. An upload without analysis never erases analysis already in the cloud.
Stockfish still runs only in the browser; games the server adds are analyzed the next time you open the app.

## Set up

1. Create a Supabase project (the free plan is enough).
2. Apply the SQL in `migrations/` in order (SQL editor, or `supabase db push`). In
   `*_sync_schedule.sql`, replace `YOUR-PROJECT-REF` with your project ref first.
3. Deploy the function with JWT verification off:
   `supabase functions deploy sync-games --no-verify-jwt`.
   It imports `src/services/platforms.ts` and `cloudRecord.ts` (which import types from `gameTypes.ts` and
   `src/types/chess.ts`), so deploy from the repo root. If your CLI won't bundle files outside
   `supabase/functions`, copy those four files next to `index.ts` and point the imports at `./`.
4. In the app: **My Improvement → Accounts → Cloud sync**, paste the project URL and publishable key
   (Project Settings → API), create an account, confirm it from the email, and sign in.
   Signing in uploads the games already in that browser.
5. Once your account exists, turn off new sign-ups (Authentication → Sign In / Providers). Other accounts
   can't see or change your data, but there's no reason to let anyone create one.

Free projects pause after a period of inactivity; restore it from the Supabase dashboard if sync stops.
