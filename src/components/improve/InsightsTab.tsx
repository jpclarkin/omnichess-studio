import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { MISTAKE_LABELS, conversionCaption, type Insights, type MistakeType, type RatingSeries } from "../../services/insights";
import type { PerfTrend, PerfTrends } from "../../services/performanceTrend";
import { MIN_ESTIMATED_GAMES, PERF_WINDOW, insufficientLine } from "../../services/performanceTrend";
import { fmtDate, fmtPawns, fmtPct } from "./hooks";

function Stat({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
  return (
    <div title={title} className="bg-[#11131a] border border-[#232733] rounded-xl px-4 py-3">
      <div className="text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-xl font-bold text-white mt-0.5">{value}</div>
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}

function Delta({ now, before, better }: { now: number | null; before: number | null; better: "up" | "down" }) {
  if (now == null || before == null) return <Minus className="w-3.5 h-3.5 text-slate-500 inline" />;
  const d = now - before;
  if (Math.abs(d) < 0.05) return <Minus className="w-3.5 h-3.5 text-slate-500 inline" />;
  const good = better === "up" ? d > 0 : d < 0;
  const Icon = d > 0 ? TrendingUp : TrendingDown;
  return <Icon className={`w-3.5 h-3.5 inline ${good ? "text-emerald-400" : "text-rose-400"}`} />;
}

function Sparkline({ s }: { s: RatingSeries }) {
  const pts = s.points.slice(-60);
  const min = Math.min(...pts.map((p) => p.rating));
  const max = Math.max(...pts.map((p) => p.rating));
  const span = Math.max(1, max - min);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${(i / Math.max(1, pts.length - 1)) * 160},${36 - ((p.rating - min) / span) * 32}`).join(" ");
  return (
    <svg viewBox="0 0 160 40" className="w-40 h-10" aria-label={`Rating history from ${min} to ${max}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-emerald-400" />
    </svg>
  );
}

function PerfChart({ t }: { t: PerfTrend }) {
  const pts = t.points.slice(-60);
  const vals = pts.flatMap((p) => [p.rating, p.perfAvg]);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1, max - min);
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * 300;
  const y = (v: number) => 56 - ((v - min) / span) * 52;
  const path = (f: (p: (typeof pts)[number]) => number) => pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(f(p))}`).join(" ");
  return (
    <svg viewBox="0 0 300 60" className="w-full h-20" role="img" aria-label={`${t.timeClass}: rating about ${Math.round(pts[pts.length - 1].rating)}, rolling performance estimate about ${Math.round(pts[pts.length - 1].perfAvg)}`}>
      <path d={path((p) => p.rating)} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-sky-400" />
      <path d={path((p) => p.perfAvg)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 2" className="text-amber-400" />
    </svg>
  );
}

function PerformanceTrendCard({ data }: { data: PerfTrends }) {
  const name = (p: string) => (p === "chess.com" ? "Chess.com" : "Lichess");
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
      <h3 className="text-white font-bold text-sm mb-1">Playing level vs your rating</h3>
      <p className="text-xs text-slate-500 mb-3">
        Rolling average of the performance estimate Game Review shows (last {PERF_WINDOW} analyzed games), against the rating you had in each game.
        Single-game estimates are noisy and always use the Lichess scale (no adjustment to your own rating), so watch the trend, not one point.
      </p>
      {data.trends.length === 0 && (
        <div className="text-xs text-slate-400 mb-2">
          Not enough analyzed games yet: this needs at least {MIN_ESTIMATED_GAMES} rated games with an estimate in one time control.
        </div>
      )}
      {data.trends.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.trends.map((t) => (
            <div key={t.platform + t.timeClass} className="bg-[#11131a] border border-[#232733] rounded-lg px-3 py-2">
              <div className="text-xs text-slate-400">{name(t.platform)} · {t.timeClass} · {t.games} estimated games</div>
              <div className="text-sm text-slate-100 my-1">{t.summary}</div>
              {t.platform === "chess.com" && (
                <div className="text-[11px] text-amber-300/80 mb-1">Chess.com ratings run lower than the Lichess scale, so expect the performance line to sit above your rating.</div>
              )}
              <PerfChart t={t} />
              <div className="flex gap-4 text-[11px] text-slate-400">
                <span><span className="text-sky-400">&#9472;</span> Your rating</span>
                <span><span className="text-amber-400">- -</span> Performance (rolling {t.window})</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {data.insufficient.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-slate-400" aria-label="Time controls without enough estimates">
          {data.insufficient.map((i) => (
            <li key={i.platform + i.timeClass}>{insufficientLine(i)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function InsightsTab({ ins, onOpenGame }: { ins: Insights; onOpenGame: (id: string) => void }) {
  if (!ins.windowGames) {
    return <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">No analyzed games yet.</div>;
  }
  const maxMistakes = Math.max(1, ...Object.values(ins.mistakeCounts));
  const types = (Object.keys(MISTAKE_LABELS) as MistakeType[]).filter((t) => ins.mistakeCounts[t] > 0).sort((a, b) => ins.mistakeCounts[b] - ins.mistakeCounts[a]);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-slate-500">Based on your last {ins.windowGames} analyzed games ({ins.analyzedGames} analyzed of {ins.gamesTotal} stored).</p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Record" value={`${ins.record.win}–${ins.record.loss}–${ins.record.draw}`} sub={`W–L–D, last ${ins.windowGames} analyzed`} title={`Wins, losses and draws across your last ${ins.windowGames} analyzed games.`} />
        <Stat label="Avg accuracy" value={fmtPct(ins.avgAccuracy)} sub={`Lichess formula, last ${ins.windowGames} analyzed`} title={`Mean of your per-game accuracy across your last ${ins.windowGames} analyzed games.`} />
        <Stat label="Mistakes / game" value={(ins.totalMistakes / ins.windowGames).toFixed(1)} sub={`${ins.totalMistakes} mistakes + blunders in ${ins.windowGames} analyzed`} title={`Mistakes and blunders you made, divided by your last ${ins.windowGames} analyzed games.`} />
        <Stat
          label="Converted wins"
          value={ins.conversion.winningGames ? `${ins.conversion.converted}/${ins.conversion.winningGames}` : "—"}
          sub={`reached +3 in ${ins.conversion.winningGames} of ${ins.windowGames} analyzed`}
          title={conversionCaption(ins.conversion)}
        />
      </div>

      {ins.ratings.length > 0 && (
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <h3 className="text-white font-bold text-sm mb-3">Ratings (from Chess.com / Lichess)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ins.ratings.map((r) => (
              <div key={r.platform + r.timeClass} className="flex items-center justify-between bg-[#11131a] border border-[#232733] rounded-lg px-3 py-2">
                <div>
                  <div className="text-xs text-slate-400">{r.platform === "chess.com" ? "Chess.com" : "Lichess"} · {r.timeClass}</div>
                  <div className="text-lg font-bold text-white">
                    {r.latest}{" "}
                    {r.change30d !== null && (
                      <span className={`text-xs ${r.change30d >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {r.change30d >= 0 ? "+" : ""}{r.change30d} (30d)
                      </span>
                    )}
                  </div>
                </div>
                <Sparkline s={r} />
              </div>
            ))}
          </div>
        </div>
      )}

      <PerformanceTrendCard data={ins.perfTrends} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <h3 className="text-white font-bold text-sm mb-1">Where your mistakes come from</h3>
          <p className="text-xs text-slate-500 mb-3">
            {ins.timeTroubleMistakes} of {ins.totalMistakes} happened in time trouble.
          </p>
          <div className="space-y-2">
            {types.map((t) => (
              <div key={t}>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>{MISTAKE_LABELS[t]}</span>
                  <span className="font-mono">{ins.mistakeCounts[t]}</span>
                </div>
                <div className="h-1.5 bg-[#202534] rounded-full overflow-hidden mt-1">
                  <div className="h-full bg-amber-500" style={{ width: `${(ins.mistakeCounts[t] / maxMistakes) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <h3 className="text-white font-bold text-sm mb-3">By phase of the game</h3>
          <table className="w-full text-xs">
            <thead className="text-slate-500">
              <tr><th className="text-left font-normal pb-1">Phase</th><th className="text-right font-normal">Accuracy</th><th className="text-right font-normal">Mistakes / 100 moves</th></tr>
            </thead>
            <tbody className="text-slate-200">
              {(["opening", "middlegame", "endgame"] as const).map((p) => (
                <tr key={p} className="border-t border-[#232733]">
                  <td className="py-1.5 capitalize">{p}</td>
                  <td className="text-right font-mono">{fmtPct(ins.phase[p].accuracy)}</td>
                  <td className="text-right font-mono">{ins.phase[p].errorsPer100 == null ? "—" : ins.phase[p].errorsPer100!.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="text-white font-bold text-sm mt-5 mb-2">Last 20 games vs the 20 before</h3>
          <div className="text-xs text-slate-300 space-y-1">
            <div>Accuracy: {fmtPct(ins.recent.accuracy)} vs {fmtPct(ins.previous.accuracy)} <Delta now={ins.recent.accuracy} before={ins.previous.accuracy} better="up" /></div>
            <div>
              Blunders per game: {ins.recent.blundersPerGame?.toFixed(1) ?? "—"} vs {ins.previous.blundersPerGame?.toFixed(1) ?? "—"}{" "}
              <Delta now={ins.recent.blundersPerGame} before={ins.previous.blundersPerGame} better="down" />
            </div>
            <div>Score: {fmtPct(ins.recent.score != null ? ins.recent.score * 100 : null)} vs {fmtPct(ins.previous.score != null ? ins.previous.score * 100 : null)} <Delta now={ins.recent.score} before={ins.previous.score} better="up" /></div>
          </div>
        </div>
      </div>

      <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 overflow-x-auto">
        <h3 className="text-white font-bold text-sm mb-1">Your openings</h3>
        <p className="text-xs text-slate-500 mb-3">"After move 12" is the engine evaluation from your side; negative means you came out of the opening worse.</p>
        <table className="w-full text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="text-left font-normal pb-1">Opening</th><th className="text-left font-normal">As</th>
              <th className="text-right font-normal">Games</th><th className="text-right font-normal">Score</th>
              <th className="text-right font-normal">After move 12</th><th className="text-right font-normal">Accuracy (moves 1–12)</th><th className="text-right font-normal">Latest game</th>
            </tr>
          </thead>
          <tbody className="text-slate-200">
            {ins.openings.slice(0, 15).map((o) => (
              <tr key={o.key} className="border-t border-[#232733]">
                <td className="py-1.5">{o.name}</td>
                <td>{o.color === "w" ? "White" : "Black"}</td>
                <td className="text-right font-mono">{o.games}</td>
                <td className="text-right font-mono">{fmtPct(o.score * 100)}</td>
                <td className={`text-right font-mono ${(o.avgEvalAt12 ?? 0) <= -60 ? "text-rose-400" : (o.avgEvalAt12 ?? 0) >= 60 ? "text-emerald-400" : ""}`}>{fmtPawns(o.avgEvalAt12)}</td>
                <td className="text-right font-mono">{fmtPct(o.openingAccuracy)}</td>
                <td className="text-right">
                  <button onClick={() => onOpenGame(o.latestGameId)} title="Open your most recent game in this opening" className="text-sky-300 hover:text-sky-200 cursor-pointer">{fmtDate(o.latestEndTime)}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
