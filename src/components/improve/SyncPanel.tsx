import { useEffect, useState } from "react";
import { RefreshCw, Settings2, Loader2, AlertTriangle, CheckCircle2, Pause, Play } from "lucide-react";
import { syncService, estimateSecondsLeft } from "../../services/syncService";
import { accountsRequest } from "../../services/accountsRequest";
import { isAccountNotFoundMessage } from "../../services/platforms";
import { cloudSync } from "../../services/cloudSync";
import { CloudSettings } from "./CloudSettings";
import { useSyncStatus } from "./hooks";
import { analysisProgressText, inlineSyncStatus, queueNote, relativeTimeAgo, TRANSIENT_STATUS_MS } from "../../services/syncStatusText";

function fmtEta(sec: number): string {
  if (sec < 90) return `${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 90) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function SyncPanel({
  gameCount,
  analyzedCount,
  pendingCount,
}: {
  gameCount: number;
  /** Stored games that already have a Stockfish analysis. */
  analyzedCount: number;
  /** Stored games still waiting for analysis (excluding ones that failed). */
  pendingCount: number;
}) {
  const status = useSyncStatus();
  const [editing, setEditing] = useState(!syncService.hasAccounts());
  const [form, setForm] = useState(() => syncService.getSettings());

  // "Fix username" links elsewhere in the app ask for the Accounts form to open.
  useEffect(() => {
    const open = () => {
      if (accountsRequest.consume()) {
        setForm(syncService.getSettings());
        setEditing(true);
      }
    };
    open();
    return accountsRequest.subscribe(open);
  }, []);

  // Re-render when a transient result is due to fade, and once a minute so "Last sync N min ago" stays current.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const fade = status.messageAt ? Math.max(0, status.messageAt + TRANSIENT_STATUS_MS - Date.now()) + 50 : null;
    const t1 = fade != null ? window.setTimeout(() => setNow(Date.now()), fade) : undefined;
    const t2 = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      if (t1 !== undefined) window.clearTimeout(t1);
      window.clearInterval(t2);
    };
  }, [status.messageAt]);

  const hasAccounts = syncService.hasAccounts();
  const busy = status.phase === "fetching" || status.phase === "analyzing";
  const analyzing = status.phase === "analyzing";
  const paused = syncService.getSettings().analysisPaused;
  const secLeft = estimateSecondsLeft(status.analyzeDone, status.analyzeTotal, status.analyzeStartedAt);
  const perMin =
    status.analyzeStartedAt && status.analyzeDone >= 3
      ? (status.analyzeDone / Math.max(1, Date.now() - status.analyzeStartedAt)) * 60000
      : null;
  const progressText = analysisProgressText({
    done: status.analyzeDone,
    total: status.analyzeTotal,
    analyzedCount,
    gameCount,
    perMin,
    etaLabel: secLeft != null ? fmtEta(secLeft) : null,
  });
  const inline = inlineSyncStatus(status, hasAccounts, progressText, now);
  const note = analyzing ? "" : queueNote(pendingCount, paused);
  const smallBtn =
    "px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-[11px] font-semibold rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer";

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    // Not `...form`: it holds a stale copy of the pause flag.
    syncService.saveSettings({
      initialGames: form.initialGames,
      analysisDepth: form.analysisDepth,
      autoSync: form.autoSync,
      autoAnalyzeLimit: form.autoAnalyzeLimit,
      analysisWorkers: form.analysisWorkers,
      chesscomUsername: form.chesscomUsername.trim(),
      lichessUsername: form.lichessUsername.trim(),
      lichessToken: form.lichessToken.trim(),
    });
    setEditing(false);
    cloudSync
      .pushAccounts({ chesscomUsername: form.chesscomUsername, lichessUsername: form.lichessUsername, initialGames: form.initialGames })
      .catch((err) => console.warn("[cloud] could not save accounts", err));
    void syncService.syncNow();
  };

  const s = syncService.getSettings();
  const input = "w-full bg-[#0f1118] border border-[#2b3142] rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500";

  return (
    <div className="relative overflow-hidden bg-[#151822] border border-[#2b3142] rounded-2xl p-4 md:p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[16rem] flex-1">
          {/* Status sits inline on the title row (always one line high, truncated), so nothing below moves. */}
          <div className="flex items-center gap-x-3 min-w-0 h-6">
            <h2 className="text-white font-bold text-base shrink-0">My Improvement</h2>
            {inline && (
              <>
                <span className="min-w-0 flex items-center gap-1.5 text-xs" title={inline.text}>
                  {inline.kind === "busy" ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-emerald-400" />
                  ) : inline.kind === "error" ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  ) : (
                    <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${inline.neutral ? "text-slate-500" : "text-emerald-400"}`} />
                  )}
                  <span className={`truncate ${inline.kind === "error" ? "text-amber-300" : inline.neutral ? "text-slate-400" : "text-slate-300"}`}>{inline.text}</span>
                </span>
                {inline.kind === "error" && status.errors.some(isAccountNotFoundMessage) && (
                  <button onClick={() => accountsRequest.request()} className={`${smallBtn} shrink-0 !py-0.5`}>
                    <Settings2 className="w-3 h-3" /> Fix username
                  </button>
                )}
              </>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {syncService.hasAccounts() ? (
              <>
                Syncing{" "}
                {[s.chesscomUsername && `Chess.com: ${s.chesscomUsername}`, s.lichessUsername && `Lichess: ${s.lichessUsername}`]
                  .filter(Boolean)
                  .join(" · ")}{" "}
                · {gameCount} games stored · last checked {relativeTimeAgo(status.lastSyncAt, now)}
                {note && ` · ${note}`}
              </>
            ) : (
              "Add your Chess.com and/or Lichess username to pull in your games automatically."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasAccounts && analyzing && (
            <button onClick={() => syncService.pauseAnalysis()} className={smallBtn}>
              <Pause className="w-3 h-3" /> Pause
            </button>
          )}
          {hasAccounts && !analyzing && paused && (
            <button onClick={() => syncService.resumeAnalysis()} className={smallBtn}>
              <Play className="w-3 h-3" /> Resume
            </button>
          )}
          {hasAccounts && !analyzing && pendingCount > 0 && (
            <button onClick={() => syncService.analyzeRemaining()} className={smallBtn}>
              Analyze remaining {pendingCount}
            </button>
          )}
          <button
            onClick={() => setEditing((v) => !v)}
            className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" /> Accounts
          </button>
          <button
            disabled={busy || !syncService.hasAccounts()}
            onClick={() => void syncService.syncNow()}
            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold rounded-lg border border-emerald-500/50 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Sync now
          </button>
        </div>
      </div>

      {hasAccounts && analyzing && status.analyzeTotal > 0 && (
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-[#232733]">
          <div className="bg-emerald-500 h-full transition-all" style={{ width: `${(status.analyzeDone / status.analyzeTotal) * 100}%` }} />
        </div>
      )}

      {editing && (
        <form onSubmit={save} className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[#262c3d] pt-4">
          <label className="text-xs text-slate-400">
            Chess.com username
            <input className={input} value={form.chesscomUsername} onChange={(e) => setForm({ ...form, chesscomUsername: e.target.value })} placeholder="e.g. hikaru" />
          </label>
          <label className="text-xs text-slate-400">
            Lichess username
            <input className={input} value={form.lichessUsername} onChange={(e) => setForm({ ...form, lichessUsername: e.target.value })} placeholder="e.g. DrNykterstein" />
          </label>
          <label className="text-xs text-slate-400">
            Games to import on first sync (per site)
            <input type="number" min={10} max={300} className={input} value={form.initialGames} onChange={(e) => setForm({ ...form, initialGames: Number(e.target.value) || 60 })} />
          </label>
          <label className="text-xs text-slate-400">
            Analysis depth (higher = slower, more accurate)
            <select className={input} value={form.analysisDepth} onChange={(e) => setForm({ ...form, analysisDepth: Number(e.target.value) })}>
              <option value={10}>10 — fast</option>
              <option value={12}>12 — recommended</option>
              <option value={14}>14 — thorough</option>
              <option value={16}>16 — slow</option>
            </select>
          </label>
          <label className="text-xs text-slate-400 md:col-span-2">
            Lichess API token (optional — needed for the Lichess opening explorer)
            <input type="password" className={input} value={form.lichessToken} onChange={(e) => setForm({ ...form, lichessToken: e.target.value })} placeholder="lip_…" />
            <span className="block mt-1 text-[11px] text-slate-500">
              Create one with no scopes at lichess.org/account/oauth/token. It's stored only in this browser.
            </span>
          </label>
          <label className="text-xs text-slate-400">
            Parallel engines (more = faster, uses more CPU)
            <input type="number" min={1} max={8} className={input} value={form.analysisWorkers} onChange={(e) => setForm({ ...form, analysisWorkers: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} />
          </label>
          <label className="text-xs text-slate-400">
            Analyze automatically: newest N games (0 = only when I ask)
            <input type="number" min={0} max={2000} className={input} value={form.autoAnalyzeLimit} onChange={(e) => setForm({ ...form, autoAnalyzeLimit: Math.max(0, Number(e.target.value) || 0) })} />
            <span className="block mt-1 text-[11px] text-slate-500">
              0 = only when I ask. Older games wait for “Analyze remaining”.
            </span>
          </label>
          <label className="text-xs text-slate-300 flex items-center gap-2 md:col-span-2">
            <input type="checkbox" checked={form.autoSync} onChange={(e) => setForm({ ...form, autoSync: e.target.checked })} />
            Check for new games automatically when I open the app
          </label>
          <div className="md:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 text-xs text-slate-300 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer">
              Save &amp; sync
            </button>
          </div>
        </form>
      )}
      {editing && <CloudSettings />}
    </div>
  );
}
