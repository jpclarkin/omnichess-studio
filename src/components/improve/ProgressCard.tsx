import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { GameRecord } from "../../services/gameTypes";
import type { MistakeExample } from "../../services/insights";
import { patternPriorityNotes, type WeeklyPlan } from "../../services/coachPlan";
import { practiceLog, type PracticeEvent } from "../../services/practiceLog";
import type { TcFilter } from "../../services/timeControlFilter";
import { plural } from "../../services/plural";
import {
  AREA_NAMES, DEFAULT_WINDOW, MIN_WINDOW_GAMES, analyzedGamesSince, computeAllProgress, computePracticeStats, describeProgress, formatRate,
  graduationStatus, isProgressArea, priorityAnchor, transferFlag, verdictText, PROGRESS_AREAS,
  type AreaProgress, type PracticeStats, type ProgressAreaId, type ProgressVerdict, type WindowStat,
} from "../../services/progress";

const CHIP: Record<ProgressVerdict, { cls: string; Icon: typeof Minus }> = {
  improving: { cls: "text-emerald-300 border-emerald-700/60", Icon: ArrowDownRight },
  worse: { cls: "text-rose-300 border-rose-700/60", Icon: ArrowUpRight },
  no_clear_change: { cls: "text-slate-300 border-slate-600", Icon: Minus },
  not_enough_data: { cls: "text-slate-400 border-slate-600 border-dashed", Icon: Minus },
};

function usePracticeEvents(): PracticeEvent[] | null {
  const [events, setEvents] = useState<PracticeEvent[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => practiceLog.all().then((e) => alive && setEvents(e)).catch(() => alive && setEvents([]));
    void load();
    const off = practiceLog.subscribe(() => void load());
    return () => {
      alive = false;
      off();
    };
  }, []);
  return events;
}

/** Tiny rate-over-rolling-windows line. Direction up = higher rate; colour is not the only cue (the chip says it in words). */
function RateSparkline({ p }: { p: AreaProgress }) {
  const pts = p.series.filter((s) => s.rate != null) as { rate: number; to: number; games: number }[];
  if (pts.length < 2) return <div className="w-24 h-8 shrink-0" aria-hidden="true" />;
  const vals = pts.map((s) => s.rate);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1e-9, max - min);
  const x = (i: number) => (i / (pts.length - 1)) * 96;
  const y = (v: number) => 30 - ((v - min) / span) * 26;
  const d = pts.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s.rate).toFixed(1)}`).join(" ");
  const tone = p.verdict === "improving" ? "text-emerald-400" : p.verdict === "worse" ? "text-rose-400" : "text-slate-400";
  return (
    <svg viewBox="0 0 96 34" className="w-24 h-8 shrink-0" role="img" aria-label={`Rolling rate from ${formatRate(vals[0], p.metric.unit)} to ${formatRate(vals[vals.length - 1], p.metric.unit)} ${p.metric.unit}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" className={tone} />
      <circle cx={x(pts.length - 1)} cy={y(vals[vals.length - 1])} r="2.2" fill="currentColor" className={tone} />
    </svg>
  );
}

function sample(p: AreaProgress, w: WindowStat): string {
  return p.metric.kind === "ratio" ? `${w.numerator} of ${w.denominator}, ${plural(w.games, "game")}` : `${plural(w.games, "game")}`;
}

function practiceLine(s: PracticeStats): string {
  if (!s.attempts) return "Drills: none for this area yet.";
  const pct = (x: number | null) => (x == null ? "n/a" : `${Math.round(x * 100)}%`);
  const now = s.previous ? s.recent?.accuracy : s.accuracy;
  const was = s.previous ? ` (was ${pct(s.previous.accuracy)})` : "";
  return `Drills: ${plural(s.attempts, "attempt")}, ${pct(now ?? null)} first try${was}, about ${Math.max(1, Math.round(s.minutes))} min.`;
}

