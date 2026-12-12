import { friendlyCloudError } from "../../services/cloudErrors";
import { useEffect, useState } from "react";
import { Cloud, Loader2 } from "lucide-react";
import { cloudSync, type CloudState } from "../../services/cloudSync";
import { notesStatusText } from "../../services/moveNotesSync";
import { practiceStatusText } from "../../services/practiceStatus";
import { syncService } from "../../services/syncService";

function when(t: number | null): string {
  return t ? new Date(t).toLocaleString() : "not yet";
}

/**
 * Optional cloud sync settings: connect a Supabase project, sign in, and the
 * server keeps syncing games while the app is closed (see supabase/README.md).
 */
export function CloudSettings() {
  const [state, setState] = useState<CloudState>(() => cloudSync.getState());
  const [config, setConfig] = useState(() => cloudSync.getConfig() ?? { url: "", publishableKey: "" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => cloudSync.subscribe(setState), []);
  useEffect(() => {
    if (state.user) {
      void cloudSync.refreshServerStatus();
      void cloudSync.refreshPracticeStatus();
    }
  }, [state.user]);

  const input = "w-full bg-[#0f1118] border border-[#2b3142] rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500";
  const btn = "px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer";
  const primary = "px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer";

  const run = async (fn: () => Promise<string | null | void>) => {
    setBusy(true);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) setNote(msg);
    } catch (e) {
      setNote(friendlyCloudError(e));
    } finally {
      setBusy(false);
    }
  };

  /** After signing in: register the accounts, merge both archives, then sync as usual. */
  const afterSignIn = async () => {
    const s = syncService.getSettings();
    await cloudSync.pushAccounts({ chesscomUsername: s.chesscomUsername, lichessUsername: s.lichessUsername, initialGames: s.initialGames });
    await cloudSync.pull();
    await cloudSync.pushAll();
    void cloudSync.syncRepertoire();
    void cloudSync.syncPractice();
    void cloudSync.syncNotes();
    void syncService.syncNow();
    return "Signed in. This browser's games are being copied to the cloud.";
  };

  return (
    <div className="mt-4 border-t border-[#262c3d] pt-4 text-xs text-slate-400">
      <div className="flex items-center gap-2 text-slate-200 font-semibold text-sm">
        <Cloud className="w-4 h-4" /> Cloud sync (optional)
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        Keeps a copy of your games in your own Supabase project. A server job there checks Chess.com and Lichess every few
        hours, even when this app is closed, and your analysis follows you to other browsers.
      </p>

      {!state.configured && (
        <form
          className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => cloudSync.setConfig(config));
          }}
        >
          <label>
            Project URL
            <input className={input} value={config.url} onChange={(e) => setConfig({ ...config, url: e.target.value })} placeholder="https://xxxx.supabase.co" />
          </label>
          <label>
            Publishable key
            <input className={input} value={config.publishableKey} onChange={(e) => setConfig({ ...config, publishableKey: e.target.value })} placeholder="sb_publishable_…" />
          </label>
          <div className="md:col-span-2 flex justify-end">
            <button type="submit" disabled={busy || !config.url.trim() || !config.publishableKey.trim()} className={primary}>
              Connect
            </button>
          </div>
        </form>
      )}

      {state.configured && !state.user && (
        <form
          className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await cloudSync.signIn(email, password);
              return afterSignIn();
            });
          }}
        >
          <label>
            Email
            <input type="email" autoComplete="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="md:col-span-2 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={busy} className={btn} onClick={() => void run(() => cloudSync.setConfig(null))}>
              Disconnect project
            </button>
            <button
              type="button"
              disabled={busy || !email || password.length < 6}
              className={btn}
              onClick={() =>
                void run(async () =>
                  (await cloudSync.signUp(email, password))
                    ? "Account created. Confirm it from the email Supabase sent, then sign in here."
                    : afterSignIn()
                )
              }
            >
              Create account
            </button>
            <button type="submit" disabled={busy || !email || !password} className={primary}>
              Sign in
            </button>
          </div>
        </form>
      )}

      {state.user && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-slate-300">
            Signed in as {state.user.email ?? "your account"} · server last checked {when(state.serverLastSyncAt)}
            {state.serverError ? ` · ${state.serverError}` : ""}
          </span>
          <span className="basis-full text-[11px] text-slate-500" aria-live="polite">
            Practice log and preferences: {practiceStatusText(state)}{notesStatusText(state) ? ` · ${notesStatusText(state)}` : ""}
          </span>
          <span className="ml-auto flex gap-2">
            <button disabled={busy} className={btn} onClick={() => void run(async () => (await cloudSync.pushAll(), "Uploaded this browser's games."))}>
              Upload this browser's games
            </button>
            <button disabled={busy} className={btn} onClick={() => void run(() => cloudSync.signOut())}>
              Sign out
            </button>
          </span>
        </div>
      )}

      {(busy || note) && (
        <div className="mt-2 flex items-center gap-2 text-slate-300">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />}
          {note}
        </div>
      )}
    </div>
  );
}
