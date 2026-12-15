import type { EndgamePlayPosition } from "./EndgameSet";
import { logPractice } from "../../services/practiceLog";
import { useEffect, useMemo, useRef, useState } from "react";
import { TodayBanner } from "./TodayBanner";
import { advance, buildSession, completeTask, currentStep, drillsLeft, dueHeaderText, dueTomorrow, endSession, loadToday, planTaskCounts, recordDrill, saveToday, todayMinutes, type TodayState, type TodayTask } from "../../services/todaySession";
import { ListChecks, Target, BarChart3, History, SlidersHorizontal, BookOpen } from "lucide-react";
import type { BoardTheme } from "../../types/chess";
import { SyncPanel } from "./SyncPanel";
import { PlanTab } from "./PlanTab";
import { ResourceList } from "./ResourceList";
import { focusForMistakeType } from "../../data/resources";
import { InsightsTab } from "./InsightsTab";
import { ProgressCard } from "./ProgressCard";
import { indexMistakes } from "../../services/progress";
import { GamesTab } from "./GamesTab";
import { loadIncludeLocal, saveIncludeLocal, statsGames } from "../../services/localGames";
import { resetPlayerProfileCache } from "../../services/playerProfile";
import { clearReturnTo, peekReturnTo } from "../../services/playItOut";
import { DrillTrainer } from "./DrillTrainer";
import { useGames, useInsights, useRepertoireData } from "./hooks";
import { RepertoireDrills } from "./RepertoireDrills";
import { dueRepertoireDrills, loadRepertoireProgress, MAX_SESSION_REPERTOIRE } from "../../services/repertoireDrills";
import { useConfirmations } from "./useConfirmations";
import { confirmStatusText } from "../../services/confirmWorker";
import { resolveTaskGameId, tasksForDay, weekDays } from "../../services/planCalendar";
import { pickBadgeSource } from "../../services/timeControlFilter";
import { TimeControlSelector } from "./TimeControlSelector";
import { compareTimeControls } from "../../services/timeControlCompare";
import { computeInsightsByTimeControl, filterByTimeControl, resolveTimeControl, timeControlOptions, type TcFilter, type TcKey } from "../../services/timeControlFilter";
import { countMotifs, MOTIF_LABELS, type MotifId } from "../../services/tacticMotifs";
import { badgeCounts, captionCount, dueNowCount, filterDrills, focusCount, motifCounts, formatNextReview, gradeCounts, isDue, nextReviewAt, nextVisibleDrillId, typeCounts, visibleDrills, GRADE_FILTER_LABELS, type DueSpec, type GradeFilter } from "../../services/drillFilter";
import { activeFilterCount, readImproveState, resolveShowFilter, saveImproveState, type ImproveTab, type ShowFilter } from "../../services/improveState";
import { goalProgress, goalProgressText, liveGoalExplanation, playLink, suggestGoal, weekBounds } from "../../services/timeControlGoal";
import { syncService } from "../../services/syncService";
import { minePatterns, type Pattern } from "../../services/patterns";
import { MISTAKE_LABELS, type MistakeType } from "../../services/insights";
import {
  autoDoneDrillTasks, buildWeeklyPlan, currentDrill, taskGoal, drillsFor, loadDrillProgress, loadPlan, refreshEvidence, resolveLegacyPlan, withTaskPlies, orderDrills, savePlan, solvedThisWeek, weekKey,
  type DrillProgress, type FocusId, type WeeklyPlan,
} from "../../services/coachPlan";

type Tab = ImproveTab;

interface Props {
  theme: BoardTheme;
  onOpenGame: (gameId: string, ply?: number) => void;
  /** Switch to Opening Explorer (to import a repertoire). */
  onOpenOpenings?: () => void;
  /** Starts a must-know endgame as a game against Stockfish (the Plan tab card). */
  onPlayEndgame?: (position: EndgamePlayPosition) => void;
}

