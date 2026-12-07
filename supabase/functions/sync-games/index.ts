/**
 * Scheduled game sync (see supabase/migrations/*_sync_schedule.sql). For every
 * row in `sync_accounts`, fetches new games from Chess.com and Lichess and adds
 * them to `games`. Stockfish analysis still happens in the browser app, which
 * writes it back to the same rows.
 *
 * Deployed with verify_jwt off: it takes no input and only ever adds a user's
 * own public games. Each account is claimed atomically and skipped if it was
 * synced in the last 10 minutes, so repeated or parallel calls can't multiply
 * requests to Chess.com and Lichess.
 * If the request carries a signed-in user's token, only that user is synced.
 */
import { createClient } from "jsr:@supabase/supabase-js@2";
import { fetchChessComGames, fetchLichessGames } from "../../../src/services/platforms.ts";
import { toCloudRow } from "../../../src/services/cloudRecord.ts";

type GameRecord = Awaited<ReturnType<typeof fetchLichessGames>>[number];

const MIN_INTERVAL_MS = 10 * 60 * 1000;

interface SyncAccount {
  user_id: string;
  lichess_username: string | null;
  chesscom_username: string | null;
  initial_games: number;
}

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

async function newestEndTime(userId: string, platform: string): Promise<number | null> {
  const { data, error } = await admin
    .from("games")
    .select("end_time")
    .eq("user_id", userId)
    .eq("platform", platform)
    .order("end_time", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ? Date.parse(data[0].end_time) : null;
}

async function syncAccount(acc: SyncAccount): Promise<{ added: number; errors: string[] }> {
  const errors: string[] = [];
  const fetched: GameRecord[] = [];
  if (acc.chesscom_username?.trim()) {
    try {
      fetched.push(...(await fetchChessComGames(acc.chesscom_username, await newestEndTime(acc.user_id, "chess.com"), acc.initial_games)));
    } catch (e) {
      errors.push(`Chess.com: ${(e as Error).message}`);
    }
  }
  if (acc.lichess_username?.trim()) {
    try {
      fetched.push(...(await fetchLichessGames(acc.lichess_username, await newestEndTime(acc.user_id, "lichess"), acc.initial_games)));
    } catch (e) {
      errors.push(`Lichess: ${(e as Error).message}`);
    }
  }
  const rows = fetched.map((g) => toCloudRow(g, acc.user_id, false));
  let added = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { data, error } = await admin
      .from("games")
      .upsert(chunk, { onConflict: "user_id,id", ignoreDuplicates: true })
      .select("id");
    if (error) {
      errors.push(`Saving games: ${error.message}`);
      break;
    }
    added += data?.length ?? 0;
  }
  await admin
    .from("sync_accounts")
    .update({ last_error: errors.length ? errors.join(" ") : null })
    .eq("user_id", acc.user_id);
  return { added, errors };
}

/** Marks the account as syncing now, unless another run did so in the last MIN_INTERVAL_MS. */
async function claim(userId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - MIN_INTERVAL_MS).toISOString();
  const { data, error } = await admin
    .from("sync_accounts")
    .update({ last_synced_at: new Date().toISOString() })
    .eq("user_id", userId)
    .or(`last_synced_at.is.null,last_synced_at.lt."${cutoff}"`)
    .select("user_id");
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

Deno.serve(async (req) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  let onlyUser: string | null = null;
  const auth = req.headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) {
    const { data } = await admin.auth.getUser(auth.slice(7));
    onlyUser = data.user?.id ?? null;
  }

  let query = admin.from("sync_accounts").select("user_id, lichess_username, chesscom_username, initial_games");
  if (onlyUser) query = query.eq("user_id", onlyUser);
  const { data: accounts, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500, headers: cors });

  let added = 0;
  let failed = 0;
  for (const acc of (accounts ?? []) as SyncAccount[]) {
    try {
      if (!(await claim(acc.user_id))) continue;
      const r = await syncAccount(acc);
      added += r.added;
      if (r.errors.length) failed++;
    } catch {
      failed++;
    }
  }
  // A signed-in caller gets their own totals; anyone else learns nothing about the accounts.
  return Response.json(onlyUser ? { ok: true, added, failed } : { ok: true }, { headers: cors });
});
