import { ChartYAxis } from "./ChartYAxis";
import type { ReactNode } from "react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { MISTAKE_LABELS, conversionCaption, timeTroubleRule, type Insights, type OpeningStat, type MistakeType, type RatingSeries } from "../../services/insights";
import type { PerfTrend, PerfTrends } from "../../services/performanceTrend";
import { MIN_ESTIMATED_GAMES, PERF_WINDOW, insufficientLine } from "../../services/performanceTrend";
import { TC_LABELS, type TcFilter, type TcKey } from "../../services/timeControlFilter";
import { LOW_SAMPLE_GAMES, MIN_COLUMN_GAMES, type TimeControlComparison } from "../../services/timeControlCompare";
import { EXPECTED_LOW_SAMPLE, expectedHeadline, gapPoints, gapTone, isLowSample } from "../../services/openingExpected";
import { TacticsCard } from "./TacticsCard";
import type { MotifId } from "../../services/tacticMotifs";
import { plural } from "../../services/plural";
import { PatternsCard } from "./PatternsCard";
import type { Pattern, PatternResult } from "../../services/patterns";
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
    <div className="flex items-stretch gap-1.5 pt-3">
      <ChartYAxis min={min} max={max} viewH={40} plotTop={4} plotBottom={36} heightClass="h-10" title="Rating" />
      <div>
        <svg viewBox="0 0 160 40" className="w-40 h-10" aria-label={`Rating history from ${min} to ${max}, last ${pts.length} games`}>
          {[4, 20, 36].map((gy) => (
            <line key={gy} x1="0" x2="160" y1={gy} y2={gy} stroke="currentColor" strokeWidth="0.5" className="text-slate-700" />
          ))}
          <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-emerald-400" />
        </svg>
        <div className="flex justify-between text-[10px] text-slate-500" aria-hidden="true"><span>older</span><span>latest</span></div>
      </div>
    </div>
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
    <div className="flex items-stretch gap-1.5">
      <ChartYAxis min={min} max={max} viewH={60} plotTop={4} plotBottom={56} heightClass="h-20" title="Rating" />
      <div className="flex-1 min-w-0">
        <svg viewBox="0 0 300 60" className="w-full h-20" role="img" aria-label={`${t.timeClass}: rating about ${Math.round(pts[pts.length - 1].rating)}, rolling performance estimate about ${Math.round(pts[pts.length - 1].perfAvg)}; vertical axis is rating from ${Math.round(min)} to ${Math.round(max)}`}>
          {[4, 30, 56].map((gy) => (
            <line key={gy} x1="0" x2="300" y1={gy} y2={gy} stroke="currentColor" strokeWidth="0.5" className="text-slate-700" />
          ))}
          <path d={path((p) => p.rating)} fill="none" stroke="currentColor" strokeWidth="1.5" className="text-sky-400" />
          <path d={path((p) => p.perfAvg)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 2" className="text-amber-400" />
        </svg>
        <div className="flex justify-between text-[10px] text-slate-500" aria-hidden="true">
          <span>older games</span>
          <span>latest ({pts.length} {pts.length === 1 ? "game" : "games"} shown)</span>
        </div>
      </div>
    </div>
  );
}

