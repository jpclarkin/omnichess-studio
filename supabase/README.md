# Cloud sync (optional)

OmniChess works entirely in the browser by default. This folder adds an optional
[Supabase](https://supabase.com) backend so your games aren't tied to one browser:

- **`sync_accounts`**: your Chess.com / Lichess usernames, saved from the app's Accounts panel.
- **`games`**: every synced game, plus the Stockfish analysis the app computes in your browser.
- **`sync-games` Edge Function**: fetches new games for each account. A `pg_cron` job calls it every 3 hours,
  so games arrive even while the app is closed. It skips an account synced in the last 10 minutes.

Row-level security limits each signed-in user to their own rows. The Edge Function uses the service role.
Stockfish still runs only in the browser; games the server adds are analyzed the next time you open the app.

## Set up

1. Create a Supabase project (the free plan is enough).
2. Apply the SQL in `migrations/` in order (SQL editor, or `supabase db push`). In
   `*_sync_schedule.sql`, replace `YOUR-PROJECT-REF` with your project ref first.
3. Deploy the function with JWT verification off:
   `supabase functions deploy sync-games --no-verify-jwt`.
   It imports `src/services/platforms.ts` and `src/services/cloudRecord.ts`, so deploy from the repo root.
4. In the app: **My Improvement → Accounts → Cloud sync**, paste the project URL and publishable key
   (Project Settings → API), create an account, confirm it from the email, and sign in.
   Signing in uploads the games already in that browser.
5. Optional: once your account exists, turn off new sign-ups (Authentication → Sign In / Providers) so nobody
   else can create one on your project.

Free projects pause after a period of inactivity; restore it from the Supabase dashboard if sync stops.
