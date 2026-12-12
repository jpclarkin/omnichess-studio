import { useEffect, useMemo, useState } from "react";
import { ListChecks, Target, BarChart3, History } from "lucide-react";
import type { BoardTheme } from "../../types/chess";
import { SyncPanel } from "./SyncPanel";
import { PlanTab } from "./PlanTab";
import { ResourceList } from "./ResourceList";
import { focusForMistakeType } from "../../data/resources";
import { InsightsTab } from "./InsightsTab";
import { GamesTab } from "./GamesTab";
import { DrillTrainer } from "./DrillTrainer";
import { useGames, useInsights } from "./hooks";
import { pickBadgeSource } from "../../services/timeControlFilter";
import { TimeControlSelector } from "./TimeControlSelector";
import { compareTimeControls } from "../../services/timeControlCompare";
import { computeInsightsByTimeControl, filterByTimeControl, resolveTimeControl, timeControlOptions, type TcFilter, type TcKey } from "../../services/timeControlFilter";
import { filterDrills, focusCount, gradeCounts, typeCounts, GRADE_FILTER_LABELS, type GradeFilter } from "../../services/drillFilter";
import { readImproveState, resolveShowFilter, saveImproveState, type ImproveTab, type ShowFilter } from "../../services/improveState";
import { MISTAKE_LABELS, type MistakeType } from "../../services/insights";
import {
  buildWeeklyPlan, currentDrill, drillsFor, loadDrillProgress, loadPlan, nextDrillId, refreshEvidence, orderDrills, savePlan, solvedThisWeek, weekKey,
  type DrillProgress, type FocusId, type WeeklyPlan,
} from "../../services/coachPlan";

type Tab = ImproveTab;

interface Props {
  theme: BoardTheme;
  onOpenGame: (gameId: string, ply?: number) => void;
}

