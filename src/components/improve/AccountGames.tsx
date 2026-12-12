import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Trash2 } from "lucide-react";
import { cloudSync } from "../../services/cloudSync";
import { gameStore, type GameRecord } from "../../services/gameStore";
import { syncService } from "../../services/syncService";
import { deletionSummary, groupByAccount, type AccountGroup } from "../../services/accountGames";
import { fmtDate, useSyncStatus } from "./hooks";

const BUSY_NOTE = "Sync or analysis is running. Deleting waits until it finishes.";
const BUSY_NOTE_FULL = "Sync or analysis is running. Deleting is available when it finishes, so a game being analyzed isn't saved back.";

const siteName = (p: AccountGroup["platform"]) => (p === "chess.com" ? "Chess.com" : "Lichess");

/**
 * Lists the accounts the saved games came from and lets the user delete everything saved for one of them,
 * for accounts they no longer use. Deletes from the cloud copy first (if cloud sync is on), then from this browser.
 */
export function AccountGames({ games }: { games: GameRecord[] }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [alsoStop, setAlsoStop] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const status = useSyncStatus();
  const busy = status.phase === "fetching" || status.phase === "analyzing";
  const cloudOn = !!cloudSync.getState().user;

  const settings = syncService.getSettings();
  const groups = useMemo(() => groupByAccount(games, settings), [games, settings.chesscomUsername, settings.lichessUsername]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!groups.length && !done) return null;

  const startConfirm = (g: AccountGroup) => {
    setConfirming(g.key);
    setAlsoStop(false);
    setError(null);
    setDone(null);
  };

  const remove = async (g: AccountGroup) => {
    setWorking(true);
    setError(null);
    try {
      // Cloud first: if it fails nothing local is touched, so nothing is half-deleted.
      await cloudSync.deleteGames(g.ids);
      await gameStore.removeMany(g.ids);
      if (g.syncing && alsoStop) {
        const next = g.platform === "chess.com" ? { chesscomUsername: "" } : { lichessUsername: "" };
        syncService.saveSettings(next);
        const s = syncService.getSettings();
        cloudSync
          .pushAccounts({ chesscomUsername: s.chesscomUsername, lichessUsername: s.lichessUsername, initialGames: s.initialGames })
          .catch((err) => console.warn("[cloud] could not save accounts", err));
      }
      setConfirming(null);
      setDone(`Deleted ${g.count} ${g.count === 1 ? "game" : "games"} from ${siteName(g.platform)} account ${g.username}.`);
    } catch (e) {
      setError(`Couldn't delete: ${(e as Error).message}. Nothing was removed from this browser.`);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl mb-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold text-slate-200 cursor-pointer"
      >
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        Manage accounts
        <span className="text-xs font-normal text-slate-500">delete the games saved for an account you no longer use</span>
      </button>

      {open && (
        <div className="px-4 pb-4 flex flex-col gap-2">
          {done && <p role="status" className="text-xs text-emerald-300">{done}</p>}
          {/* Fixed one-line height (text truncates, full text in the tooltip), so the account rows below never move
              when a sync starts or ends. */}
          <p
            className="text-xs text-amber-300 h-4 truncate"
            aria-live="polite"
            title={busy ? BUSY_NOTE_FULL : undefined}
          >
            {busy ? BUSY_NOTE : ""}
          </p>
          {groups.map((g) => (
            <div key={g.key} className="bg-[#0f1118] border border-[#232733] rounded-lg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm text-white font-semibold truncate">
                    {siteName(g.platform)} · {g.username}
                    {g.syncing && <span className="ml-2 text-[10px] font-normal text-emerald-300 border border-emerald-500/40 rounded px-1.5 py-0.5">syncing now</span>}
                  </div>
                  <div className="text-xs text-slate-400">
                    {g.count} {g.count === 1 ? "game" : "games"} · {g.analyzed} analyzed · {fmtDate(g.firstEndTime)} to {fmtDate(g.lastEndTime)}
                  </div>
                </div>
                {confirming !== g.key && (
                  <button
                    type="button"
                    disabled={busy || working}
                    onClick={() => startConfirm(g)}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete games
                  </button>
                )}
              </div>

              {confirming === g.key && (
                <div className="mt-3 border-t border-[#232733] pt-3 flex flex-col gap-2" role="alertdialog" aria-label={`Delete games for ${g.username}`}>
                  {deletionSummary(g, cloudOn).map((line) => (
                    <p key={line} className="text-xs text-slate-300">{line}</p>
                  ))}
                  {g.syncing && (
                    <label className="flex items-start gap-2 text-xs text-amber-200 cursor-pointer">
                      <input type="checkbox" checked={alsoStop} onChange={(e) => setAlsoStop(e.target.checked)} className="mt-0.5" />
                      <span>This account is still set up for syncing, so unless you stop syncing it too, its games return on the next sync. Tick to stop syncing this account.</span>
                    </label>
                  )}
                  {cloudOn && <p className="text-[11px] text-slate-500">Other devices keep their own copies until you delete there too.</p>}
                  {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={working || busy}
                      onClick={() => void remove(g)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-700 hover:bg-rose-600 text-white disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      {working && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Delete {g.count} {g.count === 1 ? "game" : "games"}
                    </button>
                    <button
                      type="button"
                      disabled={working}
                      onClick={() => {
                        setConfirming(null);
                        setError(null);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#30384c] text-slate-200 hover:bg-[#212634] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