function PerformanceTrendCard({ data }: { data: PerfTrends }) {
  const name = (p: string) => (p === "chess.com" ? "Chess.com" : "Lichess");
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
      <h3 className="text-white font-bold text-sm mb-1">Playing level vs your rating</h3>
      <p className="text-xs text-slate-500 mb-3">
        Rolling average of the performance estimate Game Review shows (up to the last {PERF_WINDOW} analyzed games; the first points use fewer), against the rating you had in each game.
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
                <span><span className="text-amber-400">- -</span> Performance (rolling avg, up to {PERF_WINDOW} games)</span>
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

const HEADLINE_FALLBACK = "No clear difference yet";

function CompareByTimeControl({ cmp }: { cmp: TimeControlComparison }) {
  if (cmp.columns.length < 2) return null;
  const cols = cmp.columns;
  const rate = (v: number | undefined) => (v == null ? "—" : v.toFixed(1));
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4 overflow-x-auto">
      <h3 className="text-white font-bold text-sm mb-1">Compare by time control</h3>
      <p className="text-xs text-slate-500 mb-3">
        Always uses every time control you have analyzed games in (up to your last 100 analyzed per time control), whatever the selector above says.
      </p>

      <h4 className="text-slate-200 font-semibold text-xs mb-1">Mistakes per analyzed game</h4>
      <p className={`text-xs mb-2 ${cmp.mistakeHeadline ? "text-amber-300" : "text-slate-400"}`}>{cmp.mistakeHeadline ?? HEADLINE_FALLBACK}</p>
      <table className="w-full text-xs">
        <thead className="text-slate-500">
          <tr>
            <th className="text-left font-normal pb-1">Mistake type</th>
            {cols.map((c) => (
              <th key={c.key} className="text-right font-normal px-2 min-w-[4.5rem] align-bottom">{c.label}<div className="text-[10px] leading-tight">{c.games} games{c.comparable ? "" : <><br />(too few)</>}</div></th>
            ))}
          </tr>
        </thead>
        <tbody className="text-slate-200">
          {cmp.mistakes.map((m) => (
            <tr key={m.type} className="border-t border-[#232733]">
              <td className="py-1.5">{m.label}</td>
              {cols.map((c) => {
                const worse = m.flag?.worse === c.key;
                return (
                  <td key={c.key} className={`text-right font-mono ${worse ? "text-amber-300 font-bold" : ""}`} title={worse ? `About ${Number.isFinite(m.flag!.ratio) ? m.flag!.ratio.toFixed(1) + "x" : "much more"} the rate in ${TC_LABELS[m.flag!.better].toLowerCase()}` : undefined}>
                    {rate(m.perGame[c.key])}{worse ? " ▲" : ""}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="border-t border-[#232733]">
            <td className="py-1.5">Avg accuracy</td>
            {cols.map((c) => <td key={c.key} className="text-right font-mono">{fmtPct(c.accuracy)}</td>)}
          </tr>
          <tr className="border-t border-[#232733]">
            <td className="py-1.5" title={`Time trouble: ${timeTroubleRule()}`}>
              Mistakes in time trouble
              <span className="block text-[10px] font-normal text-slate-500">time trouble = {timeTroubleRule()}</span>
            </td>
            {cols.map((c) => <td key={c.key} className="text-right font-mono">{fmtPct(c.timeTroubleShare == null ? null : c.timeTroubleShare * 100)}</td>)}
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500 mt-1">
        ▲ marks a type at least 1.5x as common as in the best time control, with at least 4 such mistakes and {MIN_COLUMN_GAMES}+ analyzed games on each side.
      </p>

      <h4 className="text-slate-200 font-semibold text-xs mt-5 mb-1">Openings by time control</h4>
      <p className={`text-xs mb-2 ${cmp.openingHeadline ? "text-amber-300" : "text-slate-400"}`}>{cmp.openingHeadline ?? HEADLINE_FALLBACK}</p>
      <table className="w-full text-xs">
        <thead className="text-slate-500">
          <tr>
            <th className="text-left font-normal pb-1">Opening</th><th className="text-left font-normal px-2">As</th>
            {cols.map((c) => <th key={c.key} className="text-right font-normal">{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="text-slate-200">
          {cmp.openings.map((o) => (
            <tr key={o.color + o.name} className="border-t border-[#232733]">
              <td className="py-1.5 pr-2 min-w-[8rem]">{o.name}</td>
              <td className="px-2 whitespace-nowrap">{o.color === "w" ? "White" : "Black"}</td>
              {cols.map((c) => {
                const cell = o.cells[c.key as TcKey];
                if (!cell) return <td key={c.key} className="text-right text-slate-600">—</td>;
                const hl = o.flag && (o.flag.high === c.key || o.flag.low === c.key);
                const good = o.flag?.high === c.key;
                return (
                  <td
                    key={c.key}
                    className={`text-right font-mono ${cell.lowSample ? "text-slate-500 italic" : ""} ${hl ? (good ? "text-emerald-400 font-bold" : "text-rose-400 font-bold") : ""}`}
                    title={cell.lowSample ? `Low sample (fewer than ${plural(LOW_SAMPLE_GAMES, "game")})` : undefined}
                  >
                    {Math.round(cell.score * 100)}% <span className="text-slate-500">({cell.games}{cell.lowSample ? ", low" : ""})</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500 mt-1">Score and games per time control. Cells with fewer than {LOW_SAMPLE_GAMES} games are low sample; a highlight needs a 25+ point gap with {LOW_SAMPLE_GAMES}+ games on each side.</p>
    </div>
  );
}

const TONE_CLASS = { good: "text-emerald-400", bad: "text-rose-400", neutral: "" } as const;

function ExpectedCells({ o }: { o: OpeningStat }) {
  const gap = gapPoints(o.score, o.expectedScore);
  const low = o.expectedScore != null && isLowSample(o.expectedGames);
  const tip = o.expectedScore == null
    ? "No analyzed game in this opening reached move 12."
    : `Expected is based on ${o.expectedGames} of ${plural(o.games, "game")} (analyzed and reaching move 12).${low ? ` Low sample (fewer than ${plural(EXPECTED_LOW_SAMPLE, "game")} with an expected figure).` : ""}`;
  const dim = low ? "opacity-60 italic" : "";
  return (
    <>
      <td className={`text-right font-mono px-2 whitespace-nowrap ${dim}`} title={tip}>{o.expectedScore == null ? "—" : fmtPct(o.expectedScore * 100)}</td>
      <td className="text-right font-mono px-2 whitespace-nowrap">{fmtPct(o.score * 100)}</td>
      <td className={`text-right font-mono px-2 whitespace-nowrap ${dim} ${TONE_CLASS[low ? "neutral" : gapTone(gap)]}`} title={tip}>
        {gap == null ? "—" : `${gap > 0 ? "+" : ""}${Math.round(gap)}`}
      </td>
    </>
  );
}

export function InsightsTab({ ins, timeControl = "all", comparison, patterns, progress, patternDueCount, motifDueCount, onPractisePattern, onPractiseMotif, onOpenGame }: { ins: Insights; progress?: ReactNode; patternDueCount?: (p: Pattern) => number; motifDueCount?: (id: MotifId) => number; timeControl?: TcFilter; comparison?: TimeControlComparison; patterns?: PatternResult; onPractisePattern?: (p: Pattern) => void; onPractiseMotif?: (id: MotifId) => void; onOpenGame: (id: string) => void }) {
  const compare = comparison ? <CompareByTimeControl cmp={comparison} /> : null;
  if (!ins.windowGames) {
    return (
      <div className="flex flex-col gap-5">
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">No analyzed games yet{timeControl === "all" ? "" : ` in ${TC_LABELS[timeControl].toLowerCase()}`}.</div>
        {compare}
      </div>
    );
  }
  const openingHeadline = expectedHeadline(ins.openings.map((o) => ({ name: o.name, score: o.score, expected: o.expectedScore, expectedGames: o.expectedGames })));
  const maxMistakes = Math.max(1, ...Object.values(ins.mistakeCounts));
  const types = (Object.keys(MISTAKE_LABELS) as MistakeType[]).filter((t) => ins.mistakeCounts[t] > 0).sort((a, b) => ins.mistakeCounts[b] - ins.mistakeCounts[a]);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-slate-500">Based on your last {ins.windowGames} analyzed {timeControl === "all" ? "" : `${TC_LABELS[timeControl].toLowerCase()} `}games ({ins.analyzedGames} analyzed of {ins.gamesTotal} stored).</p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Record" value={`${ins.record.win}–${ins.record.loss}–${ins.record.draw}`} sub={`W–L–D, last ${ins.windowGames} analyzed`} title={`Wins, losses and draws across your last ${plural(ins.windowGames, "analyzed game")}.`} />
        <Stat label="Avg accuracy" value={fmtPct(ins.avgAccuracy)} sub={`Lichess formula, last ${ins.windowGames} analyzed`} title={`Mean of your per-game accuracy across your last ${plural(ins.windowGames, "analyzed game")}.`} />
        <Stat label="Mistakes / game" value={(ins.totalMistakes / ins.windowGames).toFixed(1)} sub={`${ins.totalMistakes} mistakes + blunders in ${ins.windowGames} analyzed`} title={`Mistakes and blunders you made, divided by your last ${plural(ins.windowGames, "analyzed game")}.`} />
        <Stat
          label="Converted wins"
          value={ins.conversion.winningGames ? `${ins.conversion.converted}/${ins.conversion.winningGames}` : "—"}
          sub={`reached +3 in ${ins.conversion.winningGames} of ${ins.windowGames} analyzed`}
          title={conversionCaption(ins.conversion)}
        />
      </div>

      {patterns && onPractisePattern && <PatternsCard result={patterns} onPractise={onPractisePattern} dueCount={patternDueCount} />}

      {progress}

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

      {onPractiseMotif && <TacticsCard mistakes={ins.mistakes} onPractise={onPractiseMotif} dueCount={motifDueCount} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
          <h3 className="text-white font-bold text-sm mb-1">Where your mistakes come from</h3>
          <p className="text-xs text-slate-500 mb-3">
            <span title={`Time trouble: ${timeTroubleRule()}`}>{ins.timeTroubleMistakes} of {ins.totalMistakes} happened in time trouble</span>
            {" "}(time trouble = {timeTroubleRule()}).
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
              <tr><th className="text-left font-normal pb-1">Phase</th><th className="text-right font-normal px-2 whitespace-nowrap">Accuracy</th><th className="text-right font-normal px-2 whitespace-nowrap">Mistakes / 100 moves</th></tr>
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
        <p className="text-xs text-slate-500 mb-3">"After move 12" is the engine evaluation from your side; negative means you came out of the opening worse. "Expected" is the average win probability that evaluation gives you, per game; the gap is your actual score minus it, in points. Openings with an expected figure from fewer than {EXPECTED_LOW_SAMPLE} games are dimmed as low sample, and "—" means no analyzed game reached move 12.</p>
        {openingHeadline && <p className="text-sm text-slate-200 bg-[#11131a] border border-[#232733] rounded-lg p-2.5 mb-3">{openingHeadline}</p>}
        <table className="w-full text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="text-left font-normal pb-1">Opening</th><th className="text-left font-normal px-2">As</th>
              <th className="text-right font-normal px-2 whitespace-nowrap">Games</th><th className="text-right font-normal px-2 whitespace-nowrap">Score</th>
              <th className="hidden sm:table-cell text-right font-normal px-2 whitespace-nowrap">After move 12</th><th className="text-right font-normal px-2 whitespace-nowrap" title="Average win probability after move 12, per game">Expected</th><th className="text-right font-normal px-2 whitespace-nowrap">Actual</th><th className="text-right font-normal px-2 whitespace-nowrap" title="Actual minus expected, in percentage points">Gap</th><th className="text-right font-normal px-2 whitespace-nowrap">Accuracy (moves 1–12)</th><th className="hidden sm:table-cell text-right font-normal px-2 whitespace-nowrap">Latest game</th>
            </tr>
          </thead>
          <tbody className="text-slate-200">
            {ins.openings.slice(0, 15).map((o) => (
              <tr key={o.key} className="border-t border-[#232733]">
                <td className="py-1.5 pr-2 min-w-[8rem]">{o.name}</td>
                <td className="px-2 whitespace-nowrap">{o.color === "w" ? "White" : "Black"}</td>
                <td className="text-right font-mono px-2 whitespace-nowrap">{o.games}</td>
                <td className="text-right font-mono px-2 whitespace-nowrap">{fmtPct(o.score * 100)}</td>
                <td className={`hidden sm:table-cell text-right font-mono px-2 whitespace-nowrap ${o.expectedGames === 0 ? "" : (o.avgEvalAt12 ?? 0) <= -60 ? "text-rose-400" : (o.avgEvalAt12 ?? 0) >= 60 ? "text-emerald-400" : ""}`}>{fmtPawns(o.expectedGames > 0 ? o.avgEvalAt12 : null)}</td>
                <ExpectedCells o={o} />
                <td className="text-right font-mono px-2 whitespace-nowrap">{fmtPct(o.openingAccuracy)}</td>
                <td className="hidden sm:table-cell text-right px-2 whitespace-nowrap">
                  <button onClick={() => onOpenGame(o.latestGameId)} title="Open your most recent game in this opening" className="text-sky-300 hover:text-sky-200 cursor-pointer">{fmtDate(o.latestEndTime)}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compare}
    </div>
  );
}