export function ImproveView({ theme, onOpenGame }: Props) {
  const { games, loading } = useGames();
  // The weekly plan always covers all games; everything else follows the time-control selector.
  const insAll = useInsights(games);
  const [rawTc, setTimeControl] = useState<TcFilter>(() => readImproveState().timeControl);
  const tcOptions = useMemo(() => timeControlOptions(games), [games]);
  const timeControl = loading ? rawTc : resolveTimeControl(rawTc, tcOptions);
  const byTc = useMemo(() => computeInsightsByTimeControl(games), [games]);
  const comparison = useMemo(() => compareTimeControls(byTc), [byTc]);
  const ins = timeControl === "all" ? insAll : byTc[timeControl as TcKey] ?? insAll;
  const tcGames = useMemo(() => filterByTimeControl(games, timeControl), [games, timeControl]);
  const [tab, setTab] = useState<Tab>(() => readImproveState().tab);
  const [savedPlan, setSavedPlan] = useState<WeeklyPlan | null>(() => loadPlan());
  const [progress, setProgress] = useState<Record<string, DrillProgress>>(() => loadDrillProgress());
  const [rawFilter, setFilter] = useState<ShowFilter>(() => readImproveState().filter);
  const [grade, setGrade] = useState<GradeFilter>(() => readImproveState().grade);
  // The drill on screen is pinned by id so a re-sorted list (new analysis landing) can't swap it out.
  const [drillId, setDrillId] = useState<string | null>(null);

  // Use the saved plan for this week; otherwise derive one from current insights.
  // Deriving (rather than setting state in an effect) keeps renders single-pass.
  const plan = useMemo<WeeklyPlan>(() => {
    const stale = !savedPlan || savedPlan.weekKey !== weekKey() || (!savedPlan.focus.length && insAll.windowGames > 0);
    return stale ? buildWeeklyPlan(insAll, savedPlan) : refreshEvidence(savedPlan, insAll);
  }, [savedPlan, insAll]);

  // Persist a freshly derived plan (external storage only — no React state update).
  useEffect(() => {
    if (plan !== savedPlan && plan.focus.length) savePlan(plan);
  }, [plan, savedPlan]);

  const updatePlan = (p: WeeklyPlan) => {
    savePlan(p);
    setSavedPlan(p);
  };

  // A remembered focus / type may no longer exist (plan rebuilt, data changed): fall back to All.
  const filter = useMemo(
    () => (loading ? rawFilter : resolveShowFilter(rawFilter, plan.focus.map((f) => f.id), ins.mistakeCounts)),
    [loading, rawFilter, plan.focus, ins.mistakeCounts],
  );

  // Remember the sub-tab and filters for this browser session.
  useEffect(() => {
    saveImproveState({ tab, filter, grade, timeControl });
  }, [tab, filter, grade, timeControl]);

  const drills = useMemo(() => {
    const list = filterDrills(ins, {
      grade,
      type: filter.kind === "type" ? filter.id : undefined,
      area: filter.kind === "focus" ? plan.focus.find((f) => f.id === filter.id) : undefined,
    });
    return orderDrills(list, progress);
    // progress intentionally excluded: re-ordering mid-session would skip drills.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ins, grade, filter, plan.focus]);

  const counts = useMemo(
    () => gradeCounts(ins, {
      type: filter.kind === "type" ? filter.id : undefined,
      area: filter.kind === "focus" ? plan.focus.find((f) => f.id === filter.id) : undefined,
    }),
    [ins, filter, plan.focus],
  );
  const byType = useMemo(() => typeCounts(ins, grade), [ins, grade]);
  const current = currentDrill(drills, drillId);

  const drillProgressFor = (focusId: FocusId) => {
    const area = plan.focus.find((f) => f.id === focusId);
    if (!area) return 0;
    return solvedThisWeek(progress, new Set(drillsFor(area, insAll.mistakes).map((m) => m.id)), plan.weekKey);
  };

  // The Plan tab covers all games (selector disabled), so its badges must not show the remembered time control.
  const badgeIns = pickBadgeSource(tab, insAll, ins);
  const badgeGames = pickBadgeSource(tab, games, tcGames);

  const tabs: { id: Tab; label: string; icon: typeof ListChecks; badge?: string }[] = [
    { id: "plan", label: "Plan", icon: ListChecks },
    { id: "drills", label: "My mistakes", icon: Target, badge: badgeIns.mistakes.length ? String(badgeIns.mistakes.length) : undefined },
    { id: "insights", label: "Insights", icon: BarChart3 },
    { id: "games", label: "Games", icon: History, badge: badgeGames.length ? String(badgeGames.length) : undefined },
  ];

  return (
    <div className="flex flex-col gap-5">
      <SyncPanel
        gameCount={games.length}
        analyzedCount={games.filter((g) => g.analysis).length}
        pendingCount={games.filter((g) => !g.analysis && !g.analysisError).length}
      />

      <TimeControlSelector
        options={tcOptions}
        value={timeControl}
        onChange={(v) => {
          setDrillId(null);
          setTimeControl(v);
        }}
        disabled={tab === "plan"}
      />

      <div className="flex gap-1 bg-[#11131a] border border-[#232733] rounded-xl p-1 w-fit max-w-full flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${tab === t.id ? "bg-[#222736] text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
            {t.badge && <span className="text-[10px] bg-[#2b3245] px-1.5 rounded">{t.badge}</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-sm text-slate-400">Loading your games…</div>
      ) : tab === "plan" ? (
        <PlanTab
          plan={plan}
          drillProgressFor={drillProgressFor}
          drillCountFor={(id) => {
            const area = plan.focus.find((f) => f.id === id);
            return area ? drillsFor(area, insAll.mistakes).length : 0;
          }}
          onToggle={(id) => updatePlan({ ...plan, done: { ...plan.done, [id]: !plan.done[id] } })}
          onRebuild={() => updatePlan(buildWeeklyPlan(insAll, plan))}
          onStartDrills={(id) => {
            setFilter({ kind: "focus", id });
            setTimeControl("all"); // the plan covers all games, so its drills must not be hidden by a time control
            setGrade("all"); // a remembered grade could leave the focus area's drills looking empty
            setDrillId(null);
            setTab("drills");
          }}
          onOpenGame={(id) => onOpenGame(id)}
        />
      ) : tab === "drills" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex flex-nowrap items-center gap-2 min-w-0">
            <label htmlFor="drill-show" className="text-slate-400 shrink-0">Show:</label>
            <select
              id="drill-show"
              className="bg-[#0f1118] border border-[#2b3142] rounded-lg px-2 py-1.5 text-slate-200 min-w-0 max-w-full"
              value={filter.kind === "all" ? "all" : `${filter.kind}:${filter.id}`}
              onChange={(e) => {
                const v = e.target.value;
                setDrillId(null);
                if (v === "all") setFilter({ kind: "all" });
                else {
                  const [kind, id] = v.split(":");
                  setFilter(kind === "focus" ? { kind: "focus", id: id as FocusId } : { kind: "type", id: id as MistakeType });
                }
              }}
            >
              <option value="all">All my mistakes ({filterDrills(ins, { grade }).length})</option>
              {plan.focus.map((f) => (
                <option key={f.id} value={`focus:${f.id}`}>Focus: {f.title} ({focusCount(ins, grade, f)})</option>
              ))}
              {(Object.keys(MISTAKE_LABELS) as MistakeType[]).filter((t) => ins.mistakeCounts[t]).map((t) => (
                <option key={t} value={`type:${t}`}>{MISTAKE_LABELS[t]} ({byType[t] ?? 0})</option>
              ))}
            </select>
            </div>
            <div className="flex flex-nowrap items-center gap-2">
            <label htmlFor="drill-grade" className="text-slate-400 shrink-0">Grade:</label>
            <select
              id="drill-grade"
              className="bg-[#0f1118] border border-[#2b3142] rounded-lg px-2 py-1.5 text-slate-200"
              value={grade}
              onChange={(e) => {
                setDrillId(null);
                setGrade(e.target.value as GradeFilter);
              }}
            >
              <option value="all">All ({counts.all})</option>
              {(Object.keys(GRADE_FILTER_LABELS) as Exclude<GradeFilter, "all">[]).map((g) => (
                <option key={g} value={g}>{GRADE_FILTER_LABELS[g]} ({counts[g]})</option>
              ))}
            </select>
            </div>
            <span className="text-slate-500">{drills.length} {drills.length === 1 ? "position" : "positions"} · due and costliest first</span>
          </div>
          {filter.kind !== "all" && (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl px-4 py-2">
              <ResourceList focusId={filter.kind === "focus" ? filter.id : focusForMistakeType(filter.id)} />
            </div>
          )}
          {current ? (
            <DrillTrainer
              key={current.id}
              drill={current}
              progress={progress[current.id]}
              theme={theme}
              onNext={() => setDrillId(nextDrillId(drills, current.id))}
              onProgress={setProgress}
              onOpenGame={onOpenGame}
            />
          ) : (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">
              {grade !== "all" || filter.kind !== "all"
                ? "No positions match these filters. Try a different grade or show all."
                : "No positions here yet."}
            </div>
          )}
        </div>
      ) : tab === "insights" ? (
        <InsightsTab ins={ins} timeControl={timeControl} comparison={comparison} onOpenGame={(id) => onOpenGame(id)} />
      ) : (
        <GamesTab games={tcGames} allGames={games} onOpenGame={(id) => onOpenGame(id)} />
      )}
    </div>
  );
}