export function ImproveView({ theme, onOpenGame, onOpenOpenings, onPlayEndgame }: Props) {
  // Coming back from a "Play it out" game: reopen the drill it started from (read once, cleared below).
  const [comeback] = useState(() => peekReturnTo());
  const { games: allGames, loading } = useGames();
  // THE place the "include games vs engine" preference applies; rating / time-class stats exclude them regardless.
  const [includeLocal, setIncludeLocalState] = useState(() => loadIncludeLocal());
  const games = useMemo(() => statsGames(allGames, includeLocal), [allGames, includeLocal]);
  const setIncludeLocal = (v: boolean) => {
    saveIncludeLocal(v);
    setIncludeLocalState(v);
    resetPlayerProfileCache(); // the coach profile is built from the same games
  };
  const repData = useRepertoireData(games);
  const [repProgress, setRepProgress] = useState(() => loadRepertoireProgress());
  // The weekly plan always covers all games; everything else follows the time-control selector.
  const insAll = useInsights(games);
  const [rawTc, setTimeControl] = useState<TcFilter>(() => readImproveState().timeControl);
  const tcOptions = useMemo(() => timeControlOptions(games), [games]);
  const timeControl = loading ? rawTc : resolveTimeControl(rawTc, tcOptions);
  const byTc = useMemo(() => computeInsightsByTimeControl(games), [games]);
  const comparison = useMemo(() => compareTimeControls(byTc), [byTc]);
  const ins = timeControl === "all" ? insAll : byTc[timeControl as TcKey] ?? insAll;
  const tcGames = useMemo(() => filterByTimeControl(games, timeControl), [games, timeControl]);
  // The Games list always shows every saved game (including ones left out of the stats).
  const listGames = useMemo(() => filterByTimeControl(allGames, timeControl), [allGames, timeControl]);
  // Mined once per games / time-control change, not per render.
  const patternsAll = useMemo(() => minePatterns(games), [games]);
  const patterns = useMemo(() => (timeControl === "all" ? patternsAll : minePatterns(tcGames)), [timeControl, patternsAll, tcGames]);
  const [tab, setTab] = useState<Tab>(() => (comeback?.kind === "improve" && comeback.tab) || readImproveState().tab);
  const [savedPlan, setSavedPlan] = useState<WeeklyPlan | null>(() => loadPlan());
  const [progress, setProgress] = useState<Record<string, DrillProgress>>(() => loadDrillProgress());
  const [rawFilter, setFilter] = useState<ShowFilter>(() => readImproveState().filter);
  const [grade, setGrade] = useState<GradeFilter>(() => readImproveState().grade);
  const [showAll, setShowAll] = useState<boolean>(() => readImproveState().showAll);
  const [inacc, setInacc] = useState<boolean>(() => readImproveState().inaccuracies);
  const [today, setToday] = useState<TodayState | null>(() => loadToday());
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => readImproveState().filtersOpen);
  // Deeper re-search of mistakes (background, low priority, only while this tab is open). Covers all games.
  const { confirmed, hiddenAlways, workerState } = useConfirmations(insAll.mistakes, progress, tab === "drills" && !loading);
  // The drill on screen is pinned by id so a re-sorted list (new analysis landing) can't swap it out.
  const [drillId, setDrillId] = useState<string | null>(() => (comeback?.kind === "improve" ? comeback.drillId ?? null : null));
  // "Back to endgames": the endgame just played is scrolled into view once (EndgameSet), then forgotten.
  const [endgameFocus, setEndgameFocus] = useState<string | undefined>(() => (comeback?.kind === "improve" ? comeback.endgameId : undefined));
  useEffect(() => {
    if (comeback) clearReturnTo();
  }, [comeback]);

  // This week's time-control goal, from your games; only used when a plan is (re)built, then it stays in the plan.
  const suggestedGoal = useMemo(() => suggestGoal(games), [games]);

  // Use the saved plan for this week; otherwise derive one from current insights.
  // Deriving (rather than setting state in an effect) keeps renders single-pass.
  const plan = useMemo<WeeklyPlan>(() => {
    const stale = !savedPlan || savedPlan.weekKey !== weekKey() || (!savedPlan.focus.length && insAll.windowGames > 0);
    return stale ? buildWeeklyPlan(insAll, savedPlan, patternsAll.patterns, suggestedGoal) : refreshEvidence(savedPlan, insAll, patternsAll.patterns);
  }, [savedPlan, insAll, patternsAll, suggestedGoal]);

  // Saved plans from older builds: show their "Read: lesson" tasks as resource links and fill missing open-at plies.
  const planBase = useMemo(() => withTaskPlies(resolveLegacyPlan(plan), insAll.mistakes), [plan, insAll.mistakes]);

  // Goal tasks tick themselves off when enough qualifying games have synced (an explicit untick still wins).
  // Memoised on games + plan, so it is not recomputed per render.
  const goalProgressById = useMemo(() => {
    const out: Record<string, { text: string; complete: boolean; why: string | null; link: { label: string; url: string } | null }> = {};
    const { start, end } = weekBounds(planBase.weekKey);
    const link = playLink(syncService.getSettings());
    for (const t of planBase.tasks) {
      const goal = taskGoal(t);
      if (!goal) continue;
      const p = goalProgress(goal, games, start, end);
      out[t.id] = { text: goalProgressText(goal, p), complete: p.complete, why: liveGoalExplanation(goal, games) ?? t.goalWhy ?? null, link };
    }
    return out;
  }, [planBase, games]);
  // Drills tasks tick themselves off when the week's solved count reaches their target ("6 / 6 solved this week").
  const solvedByFocus = useMemo(() => {
    const out: Record<string, number> = {};
    for (const f of planBase.focus) {
      const ids = new Set(drillsFor(f, insAll.mistakes).map((m) => m.id));
      out[f.id] = solvedThisWeek(progress, ids, planBase.weekKey);
    }
    return out;
  }, [planBase, insAll.mistakes, progress]);
  const planForView = useMemo(() => {
    const auto = Object.entries(goalProgressById).filter(([id, p]) => p.complete && planBase.done[id] === undefined).map(([id]) => id);
    auto.push(...autoDoneDrillTasks(planBase.tasks, planBase.done, (fid) => solvedByFocus[fid] ?? 0));
    return auto.length ? { ...planBase, done: { ...planBase.done, ...Object.fromEntries(auto.map((id) => [id, true])) } } : planBase;
  }, [planBase, goalProgressById, solvedByFocus]);

  // Persist a freshly derived plan (external storage only — no React state update).
  useEffect(() => {
    if (plan !== savedPlan && plan.focus.length) {
      savePlan(plan);
      logPlanBuilt(plan);
    }
  }, [plan, savedPlan]);

  const logPlanBuilt = (p: WeeklyPlan) => logPractice("plan_built", { weekKey: p.weekKey, focusIds: p.focus.map((f) => f.id) });

  const toggleTask = (id: string) => {
    const done = !planForView.done[id];
    const task = plan.tasks.find((t) => t.id === id);
    logPractice("task_done", { taskId: id, done, weekKey: plan.weekKey, kind: task?.kind ?? "", focusId: task?.focusId ?? "" });
    updatePlan({ ...plan, done: { ...plan.done, [id]: done } });
  };

  const updatePlan = (p: WeeklyPlan) => {
    savePlan(p);
    setSavedPlan(p);
  };

  const mistakeIndex = useMemo(() => indexMistakes(insAll.mistakes, insAll.inaccuracies), [insAll.mistakes, insAll.inaccuracies]);
  const planFocusIds = useMemo(() => plan.focus.map((f) => f.id as string), [plan.focus]);
  const countsByMotif = useMemo(() => Object.fromEntries(countMotifs(ins.mistakes).map((m) => [m.id, m.count])), [ins.mistakes]);

  // A remembered focus / type may no longer exist (plan rebuilt, data changed): fall back to All.
  const filter = useMemo(
    () => (loading ? rawFilter : resolveShowFilter(rawFilter, plan.focus.map((f) => f.id), ins.mistakeCounts, patterns.patterns.map((p) => p.id), countsByMotif)),
    [loading, rawFilter, plan.focus, ins.mistakeCounts, patterns, countsByMotif],
  );

  // Remember the sub-tab and filters for this browser session.
  useEffect(() => {
    saveImproveState({ tab, filter, grade, timeControl, showAll, inaccuracies: inacc, filtersOpen });
  }, [tab, filter, grade, timeControl, showAll, inacc, filtersOpen]);

  const patternIds = useMemo<ReadonlySet<string> | undefined>(
    () => (filter.kind === "pattern" ? new Set(patterns.patterns.find((p) => p.id === filter.id)?.drillIds ?? []) : undefined),
    [filter, patterns],
  );
  // While Today's drills step is running, the list is limited to the session's drills.
  const sessionIds = useMemo<ReadonlySet<string> | undefined>(
    () => (today && currentStep(today).kind === "drills" ? new Set(today.drillIds) : undefined),
    [today],
  );
  const listIds = useMemo<ReadonlySet<string> | undefined>(
    () => (sessionIds && patternIds ? new Set([...sessionIds].filter((id) => patternIds.has(id))) : sessionIds ?? patternIds),
    [sessionIds, patternIds],
  );
  const ordered = useMemo(() => {
    const list = filterDrills(ins, {
      grade,
      inaccuracies: inacc,
      type: filter.kind === "type" ? filter.id : undefined,
      motif: filter.kind === "motif" ? filter.id : undefined,
      area: filter.kind === "focus" ? plan.focus.find((f) => f.id === filter.id) : undefined,
      ids: listIds,
    });
    return orderDrills(list, progress);
    // progress intentionally excluded: re-ordering mid-session would skip drills.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ins, grade, inacc, filter, plan.focus, listIds]);

  // Re-checked deeper and found not to be real mistakes: hidden by default (the All view keeps them, labelled).
  // The drill on screen is exempt, so a result landing mid-drill never swaps it out.
  const hidden = useMemo<ReadonlySet<string> | undefined>(() => {
    if (showAll) return undefined;
    const h = new Set(hiddenAlways);
    if (drillId) h.delete(drillId);
    return h.size ? h : undefined;
  }, [showAll, hiddenAlways, drillId]);
  const drills = useMemo(() => (hidden ? ordered.filter((d) => !hidden.has(d.id)) : ordered), [ordered, hidden]);
  // Every count (badge, toggle, caption, Grade and Show) uses this set, with no exemption for the drill on screen,
  // so they all move together after each re-check result. In the All view the cleared drills stay in (labelled).
  const countHidden = useMemo<ReadonlySet<string> | undefined>(() => (showAll || !hiddenAlways.size ? undefined : hiddenAlways), [showAll, hiddenAlways]);

  // "Now" is taken when progress changes (an attempt moves a drill's due date) or the list is rebuilt.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Date.now(), [progress, repProgress, ins, tab]);
  const due = useMemo<DueSpec | undefined>(() => (showAll ? undefined : { progress, now }), [showAll, progress, now]);
  const scope = useMemo(() => ({
    type: filter.kind === "type" ? filter.id : undefined,
    motif: filter.kind === "motif" ? filter.id : undefined,
    area: filter.kind === "focus" ? plan.focus.find((f) => f.id === filter.id) : undefined,
    due,
    inaccuracies: inacc,
    ids: listIds,
    hidden: countHidden,
  }), [filter, plan.focus, due, inacc, listIds, countHidden]);
  const counts = useMemo(() => gradeCounts(ins, scope), [ins, scope]);
  const byType = useMemo(() => typeCounts(ins, grade, due, inacc, countHidden), [ins, grade, due, inacc, countHidden]);
  const byMotif = useMemo(() => motifCounts(ins, grade, due, inacc, countHidden), [ins, grade, due, inacc, countHidden]);
  const totalInFilter = drills.length;
  // Due now is always re-check-aware, even while the All view is open (it names what the Due now view would show).
  const dueCount = useMemo(() => dueNowCount(ins, { ...scope, grade, hidden: hiddenAlways.size ? hiddenAlways : undefined }, progress, now), [ins, scope, grade, progress, now, hiddenAlways]);
  // Everything due now under the user's own filters, ignoring the Today session's limit (same set as the tab badge by default).
  const dueTotal = useMemo(() => dueNowCount(ins, { ...scope, ids: patternIds, grade, hidden: hiddenAlways.size ? hiddenAlways : undefined }, progress, now), [ins, scope, patternIds, grade, progress, now, hiddenAlways]);
  // The drill on screen stays in the due list (pinned) until Next, even once solved.
  const shown = useMemo(() => visibleDrills(drills, progress, showAll, drillId, now), [drills, progress, showAll, drillId, now]);
  const captionN = captionCount(showAll || !hiddenAlways.size ? drills : drills.filter((d) => !hiddenAlways.has(d.id)), progress, showAll, now);
  const current = currentDrill(shown, drillId);
  const activeFilters = activeFilterCount({ filter, grade, inaccuracies: inacc, showAll });
  // Start: back to the due view and onto the first due drill (the list is already ordered, due first).
  const firstDueId = useMemo(() => drills.find((d) => isDue(d.id, progress, now) && !hiddenAlways.has(d.id))?.id ?? null, [drills, progress, now, hiddenAlways]);
  const startDue = () => {
    // Already on the first due drill: nothing changes, so bring the drill into view and focus it.
    if (!showAll && current && current.id === firstDueId) {
      const card = document.getElementById("drill-card");
      card?.scrollIntoView({ block: "nearest" });
      card?.focus({ preventScroll: true });
      return;
    }
    setShowAll(false);
    setDrillId(firstDueId);
  };
  const nextReview = nextReviewAt(drills, progress, now);

  const drillProgressFor = (focusId: FocusId) => {
    const area = plan.focus.find((f) => f.id === focusId);
    if (!area) return 0;
    return solvedThisWeek(progress, new Set(drillsFor(area, insAll.mistakes).map((m) => m.id)), plan.weekKey);
  };

  // ---- Today: guided session (state machine in services/todaySession) ----
  const gameIdForTask = (t: { focusId: FocusId; gameId?: string }) => {
    const area = plan.focus.find((f) => f.id === t.focusId);
    const candidates = area ? [...(area.gameIds ?? []), ...drillsFor(area, insAll.mistakes).map((m) => m.gameId)] : [];
    return resolveTaskGameId(t.gameId, candidates, new Set(games.map((g) => g.id)));
  };
  const updateToday = (s: TodayState | null) => {
    setToday(s);
    saveToday(s);
  };
  // Put the screen where the step happens: drills on My mistakes (whole list, due view), tasks on the Plan.
  const enterStep = (s: TodayState) => {
    updateToday(s);
    setDrillId(null);
    const step = currentStep(s);
    setSummaryTab(step.kind === "summary" ? tab : null);
    if (step.kind === "drills") {
      setFilter({ kind: "all" });
      setGrade("all");
      setInacc(false);
      setShowAll(false);
      setTimeControl("all");
      setTab("drills");
    } else if (step.kind === "repertoire") setTab("repertoire");
    else if (step.kind === "task") setTab("plan");
  };
  const startToday = () => {
    if (today && !today.ended) return enterStep(today);
    const at = Date.now();
    const dueIds = orderDrills(
      filterDrills(insAll, { grade: "all", hidden: hiddenAlways.size ? hiddenAlways : undefined, due: { progress, now: at } }),
      progress,
    ).map((m) => m.id);
    const repDueIds = dueRepertoireDrills([...repData.drills.w, ...repData.drills.b], repProgress, at).slice(0, MAX_SESSION_REPERTOIRE).map((d) => d.id);
    const day = weekDays(planForView.weekKey).find((d) => d.isToday);
    const tasks = day
      ? tasksForDay(planForView.tasks, day.day).map((t) => {
          // Only tasks that carry their own game open one; a play task never falls back to an unrelated game.
          const gid = t.kind === "play" || !t.gameId ? null : gameIdForTask(t);
          return { id: t.id, title: t.title, kind: t.kind, detail: t.detail, url: t.url, gameId: gid ?? undefined, ply: gid && gid === t.gameId ? t.ply : undefined, done: !!planForView.done[t.id] };
        })
      : [];
    enterStep(buildSession({ now: at, dueIds, repDueIds, tasks, minutes: todayMinutes() }));
  };
  const [summaryTab, setSummaryTab] = useState<Tab | null>(null);
  // A goal task (play N games) moves the session on by itself once the synced games reach the target.
  useEffect(() => {
    if (!today || today.ended) return;
    const step = currentStep(today);
    if (step.kind === "task" && goalProgressById[step.id]?.complete) {
      const next = completeTask(today, step.id);
      if (next !== today) enterStep(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalProgressById, today]);
  const finishTask = (id: string) => {
    if (!today) return;
    if (!planForView.done[id]) toggleTask(id); // logs task_done like the checkbox does
    const next = completeTask(today, id);
    if (next !== today) enterStep(next);
  };
  const openTodayTask = (t: TodayTask) => {
    if (t.gameId) onOpenGame(t.gameId, t.ply);
    else if (t.url) {
      openedTask.current = t.id;
      window.open(t.url, "_blank", "noopener,noreferrer");
    }
  };
  // A task opened in another tab counts as done when the user comes back.
  const openedTask = useRef<string | null>(null);
  useEffect(() => {
    const onVisible = () => {
      const id = openedTask.current;
      if (document.visibilityState !== "visible" || !id || !today) return;
      openedTask.current = null;
      const step = currentStep(today);
      if (step.kind === "task" && step.id === id) finishTask(id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, plan]);
  const tomorrowDue = useMemo(
    () => dueTomorrow(insAll.mistakes.filter((m) => !hiddenAlways.has(m.id)).map((m) => m.id), (id) => progress[id]?.dueAt, now),
    [insAll, hiddenAlways, progress, now],
  );

  // The Plan tab covers all games (selector disabled), so its badges must not show the remembered time control.
  const badgeIns = pickBadgeSource(tab, insAll, ins);
  const badgeGames = pickBadgeSource(tab, games, tcGames);
  // The badge never counts mistakes the deeper re-search cleared (same rule as the Due now view).
  const { due: mistakesDue, total: mistakesTotal } = useMemo(
    () => badgeCounts(badgeIns.mistakes, hiddenAlways.size ? hiddenAlways : undefined, progress, now),
    [badgeIns, hiddenAlways, progress, now],
  );
  // Option counts of the filter menu: each is a pass over every mistake, so not per render.
  const allCount = useMemo(() => filterDrills(ins, { grade, due, inaccuracies: inacc, hidden: countHidden }).length, [ins, grade, due, inacc, countHidden]);
  const focusCounts = useMemo(() => plan.focus.map((f) => focusCount(ins, grade, f, due, inacc, countHidden)), [ins, grade, plan.focus, due, inacc, countHidden]);
  const patternCounts = useMemo(
    () => patterns.patterns.map((p) => filterDrills(ins, { grade, due, inaccuracies: inacc, ids: new Set(p.drillIds), hidden: countHidden }).length),
    [ins, grade, patterns, due, inacc, countHidden],
  );

  const repDue = useMemo(() => dueRepertoireDrills([...repData.drills.w, ...repData.drills.b], repProgress, now).length, [repData, repProgress, now]);
  const tabs: { id: Tab; label: string; icon: typeof ListChecks; badge?: string; title?: string }[] = [
    { id: "plan", label: "Plan", icon: ListChecks },
    { id: "drills", label: "My mistakes", icon: Target, badge: mistakesDue ? String(mistakesDue) : undefined, title: mistakesTotal ? `${mistakesDue} due of ${mistakesTotal} total. Inaccuracies not included` : undefined },
    { id: "insights", label: "Insights", icon: BarChart3 },
    { id: "repertoire", label: "Repertoire", icon: BookOpen, badge: repDue ? String(repDue) : undefined, title: "Practise your opening repertoire from memory" },
    { id: "games", label: "Games", icon: History, badge: badgeGames.length ? String(badgeGames.length) : undefined },
  ];

  return (
    <div className="flex flex-col gap-5 [@media(max-height:800px)]:gap-3">
      <SyncPanel
        gameCount={games.length}
        analyzedCount={games.filter((g) => g.analysis).length}
        pendingCount={games.filter((g) => !g.analysis && !g.analysisError).length}
      />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex gap-1 bg-[#11131a] border border-[#232733] rounded-xl p-1 w-fit max-w-full flex-wrap">
        {tabs.map((t) => (
          <button
            key={t.id}
            title={t.title}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${tab === t.id ? "bg-[#222736] text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
            {t.badge && <span className="text-[10px] bg-[#2b3245] px-1.5 rounded">{t.badge}</span>}
          </button>
        ))}
      </div>
      <TimeControlSelector
        options={tcOptions}
        value={timeControl}
        onChange={(v) => {
          setDrillId(null);
          setTimeControl(v);
        }}
        disabled={tab === "plan" || tab === "repertoire"}
      />
      </div>

      {today && !loading && (
        <TodayBanner
          state={today}
          tomorrowDue={tomorrowDue}
          planToday={(() => {
            const d = weekDays(planForView.weekKey).find((x) => x.isToday);
            return d ? planTaskCounts(tasksForDay(planForView.tasks, d.day), planForView.done) : null;
          })()}
          onNext={() => enterStep(advance(today))}
          onSkip={() => enterStep(advance(today))}
          onEnd={() => enterStep(endSession(today))}
          onClose={() => updateToday(null)}
          onOpenTask={openTodayTask}
          onDoneTask={finishTask}
          play={playLink(syncService.getSettings())}
          goalFor={(id) => goalProgressById[id] ?? null}
          summaryExpanded={summaryTab === tab}
          onShowSummary={() => setSummaryTab(tab)}
        />
      )}

      {loading ? (
        <div className="text-sm text-slate-400">Loading your games…</div>
      ) : tab === "plan" ? (
        <PlanTab
          plan={planForView}
          drillProgressFor={drillProgressFor}
          drillCountFor={(id) => {
            const area = plan.focus.find((f) => f.id === id);
            return area ? drillsFor(area, insAll.mistakes).length : 0;
          }}
          dueCountFor={(id) => {
            const area = plan.focus.find((f) => f.id === id);
            return area ? drillsFor(area, insAll.mistakes).filter((m) => isDue(m.id, progress, now)).length : 0;
          }}
          gameIdFor={gameIdForTask}
          goalFor={(t) => goalProgressById[t.id] ?? null}
          onStartToday={startToday}
          todayActive={!!today && !today.ended}
          onPlayEndgame={onPlayEndgame}
          focusEndgameId={endgameFocus}
          onEndgameFocusDone={() => setEndgameFocus(undefined)}
          onToggle={toggleTask}
          onRebuild={() => {
            const rebuilt = buildWeeklyPlan(insAll, plan, patternsAll.patterns, suggestedGoal);
            logPlanBuilt(rebuilt);
            updatePlan(rebuilt);
          }}
          onStartDrills={(id) => {
            setFilter({ kind: "focus", id });
            setFiltersOpen(true); // show why the list is filtered
            setTimeControl("all"); // the plan covers all games, so its drills must not be hidden by a time control
            setGrade("all"); // a remembered grade could leave the focus area's drills looking empty
            setShowAll(false); // land on due drills; if none are due the "All caught up" state offers Practise anyway
            setDrillId(null);
            setTab("drills");
          }}
          onOpenGame={onOpenGame}
        />
      ) : tab === "repertoire" ? (
        <RepertoireDrills
          data={repData}
          progress={repProgress}
          theme={theme}
          onProgress={setRepProgress}
          onOpenOpenings={onOpenOpenings}
          sessionIds={today && !today.ended && currentStep(today).kind === "repertoire" ? (today.repIds ?? []).filter((id) => !today.attempts[id]) : undefined}
          onSessionResult={(id, r) => today && !today.ended && updateToday(recordDrill(today, id, r))}
        />
      ) : tab === "drills" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm font-semibold text-white" aria-live="polite">{dueHeaderText(dueTotal, today && !today.ended && currentStep(today).kind === "drills" ? { left: drillsLeft(today) } : null)}</span>
            <button
              type="button"
              disabled={!firstDueId}
              title={firstDueId ? "Start with the first due drill" : "Nothing is due right now"}
              onClick={startDue}
              className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-emerald-700"
            >
              Start
            </button>
            <button type="button" onClick={startToday} className="text-xs text-sky-300 hover:text-sky-200 cursor-pointer">
              {today && !today.ended ? "Resume today's session" : "Today's session"}
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-controls="drill-filters"
              className="ml-auto px-2.5 py-1.5 text-xs bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer hover:bg-[#2a3042] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden /> Filters
              {activeFilters > 0 && <span className="text-[10px] bg-[#2b3245] px-1.5 rounded" aria-label={`${activeFilters} active`}>{activeFilters}</span>}
            </button>
          </div>
          {filtersOpen && (
          <div id="drill-filters" className="flex flex-col gap-4">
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
                  const i = v.indexOf(":");
                  const kind = v.slice(0, i);
                  const id = v.slice(i + 1);
                  setFilter(
                    kind === "focus" ? { kind: "focus", id: id as FocusId }
                    : kind === "pattern" ? { kind: "pattern", id }
                    : kind === "motif" ? { kind: "motif", id: id as MotifId }
                    : { kind: "type", id: id as MistakeType },
                  );
                }
              }}
            >
              <option value="all">All my mistakes ({allCount})</option>
              {plan.focus.map((f, i) => (
                <option key={f.id} value={`focus:${f.id}`}>Focus: {f.title} ({focusCounts[i]})</option>
              ))}
              {patterns.patterns.map((p, i) => (
                <option key={p.id} value={`pattern:${p.id}`}>Pattern: {p.title} ({patternCounts[i]})</option>
              ))}
              {(Object.keys(MISTAKE_LABELS) as MistakeType[]).filter((t) => ins.mistakeCounts[t]).map((t) => (
                <option key={t} value={`type:${t}`}>{MISTAKE_LABELS[t]} ({byType[t] ?? 0})</option>
              ))}
              {countMotifs(ins.mistakes).filter((m) => m.id !== "other").map((m) => (
                <option key={m.id} value={`motif:${m.id}`}>Tactic: {MOTIF_LABELS[m.id]} ({byMotif[m.id] ?? 0})</option>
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
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer" title="Adds inaccuracies to the All grade, the Show counts and the list">
              <input
                type="checkbox"
                checked={inacc}
                onChange={(e) => {
                  setDrillId(null);
                  setInacc(e.target.checked);
                }}
              />
              Include inaccuracies ({counts.inaccuracy})
            </label>
            <div role="group" aria-label="Which drills" className="flex rounded-lg border border-[#2b3142] overflow-hidden">
              {([false, true] as const).map((all) => (
                <button
                  key={String(all)}
                  aria-pressed={showAll === all}
                  onClick={() => {
                    setDrillId(null);
                    setShowAll(all);
                  }}
                  className={`px-2.5 py-1.5 cursor-pointer ${showAll === all ? "bg-[#222736] text-white" : "text-slate-400 hover:text-slate-200"}`}
                >
                  {all ? `All (${ordered.length})` : `Due now (${dueCount})`}
                </button>
              ))}
            </div>
            <span className="text-slate-500">{captionN} {captionN === 1 ? "position" : "positions"} · {showAll ? "due and costliest first" : "due now"}</span>
          </div>
          {/* Reserved line: always the same height, so the status text never shifts the layout. */}
          <p className="h-4 -mt-2 text-[11px] leading-4 text-slate-500 truncate" aria-live="polite">{confirmStatusText(workerState)}</p>
          </div>
          )}
          {filter.kind !== "all" && filter.kind !== "pattern" && (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl px-4 py-2">
              <ResourceList focusId={filter.kind === "focus" ? filter.id : focusForMistakeType(filter.kind === "motif" ? "missed_tactic" : filter.id)} />
            </div>
          )}
          {current ? (
            <div id="drill-card" tabIndex={-1} className="outline-none flex flex-col min-w-0">
            <DrillTrainer
              key={current.id}
              drill={current}
              confirm={confirmed.get(current.id)}
              progress={progress[current.id]}
              theme={theme}
              onNext={() => setDrillId(nextVisibleDrillId(drills, progress, showAll, current.id, Date.now()))}
              onProgress={(p) => {
                setDrillId(current.id); // pin: a solved drill stays on screen until Next
                setProgress(p);
                const pr = p[current.id];
                if (today && !today.ended && pr && pr.attempts > (progress[current.id]?.attempts ?? 0)) {
                  // First result of the visit (what the schedule scores); solved once the move was found.
                  updateToday(recordDrill(today, current.id, { correct: pr.lastCorrect, solved: (pr.lastSolvedAt ?? 0) >= today.startedAt || pr.lastCorrect }));
                }
              }}
              onOpenGame={onOpenGame}
            />
            </div>
          ) : !showAll && totalInFilter > 0 ? (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300 flex flex-col gap-3 items-start">
              <span>All caught up.{nextReview !== null && ` Next review: ${formatNextReview(nextReview, now)}.`}</span>
              <button
                onClick={() => {
                  setDrillId(null);
                  setShowAll(true);
                }}
                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Practise anyway
              </button>
            </div>
          ) : (
            <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-6 text-sm text-slate-300">
              {grade !== "all" || filter.kind !== "all"
                ? "No positions match these filters. Try a different grade or show all."
                : "No positions here yet."}
            </div>
          )}
        </div>
      ) : tab === "insights" ? (
        <InsightsTab
          ins={ins}
          timeControl={timeControl}
          comparison={comparison}
          patterns={patterns}
          patternDueCount={(p: Pattern) => dueNowCount(ins, { grade: "all", ids: new Set(p.drillIds), hidden: hiddenAlways.size ? hiddenAlways : undefined }, progress, now)}
          motifDueCount={(id: MotifId) => dueNowCount(ins, { grade: "all", motif: id, hidden: hiddenAlways.size ? hiddenAlways : undefined }, progress, now)}
          progress={<ProgressCard games={games} timeControl={timeControl} savedPlan={savedPlan} planFocusIds={planFocusIds} mistakes={mistakeIndex} />}
          onPractisePattern={(p: Pattern) => {
            setFilter({ kind: "pattern", id: p.id });
            setFiltersOpen(true); // show why the list is filtered
            setGrade("all"); // a remembered grade could hide the pattern's drills
            setInacc(false);
            setShowAll(false); // due drills only; "All caught up" offers Practise anyway
            setDrillId(null);
            setTab("drills");
          }}
          onPractiseMotif={(id) => {
            setFilter({ kind: "motif", id });
            setFiltersOpen(true); // show why the list is filtered
            setGrade("all");
            setShowAll(false); // same landing as the plan's Start drills
            setDrillId(null);
            setTab("drills");
          }}
          onOpenGame={(id) => onOpenGame(id)}
        />
      ) : (
        <GamesTab games={listGames} allGames={allGames} onOpenGame={onOpenGame} includeLocal={includeLocal} onIncludeLocalChange={setIncludeLocal} />
      )}
    </div>
  );
}