function Row({ p, practice, transfer, inPlan }: { p: AreaProgress; practice: PracticeStats; transfer: boolean; inPlan: boolean }) {
  const chip = CHIP[p.verdict];
  const graduated = graduationStatus(p) === "graduated";
  const chipText = p.verdict === "not_enough_data" ? `Needs ${p.gamesNeeded} more ${p.gamesNeeded === 1 ? "game" : "games"}` : verdictText(p.verdict);
  const diff = p.interval.difference;
  return (
    <li className="bg-[#11131a] border border-[#232733] rounded-lg p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white">{AREA_NAMES[p.area]}{inPlan && <span className="ml-2 text-[10px] font-normal uppercase tracking-wider text-slate-500">Plan priority</span>}</div>
          <div className="text-[11px] text-slate-500" title={p.metric.description}>{p.metric.label}</div>
        </div>
        <span className={`inline-flex items-center gap-0.5 border rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap ${chip.cls}`}>
          <chip.Icon className="w-3.5 h-3.5" aria-hidden />{chipText}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-200 min-w-0">{describeProgress(p)}</p>
        <RateSparkline p={p} />
      </div>
      {p.verdict !== "not_enough_data" && (
        <p className="text-[11px] text-slate-400">
          Before {formatRate(p.baseline.rate, p.metric.unit)} ({sample(p, p.baseline)}) {"->"} now {formatRate(p.current.rate, p.metric.unit)} ({sample(p, p.current)}).
          {diff && ` 90% range of the change: ${formatRate(diff.lo, p.metric.unit)} to ${formatRate(diff.hi, p.metric.unit)}.`}
          {p.baselineKind === "anchor" && " Compared with the games before this became a priority."}
        </p>
      )}
      {p.secondary.length > 0 && p.verdict !== "not_enough_data" && (
        <p className="text-[11px] text-slate-500">
          {p.secondary.map((s) => `${s.label}: ${formatRate(s.baseline, s.unit)} -> ${formatRate(s.current, s.unit)}`).join("; ")}.
        </p>
      )}
      <p className="text-[11px] text-slate-400">{practiceLine(practice)}</p>
      {/* Fixed-height slot: flags appear without moving the rows around them. */}
      <div className="min-h-[2.25rem] text-[11px]">
        {transfer && <p className="text-amber-300">Practising but not yet transferring: your drill accuracy is up, but your games don't show it yet. Keep going, and watch the next 20 games.</p>}
        {graduated && <p className="text-emerald-300">This area looks mastered: keep an eye on it for 2 more weeks{inPlan ? ", or remove it from your priorities" : ""}.</p>}
      </div>
    </li>
  );
}

interface Props {
  games: GameRecord[];
  /** The time-control selector value; "all" lets the card pick the time control with the most analyzed games. */
  timeControl: TcFilter;
  /** The saved weekly plan (its priorities come first, and give the "since it became a priority" anchor). */
  savedPlan: WeeklyPlan | null;
  /** Area ids in the current plan, most important first. */
  planFocusIds: string[];
  /** Drill ids to mistakes (mistakes and inaccuracies from all games) for the practice stats. */
  mistakes: ReadonlyMap<string, MistakeExample>;
}

/** Per-area progress against the player's own earlier games in one time control. Computed once per games / time-control change. */
export function ProgressCard({ games, timeControl, savedPlan, planFocusIds, mistakes }: Props) {
  const events = usePracticeEvents();
  const planAreas = useMemo(() => planFocusIds.filter(isProgressArea), [planFocusIds]);
  const anchors = useMemo(() => {
    if (!events) return {};
    return Object.fromEntries(PROGRESS_AREAS.map((a) => [a, priorityAnchor(a, events, savedPlan)]));
  }, [events, savedPlan]);
  const results = useMemo(() => computeAllProgress(games, { timeControl, window: DEFAULT_WINDOW, anchors }), [games, timeControl, anchors]);
  const rows = useMemo(() => {
    if (!events) return [];
    const byArea = new Map(results.map((r) => [r.area, r]));
    const order: ProgressAreaId[] = [
      ...planAreas,
      ...PROGRESS_AREAS.filter((a) => !planAreas.includes(a) && byArea.get(a) && byArea.get(a)!.verdict !== "not_enough_data"),
    ];
    return order.flatMap((a) => {
      const p = byArea.get(a);
      if (!p) return [];
      const practice = computePracticeStats(events, a, mistakes);
      const transfer = transferFlag(practice, p, analyzedGamesSince(games, practice.since, p.timeControl.key));
      return [{ p, practice, transfer, inPlan: planAreas.includes(a) }];
    });
  }, [events, results, planAreas, mistakes, games]);

  const patternNotes = useMemo(() => patternPriorityNotes(savedPlan?.focus, planFocusIds), [savedPlan, planFocusIds]);
  const scope = results[0]?.timeControl;
  const w = results[0]?.windowGames;
  return (
    <section className="bg-[#151822] border border-[#2b3142] rounded-xl p-4" aria-labelledby="progress-title">
      <h3 id="progress-title" className="text-white font-bold text-sm mb-1">Progress</h3>
      <p className="text-xs text-slate-500 mb-3 min-h-[2.25rem]">
        {scope
          ? `Compared within ${scope.label.toLowerCase()} games (${scope.auto ? "the time control with the most analyzed games" : "your selected time control"}): your last ${w!.current} against the ${w!.baseline} before.`
          : "No analyzed games yet. Progress appears once games have been analyzed."}
      </p>
      {!events ? (
        <div className="min-h-24 text-xs text-slate-500" role="status">Loading progress…</div>
      ) : rows.length === 0 ? (
        <div className="text-xs text-slate-400 min-h-12">
          {scope ? `Not enough games yet: progress needs at least ${MIN_WINDOW_GAMES} analyzed ${scope.label.toLowerCase()} games on each side of the comparison (about ${2 * DEFAULT_WINDOW} for a firm answer).` : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Progress by improvement area">
          {rows.map((r) => <Row key={r.p.area} {...r} />)}
        </ul>
      )}
      {patternNotes.length > 0 && (
        <ul className="flex flex-col gap-2 mt-2" aria-label="Pattern priorities">
          {patternNotes.map((n) => (
            <li key={n.id} className="bg-[#11131a] border border-[#232733] rounded-lg p-3 text-xs text-slate-300">
              <span className="font-semibold text-white">{n.title}</span>
              <span className="ml-2 text-[10px] uppercase tracking-wider text-slate-500">Pattern priority</span>
              <p className="text-[11px] text-slate-400 mt-1">Pattern priority: progress for patterns is on the Patterns card (trend: {n.trend}).</p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-slate-500 mt-3">
        Rates are noisy: judged against your own earlier games in the same time control; needs about 25+ games per window. "Clear" means the 90% range of the change excludes zero and the change is at least 10%.
      </p>
    </section>
  );
}
