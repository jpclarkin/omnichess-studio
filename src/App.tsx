import { REVIEW_BOARD_STICKY } from "./components/reviewLayout";
import { logPractice } from "./services/practiceLog";
import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from "react";
import { Chess, type Square } from "chess.js";
import { Chessboard } from "./components/Chessboard";
import { EvaluationBar } from "./components/EvaluationBar";
import { evalBarForGame } from "./engine/evalBar";
import { MaterialBar } from "./components/MaterialBar";
import { MoveHistory, type MoveHistoryItem } from "./components/MoveHistory";
import { GameControls, BoardClock } from "./components/GameControls";
import { AnalysisPanel } from "./components/AnalysisPanel";
import type { MistakeBoard, ReviewMistakesProps } from "./components/ReviewMistakes";
import type { ReviewGame } from "./services/reviewMistakes";
import { readImproveState, saveImproveState } from "./services/improveState";
// Secondary views load on demand to keep the initial bundle small.
const PuzzlesView = lazy(() => import("./components/PuzzlesView").then((m) => ({ default: m.PuzzlesView })));
const EngineTrainerView = lazy(() => import("./components/EngineTrainerView").then((m) => ({ default: m.EngineTrainerView })));
const OpeningExplorer = lazy(() => import("./components/OpeningExplorer").then((m) => ({ default: m.OpeningExplorer })));
const ImproveView = lazy(() => import("./components/improve/ImproveView").then((m) => ({ default: m.ImproveView })));
import { AiCoachDrawer } from "./components/AiCoachDrawer";
import { COACH_ROOT_RESERVE, REVIEW_TAB_ENGINE_ID, openAfterTabChange, resolveCoachView, saveReviewTab, type ReviewTab } from "./components/coachLayout";
import { useViewportWidth } from "./components/useViewportWidth";
import { Navbar } from "./components/Navbar";
import { NewGameModal } from "./components/NewGameModal";
import { soundManager } from "./audio/soundManager";
import { replayToPly } from "./engine/replayToPly";
import { moveNumberAtPly, withStartNumbering } from "./engine/moveNumbering";
import { analyzeGame, scoreToDisplayCp } from "./engine/gameAnalysis";
import { displayGrade } from "./engine/gradeDisplay";
import { EngineCancelled, stockfishService } from "./engine/stockfishService";
import { resolveBarEval } from "./engine/reviewDisplay";
import { engineHelpLocked } from "./engine/engineHelpLock";
import { shouldWarnBeforeLeaving, isTimedGameLive, leaveWarningMessage, shouldConfirmReplacingGame, isLiveGameInProgress, REPLACE_GAME_MESSAGE } from "./engine/leaveGameWarning";
import { playModeSwitch, playModeSwitchMessage, shouldStartFreshPassPlay,
  shouldStartFreshEnginePlay, newGameInitialMode, engineGameHeldOnPassPlay } from "./engine/playModeSwitch";
import { LeaveGameDialog } from "./components/LeaveGameDialog";
import { gameStore, onGamesChanged, type GameRecord } from "./services/gameStore";
import { ensurePlayerProfile, formatPlayerProfile, getCachedPlayerProfile, invalidatePlayerProfile, ratingForTimeClass, refreshPlayerProfile } from "./services/playerProfile";
import { loadRepertoire, subscribeRepertoire } from "./services/repertoire";
import { cloudSync } from "./services/cloudSync";
import { getRatingOffsets, offsetKey, type RatingOffset } from "./services/ratingOffset";
import { syncService } from "./services/syncService";
import { currentPlanGoal, planFocusLines } from "./services/coachPlan";
import { canTakeBack, cloneWithHistory, takeBack, takebackPlies } from "./engine/takeback";
import { detectOpening } from "./data/openings";
import { openingLineForView } from "./services/openingLabel";
import { useEcoTableReady } from "./data/useEcoTableReady";
import { coachBoards, selectCoachContext, snapshotOf } from "./services/coachContext";
import { engineMatchRounds } from "./services/engineMatchCoach";
import { evalGuessRounds } from "./services/evalGuessCoach";
import { summarizeGameForCoach } from "./services/coachGameSummary";
import { confirmLog } from "./services/confirmSearch";
import { setLiveGameInProgress } from "./services/confirmWorker";
import { loadCalibration } from "./services/botCalibrationLoad";
import { autosaveLocalGame, attachAnalysisToSavedGame } from "./services/localGameSave";
import { localGameId, statsGamesFromPref } from "./services/localGames";
import { setConfirmContext } from "./services/confirmSchedule";
import { storedGameBanner, storedResultLine, reviewSideLabel, type PlayersByColor } from "./services/gameLabels";
import { botThinkMs } from "./services/botThinkTime";
import { flagMessage, chargeElapsed, recordMoveClocks, restoreClocksAfterTakeback, type ClockSnapshots } from "./services/clock";
import { BOT_PROFILES, TIME_CONTROLS } from "./data/bots";
import { backToSourceLabel, botForLevel, buildPositionGame, latestRatingsByClass, pickPlayItOutElo, positionGamePayload, resolvePlayItOutBot, saveReturnTo, setPlayItOutHandler, type PlayItOutRequest, type PositionGameInfo } from "./services/playItOut";
import { loadCoachingPrefs } from "./services/coachingPrefs";
import { recordEndgameResult } from "./services/endgameProgress";
import { ENDGAMES } from "./data/endgames";
import { claimOffer } from "./services/endgameClaim";
import { queryTablebase } from "./services/tablebaseService";
import { writeEndgamesOpen } from "./services/endgameSetView";
import type { EndgamePlayPosition } from "./components/improve/EndgameSet";
import { statusText } from "./services/statusText";
import type { GameMode, BoardTheme, BotProfile, TimeControl, GameAnalysisReport, AnalyzedMove } from "./types/chess";
import { BarChart2, BookOpen, Flag, RefreshCw, Loader2, AlertTriangle, X } from "lucide-react";
import { shouldShowGameOverBanner } from "./engine/gameOverBanner";
import { resignBanner, resigningSide } from "./components/resignConfirm";
import { retrySide } from "./engine/retryEligibility";
import { readLastTab, saveLastTab } from "./services/lastTab";
import { accountsRequest } from "./services/accountsRequest";
import { coachNoteLine, moveNotes, noteKey } from "./services/moveNotes";
import { TodayReminder } from "./components/TodayReminder";

// Read once: the tab to reopen on reload (see lastTab.ts). Never Review, never a tab that needs a game.
const initialTab = readLastTab();

export function App() {
  const [game, setGame] = useState<Chess>(() => new Chess());
  const [mode, setMode] = useState<GameMode>(initialTab);
  const [theme, setTheme] = useState<BoardTheme>("emerald");
  const [isMuted, setIsMuted] = useState(false);

  // Bot & Player State
  const [bot, setBot] = useState<BotProfile>(BOT_PROFILES[2]);
  const [playerColor, setPlayerColor] = useState<"w" | "b">("w");
  const [isFlipped, setIsFlipped] = useState(false);

  // Move tracking & Evaluation
  const [moves, setMoves] = useState<MoveHistoryItem[]>([]);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [evalScore, setEvalScore] = useState<number>(0);
  const [evalMate, setEvalMate] = useState<number | null>(null);
  const [evalBarPref, setEvalBarPref] = useState<boolean>(() => localStorage.getItem("omnichess.showEvalBar") !== "false");
  // A position game (Retry, Play it out, Endgames) starts with the bar off; this is the user's choice for that game only.
  const [evalBarGameChoice, setEvalBarGameChoice] = useState<boolean | null>(null);

  // Time & Clocks
  const [timeControl, setTimeControl] = useState<TimeControl>(TIME_CONTROLS[3]); // 10 min
  const [whiteTime, setWhiteTime] = useState<number>(600);
  const [blackTime, setBlackTime] = useState<number>(600);
  const [isClockActive, setIsClockActive] = useState<boolean>(false);
  // Clocks as of each ply, so Undo can restore them (see recordMoveClocks). Latest clocks in a ref
  // so makeMove can read them without changing identity every second (it drives the bot effect).
  const clockSnapsRef = useRef<ClockSnapshots>({});
  const clocksRef = useRef({ w: whiteTime, b: blackTime });
  // Wall-clock time (performance.now) up to which the running clock has been charged. Real elapsed
  // time is charged from this, so sub-tick engine moves still cost their true think time.
  const lastChargeRef = useRef<number>(0);
  useEffect(() => {
    clocksRef.current = { w: whiteTime, b: blackTime };
  });

  // Modals & Analysis
  const [isNewGameModalOpen, setIsNewGameModalOpen] = useState(false);
  const [isAiCoachOpen, setIsAiCoachOpen] = useState(false);
  // Game Review at 1024-1399px docks the coach as a tab in the Review panel instead of the overlay drawer.
  const [coachSlot, setCoachSlot] = useState<HTMLDivElement | null>(null);
  const viewportWidth = useViewportWidth();
  const [engineReady, setEngineReady] = useState(stockfishService.isReady());
  const [engineFailed, setEngineFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Set when Game Review shows a game from "My games" (so it isn't saved twice). */
  const [storedGameId, setStoredGameId] = useState<string | null>(null);
  const [storedPlayers, setStoredPlayers] = useState<PlayersByColor | null>(null);
  const [storedResult, setStoredResult] = useState<string | null>(null);
  const [analysisReport, setAnalysisReport] = useState<GameAnalysisReport | null>(null);
  /** Time control of the game under review (known for synced games), for the performance estimate. */
  const [reviewTimeClass, setReviewTimeClass] = useState<string | null>(null);
  const [reviewInitialSeconds, setReviewInitialSeconds] = useState<number | null>(null);
  const [reviewOffset, setReviewOffset] = useState<(RatingOffset & { platform: string }) | null>(null);
  const [analysisPly, setAnalysisPly] = useState<number>(0);
  /** Review my mistakes: what the walkthrough wants on the board (null = normal review stepping) and where the user's moves go. */
  const [mistakeBoard, setMistakeBoard] = useState<MistakeBoard | null>(null);
  const mistakeMoveRef = useRef<ReviewMistakesProps["moveRef"]["current"]>(null);
  /**
   * What the board shows while in Game Review. Review stepping and engine-line previews write
   * here, never to `game`/`lastMove`, which stay the live Play position. Null = show `game`.
   */
  const [reviewView, setReviewView] = useState<{ game: Chess; lastMove: { from: string; to: string } | null; openingLine?: string; preview?: boolean } | null>(null);
  const inReview = mode === "analysis";
  /**
   * Mode of the live game (New Game, or the default game at app start). `mode` becomes
   * "analysis" in Review, so this remembers whether a live game is still underway.
   * Null once a PGN or stored game is opened for review.
   */
  const [liveMode, setLiveMode] = useState<GameMode | null>(initialTab === "pass-play" ? "pass-play" : "vs-computer");
  /** A new game or Retry position was set up: it counts as a running game before its first move. */
  const [gameSetUp, setGameSetUp] = useState(false);
  /** Set while the board holds a "Play it out" game; cleared by any new game. Feeds Back to drill and the practice log. */
  const [positionGame, setPositionGame] = useState<PositionGameInfo | null>(null);
  const showEvalBar = evalBarForGame({ positionGame: positionGame !== null, userPref: evalBarPref, gameChoice: evalBarGameChoice });
  const toggleEvalBar = () => {
    if (positionGame) {
      setEvalBarGameChoice(!showEvalBar);
      return;
    }
    setEvalBarPref((v) => {
      localStorage.setItem("omnichess.showEvalBar", String(!v));
      return !v;
    });
  };
  // Endgame practice: "Claim the win/draw" offer (tablebase-backed) and what the user claimed, if anything.
  const [claimable, setClaimable] = useState<"win" | "draw" | null>(null);
  const claimedRef = useRef<"win" | "draw" | null>(null);
  const viewGame = inReview && reviewView ? reviewView.game : game;
  const viewLastMove = inReview && reviewView ? reviewView.lastMove : lastMove;
  const viewStatus = statusText(viewGame);
  // Opening name is derived from the position on screen (every tab, undo, review ply), by
  // EPD lookup in the ECO table; the deepest known match is kept as the line leaves book.
  // A previewed engine line keeps the opening of the real game at the viewed ply.
  const viewLine = openingLineForView(viewGame, inReview ? reviewView?.openingLine : undefined);
  const ecoReady = useEcoTableReady();
  const detectedOpeningName = useMemo(() => {
    const m = ecoReady ? detectOpening(viewLine) : null;
    return m ? `${m.eco} ${m.name}` : null;
  }, [viewLine, ecoReady]);
  const [analysisProgress, setAnalysisProgress] = useState<{
    active: boolean;
    percent: number;
    currentPly: number;
    totalPlies: number;
  } | null>(null);
  const [gameOverReason, setGameOverReason] = useState<string | null>(null);
  // Autosave of games vs the engine (services/localGames): the game's start time makes its id stable.
  const [gameStartedAt, setGameStartedAt] = useState<number | null>(null);
  const [savedLocalId, setSavedLocalId] = useState<string | null>(null);
  const savedThisGame = gameStartedAt !== null && savedLocalId === localGameId(gameStartedAt);
  const [dismissedBannerFor, setDismissedBannerFor] = useState<string | null>(null);
  /** True while a live game is underway: Review hides engine help (lines, previews, book, eval). */
  const helpLocked = engineHelpLocked({ liveMode, gameOver: !!gameOverReason, openedForReview: !!storedGameId });
  // Background deeper re-checks of mistakes pause while a live game is running.
  const liveGameRunning = isLiveGameInProgress({ liveMode, gameOver: !!gameOverReason, moveCount: game.history().length, gameSetUp });
  useEffect(() => {
    setLiveGameInProgress(liveGameRunning);
    syncService.setLiveGame(liveGameRunning);
  }, [liveGameRunning]);
  // ONE open flag (isAiCoachOpen); placement (tab / docked drawer / bottom sheet) and the active Review tab are derived from it,
  // so crossing 1024 or 1400 changes where the coach is shown, never whether it is open.
  const coachView = resolveCoachView(viewportWidth, mode === "analysis" && analysisReport ? "analysis" : mode, isAiCoachOpen);
  const coachInTab = coachView.placement === "tab";
  const coachOpen = coachView.open;
  // Background deeper re-checks also wait while the coach is open and in engine games / Engine Match.
  useEffect(() => {
    setConfirmContext({ coachOpen, mode });
  }, [coachOpen, mode]);
  const reviewTab = coachView.tab;
  const setReviewTab = (tab: ReviewTab, opts?: { focus?: boolean }) => {
    setIsAiCoachOpen(openAfterTabChange(tab));
    saveReviewTab(tab);
    // Leaving the Coach tab by Esc/Close: put focus on the Engine tab button (the Coach tab's contents are gone).
    if (tab === "engine" && opts?.focus !== false) requestAnimationFrame(() => document.getElementById(REVIEW_TAB_ENGINE_ID)?.focus());
  };
  const openCoach = () => (coachInTab ? setReviewTab("coach", { focus: false }) : setIsAiCoachOpen(true));
  const closeCoach = () => (coachInTab ? setReviewTab("engine") : setIsAiCoachOpen(false));
  const toggleCoach = () => (coachOpen ? closeCoach() : openCoach());
  const selectReviewPly = (ply: number) => {
    if (mistakeBoard) return; // Review my mistakes owns the board
    setAnalysisPly(ply);
    handleSelectPly(ply);
  };
  // Review my mistakes drives the board through this; null hands it back to the ply the user was viewing.
  const restoreReviewRef = useRef(() => {});
  useEffect(() => {
    restoreReviewRef.current = () => {
      if (mode === "analysis" && analysisReport) handleSelectPly(analysisPly);
    };
  });
  const handleMistakeBoard = (b: MistakeBoard | null) => {
    setMistakeBoard(b);
    if (b) setReviewView({ game: new Chess(b.fen), lastMove: b.lastMove });
    else restoreReviewRef.current();
  };
  // The stored game under review in the shape Review my mistakes shares with My mistakes (same ids and rules).
  const reviewGame = useMemo<ReviewGame | null>(
    () =>
      storedGameId && storedPlayers
        ? { id: storedGameId, playerColor, initialSeconds: reviewInitialSeconds, white: storedPlayers.w, black: storedPlayers.b, endTime: 0, url: "", analysis: analysisReport }
        : null,
    [storedGameId, storedPlayers, playerColor, reviewInitialSeconds, analysisReport],
  );
  const openMyMistakes = () => {
    if (!guardLeave("training", "tab")) return;
    saveImproveState({ ...readImproveState(), tab: "drills" });
    switchTab("training");
  };
  // A new game clears the game-over reason, which also re-arms a dismissed banner.
  if (!gameOverReason && dismissedBannerFor) setDismissedBannerFor(null);
  const showGameOverBanner = shouldShowGameOverBanner({
    gameOverReason,
    mode,
    openedForReview: !!storedGameId || liveMode === null,
    dismissedFor: dismissedBannerFor,
  });

  const isBotThinkingRef = useRef(false);

  // Start Stockfish, then check for new games from Chess.com / Lichess.
  useEffect(() => {
    const off = stockfishService.onStatusChange(() => setEngineReady(stockfishService.isReady()));
    void stockfishService.init().then((ok) => {
      setEngineReady(ok);
      setEngineFailed(!ok);
      if (ok) syncService.maybeAutoSync();
    });
    return () => {
      off();
    };
  }, []);

  // Each tab opens at the top, not at the previous tab's scroll position. Keyed on `mode` only:
  // stepping plies, opening the coach, etc. don't change it, so they never jump the page.
  useEffect(() => saveLastTab(mode), [mode]);

  // Player profile for the AI coach: built from past games only, refreshed in the background when the
  // archive or repertoire changes (and once when the coach is first opened). getExtras reads the cache.
  useEffect(() => {
    const refresh = () => void refreshPlayerProfile(() => gameStore.all().then(statsGamesFromPref), () => ({ repertoire: loadRepertoire(), planFocus: planFocusLines(), weeklyGoal: currentPlanGoal() }));
    const stale = () => {
      invalidatePlayerProfile();
      if (coachOpen) refresh();
    };
    if (coachOpen) refresh();
    const offGames = onGamesChanged(stale);
    const offRep = subscribeRepertoire(stale);
    return () => {
      offGames();
      offRep();
    };
  }, [coachOpen]);
  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    window.scrollTo({ top: 0, behavior: "auto" }); // instant: honors prefers-reduced-motion
  }, [mode]);

  // Live evaluation bar: Stockfish on the position currently shown.
  const fen = viewGame.fen();
  const skipLiveEval = (inReview && helpLocked) || !!mistakeBoard; // Review must not give engine eval mid-game
  useEffect(() => {
    if (!engineReady || skipLiveEval) return;
    let alive = true;
    stockfishService
      .analyze(fen, { depth: 14 }, { priority: "high", key: "live-eval" })
      .then((r) => {
        if (alive && r.source === "stockfish" && r.lines[0]) {
          setEvalScore(scoreToDisplayCp(r.lines[0].score));
          setEvalMate(r.lines[0].score.mate);
        }
      })
      .catch((e) => {
        if (!(e instanceof EngineCancelled)) console.warn(e);
      });
    return () => {
      alive = false;
    };
  }, [fen, engineReady, skipLiveEval]);

  // In Review, the bar shows the stored eval of the viewed move (same value as the panel header);
  // live search only for positions off the saved line.
  const barEval = resolveBarEval(
    inReview && analysisReport && analysisPly > 0 ? analysisReport.moves[analysisPly - 1] : undefined,
    fen,
    { score: evalScore, mate: evalMate },
  );

  // Timer Tick
  useEffect(() => {
    if (!isClockActive || gameOverReason || timeControl.category === "unlimited") return;

    const timer = setInterval(() => {
      const side = game.turn();
      const now = performance.now();
      const elapsed = (now - lastChargeRef.current) / 1000;
      lastChargeRef.current = now;
      (side === "w" ? setWhiteTime : setBlackTime)((prev) => {
        const t = chargeElapsed({ w: prev, b: prev }, side, elapsed);
        if (t.flagged) {
          clearInterval(timer);
          setGameOverReason(flagMessage(side));
          soundManager.playBlunder();
        }
        return t.clocks[side];
      });
    }, 100);

    return () => clearInterval(timer);
  }, [isClockActive, gameOverReason, game, timeControl.category]);

  // Check Game Over status
  const checkGameOver = useCallback((currGame: Chess) => {
    if (currGame.isCheckmate()) {
      const winner = currGame.turn() === "w" ? "Black" : "White";
      setGameOverReason(`Checkmate. ${winner} wins.`);
      soundManager.playSuccess();
      return true;
    }
    if (currGame.isDraw()) {
      let reason = "Game drawn.";
      if (currGame.isStalemate()) reason = "Draw by Stalemate.";
      else if (currGame.isThreefoldRepetition()) reason = "Draw by Threefold Repetition.";
      else if (currGame.isInsufficientMaterial()) reason = "Draw by Insufficient Material.";
      setGameOverReason(reason);
      return true;
    }
    return false;
  }, []);

  // Make Move Handler
  const makeMove = useCallback(
    (moveObj: { from: string; to: string; promotion?: string }) => {
      if (gameOverReason) return;

      const gameCopy = cloneWithHistory(game);
      let executedMove = null;

      try {
        executedMove = gameCopy.move({
          from: moveObj.from as Square,
          to: moveObj.to as Square,
          promotion: (moveObj.promotion || "q") as "q" | "r" | "b" | "n",
        });
      } catch {
        return;
      }

      if (!executedMove) return;

      if (executedMove.flags.includes("k") || executedMove.flags.includes("q")) {
        soundManager.playCastle();
      } else if (executedMove.captured) {
        soundManager.playCapture();
      } else {
        soundManager.playMove();
      }

      if (gameCopy.inCheck() && !gameCopy.isCheckmate()) {
        soundManager.playCheck();
      }

      // Charge the mover's real think time since the last tick (the engine often answers between
      // ticks), then record/apply the increment on top.
      const now = performance.now();
      const running = isClockActive && timeControl.category !== "unlimited";
      const spent = running ? chargeElapsed(clocksRef.current, executedMove.color, (now - lastChargeRef.current) / 1000).clocks : clocksRef.current;
      lastChargeRef.current = now;
      clockSnapsRef.current = recordMoveClocks(
        clockSnapsRef.current,
        gameCopy.history().length,
        spent,
        executedMove.color,
        timeControl.increment,
      );
      if (running || timeControl.increment > 0) {
        const after = clockSnapsRef.current[gameCopy.history().length] ?? spent;
        setWhiteTime(after.w);
        setBlackTime(after.b);
      }

      if (!isClockActive) {
        setIsClockActive(true);
      }

      setGame(gameCopy);
      setLastMove({ from: executedMove.from, to: executedMove.to });

      const ply = moves.length + 1;
      const moveNumber = moveNumberAtPly(gameCopy.getHeaders().FEN, ply);
      const historyItem: MoveHistoryItem = {
        ply,
        moveNumber,
        san: executedMove.san,
        color: executedMove.color,
      };
      setMoves((prev) => [...prev, historyItem]);
      setCurrentPly(ply);

      checkGameOver(gameCopy);
    },
    [game, gameOverReason, isClockActive, moves, timeControl.increment, timeControl.category, checkGameOver]
  );

  // Trigger Engine Move
  useEffect(() => {
    if (
      mode !== "vs-computer" ||
      gameOverReason ||
      game.turn() === playerColor ||
      isBotThinkingRef.current
    ) {
      return;
    }

    isBotThinkingRef.current = true;
    let isCancelled = false;

    const executeMove = async () => {
      const botColor = playerColor === "w" ? "b" : "w";
      const botSecs = clocksRef.current[botColor];
      const movetime = botThinkMs({
        baseMs: bot.engine.movetime,
        timeControl,
        remainingMs: timeControl.category === "unlimited" || !Number.isFinite(botSecs) ? null : botSecs * 1000,
        opponentRemainingMs: clocksRef.current[playerColor] * 1000,
        ply: game.history().length,
        isEngineFull: bot.engine.elo == null && bot.engine.skill == null,
        legalMoveCount: game.moves().length,
      });
      const res = await stockfishService
        .analyze(
          game.fen(),
          { movetime, elo: bot.engine.elo ?? null, skill: bot.engine.skill ?? null },
          { priority: "high", key: "bot-move" }
        )
        .catch(() => null);
      if (isCancelled || !res) return;
      isBotThinkingRef.current = false;
      if (res.source !== "stockfish" || !res.bestMoveUci) {
        setNotice("Stockfish isn't available in this browser, so the computer can't move. Try reloading the page.");
        return;
      }
      const u = res.bestMoveUci;
      makeMove({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    };

    executeMove();

    return () => {
      isCancelled = true;
      isBotThinkingRef.current = false;
    };
  }, [game, mode, gameOverReason, playerColor, bot, timeControl, makeMove]);

  // Jump to Ply in Move History
  const handleSelectPly = (ply: number, sans: string[] = moves.map((m) => m.san), startFen?: string) => {
    // A game that began from a custom FEN replays from it; ply 0 is that start position.
    const from = startFen ?? analysisReport?.moves[0]?.fenBefore ?? game.getHeaders().FEN;
    setReviewView(replayToPly(sans, ply, from));
  };

  const applyReport = (rawReport: GameAnalysisReport, ply?: number) => {
    // Numbers come from the start position (stored games analysed before the fix counted from 1).
    const report = { ...rawReport, moves: withStartNumbering(rawReport.moves, rawReport.moves[0]?.fenBefore) };
    setAnalysisReport(report);
    setAnalysisPly(ply ?? report.moves.length);
    setMoves((prev) => prev.map((m, idx) => ({ ...m, grade: report.moves[idx]?.grade })));
  };

  const runReview = async (pgnOrSans: string | string[], totalPlies: number) => {
    setAnalysisProgress({ active: true, percent: 0, currentPly: 0, totalPlies });
    try {
      const report = await analyzeGame(pgnOrSans, {
        depth: 14,
        priority: "high",
        onProgress: (percent, curr, total) => setAnalysisProgress({ active: true, percent, currentPly: curr, totalPlies: total }),
      });
      applyReport(report);
    } catch (err) {
      console.warn("Game review failed:", err);
      setNotice((err as Error).message || "Game review failed.");
    } finally {
      setAnalysisProgress(null);
    }
  };

  // Run Game Review with Stockfish on the game on the board
  // Switching away from a timed live game keeps its clock running: confirm first.
  const [pendingLeave, setPendingLeave] = useState<{ next: GameMode; via: "tab" | "review-button" | "return"; then?: () => void } | null>(null);
  const guardLeave = (next: GameMode, via: "tab" | "review-button" | "return", then?: () => void) => {
    if (shouldWarnBeforeLeaving({ mode, nextMode: next, liveMode, timeControl, isClockActive, gameOver: !!gameOverReason, moveCount: game.history().length, gameSetUp })) {
      setPendingLeave({ next, via, then });
      return false;
    }
    return true;
  };
  // Pass & Play tab while an engine game owns the board: show a start prompt, keep that game intact.
  const passPlayHeld = engineGameHeldOnPassPlay({ tab: mode, liveMode, moveCount: game.history().length, gameSetUp });
  const reviewLabels =
    mode === "analysis" && (storedGameId || liveMode === "vs-computer")
      ? {
          w: reviewSideLabel("w", { players: storedGameId ? storedPlayers : null, engine: !storedGameId && liveMode === "vs-computer" ? bot : null, playerColor }),
          b: reviewSideLabel("b", { players: storedGameId ? storedPlayers : null, engine: !storedGameId && liveMode === "vs-computer" ? bot : null, playerColor }),
        }
      : null;
  const boardClockProps = { whiteTime, blackTime, turn: game.turn(), isClockActive, bot: mode === "vs-computer" ? bot : null, playerColor, isGameOver: !!gameOverReason, labels: reviewLabels, hideClock: mode === "analysis" && !!storedGameId, untimed: timeControl.category === "unlimited" };
  const timedGameLive = isTimedGameLive({ liveMode, timeControl, isClockActive, gameOver: !!gameOverReason });
  // Closing or reloading the browser tab also leaves the running clock behind.
  useEffect(() => {
    if (!timedGameLive) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [timedGameLive]);

  const handleRunAnalysis = async () => {
    setMode("analysis");
    if (storedGameId && analysisReport) return; // already analyzed in the background
    if (moves.length === 0) return;
    // A game that began from a FEN (Retry / Play it out) must be reviewed from its PGN, which carries the start position.
    await runReview(positionGame || game.getHeaders().FEN ? game.pgn() : moves.map((m) => m.san), moves.length);
  };

  const loadMovesFromPgn = (pgnString: string): Chess | null => {
    const newG = new Chess();
    try {
      newG.loadPgn(pgnString);
    } catch {
      setNotice("That PGN couldn't be read.");
      return null;
    }
    const history = newG.history({ verbose: true });
    setGame(newG);
    setReviewView(null);
    setMoves(history.map((m, idx) => ({ ply: idx + 1, moveNumber: moveNumberAtPly(newG.getHeaders().FEN, idx + 1), san: m.san, color: m.color })));
    setCurrentPly(history.length);
    const last = history[history.length - 1];
    setLastMove(last ? { from: last.from, to: last.to } : null);
    return newG;
  };

  // Opening a stored game or a pasted PGN replaces the live game on the board: confirm first.
  const [pendingReplace, setPendingReplace] = useState<{
    run: () => void;
    title?: string;
    message?: string;
    confirmLabel?: string;
  } | null>(null);
  const confirmReplacingLiveGame = (run: () => void) => {
    if (shouldConfirmReplacingGame({ liveMode, gameOver: !!gameOverReason, moveCount: game.history().length, gameSetUp })) {
      setPendingReplace({ run });
    } else {
      run();
    }
  };

  // Load a pasted PGN and review it
  const handleLoadPgn = async (pgnString: string) => {
    setStoredGameId(null);
    setPositionGame(null);
    const g = loadMovesFromPgn(pgnString);
    if (!g) return;
    setLiveMode(null);
    setMode("analysis");
    setGameOverReason("Loaded game");
    await runReview(pgnString, g.history().length);
  };

  // Open a synced game (already analyzed in the background) in Game Review
  const handleOpenStoredGame = async (gameId: string, ply?: number) => {
    const rec = await gameStore.get(gameId);
    if (!rec) return;
    setPositionGame(null);
    const g = loadMovesFromPgn(rec.pgn);
    if (!g) return;
    setStoredGameId(rec.id);
    setStoredPlayers({ w: rec.white, b: rec.black });
    setStoredResult(storedResultLine(rec));
    setLiveMode(null);
    setReviewTimeClass(rec.timeClass);
    setReviewInitialSeconds(rec.initialSeconds ?? null);
    setReviewOffset(null);
    void getRatingOffsets().then((m) => {
      const o = m.get(offsetKey(rec.platform, rec.timeClass));
      if (o) setReviewOffset({ ...o, platform: rec.platform });
    });
    setPlayerColor(rec.playerColor);
    setIsFlipped(rec.playerColor === "b");
    setGameOverReason(storedGameBanner(rec));
    setMode("analysis");
    if (rec.analysis) {
      applyReport(rec.analysis, ply);
      if (ply !== undefined) handleSelectPly(ply, g.history(), g.getHeaders().FEN);
    } else {
      await runReview(rec.pgn, g.history().length);
    }
  };

  // Save the reviewed game into "My games" so it feeds your improvement plan
  const handleAddToTrainingPlan = async (rep: GameAnalysisReport) => {
    const resultText = gameOverReason ?? "";
    const outcome = /white wins/i.test(resultText)
      ? playerColor === "w" ? "win" : "loss"
      : /black wins/i.test(resultText)
        ? playerColor === "b" ? "win" : "loss"
        : "draw";
    // Already saved automatically when it ended: attach the analysis to that record instead of adding a copy.
    if (savedThisGame && gameStartedAt !== null && (await attachAnalysisToSavedGame(localGameId(gameStartedAt), rep))) {
      setMode("training");
      soundManager.playSuccess();
      return;
    }
    const saved: GameRecord = {
      id: `local:${Date.now()}`,
      platform: "local",
      url: "",
      endTime: Date.now(),
      timeClass: "unknown",
      initialSeconds: timeControl.minutes ? timeControl.minutes * 60 : null,
      rated: false,
      white: { name: playerColor === "w" ? "You" : bot.name, rating: null },
      black: { name: playerColor === "b" ? "You" : bot.name, rating: null },
      playerColor,
      outcome,
      termination: resultText || "unfinished",
      eco: null,
      openingName: detectedOpeningName,
      pgn: game.pgn(),
      analysis: rep,
    };
    await gameStore.put(saved);
    cloudSync.queuePush([saved]);
    setMode("training");
    soundManager.playSuccess();
  };

  // Practice log: a finished game against the engine (not a reopened stored game). Once per game.
  const loggedBotGameRef = useRef<string | null>(null);
  useEffect(() => {
    if (!gameOverReason) {
      loggedBotGameRef.current = null;
      claimedRef.current = null;
      return;
    }
    if (liveMode !== "vs-computer" || mode === "pass-play" || storedGameId || gameOverReason === "Loaded game" || !moves.length) return;
    if (loggedBotGameRef.current === gameOverReason) return;
    loggedBotGameRef.current = gameOverReason;
    const white = /white wins/i.test(gameOverReason);
    const black = /black wins/i.test(gameOverReason);
    const claimed = claimedRef.current;
    const result = claimed ? (claimed === "win" ? "win" : "draw") : !white && !black ? "draw" : (white ? "w" : "b") === playerColor ? "win" : "loss";
    logPractice(
      "bot_game",
      positionGamePayload(
        {
          botId: bot.id,
          ...(bot.engine.elo ? { elo: bot.engine.elo } : {}),
          result,
          plies: moves.length,
          timeControl: timeControl.category === "unlimited" ? "unlimited" : `${timeControl.minutes}+${timeControl.increment}`,
          ...(claimed ? { claimed: true as const } : {}),
        },
        positionGame,
      ),
    );
    // A must-know endgame: remember how it went (a draw counts for a draw goal, a win for either).
    if (positionGame?.endgameId) recordEndgameResult(positionGame.endgameId, result === "win" ? "won" : result === "draw" ? "drew" : "lost");
    // Only the game ending matters here, not later changes to the move list or settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameOverReason]);

  // Save a finished game vs the engine to My games (once per game; see services/localGames).
  useEffect(() => {
    if (!gameOverReason || gameStartedAt === null) return;
    void autosaveLocalGame(
      { liveMode, mode, storedGameId, positionGame: positionGame !== null, resultText: gameOverReason, plies: moves.length },
      {
        startedAt: gameStartedAt, endedAt: Date.now(), playerColor, resultText: gameOverReason, sans: game.history(),
        clocksAfterPly: timeControl.category === "unlimited" ? undefined : clockSnapsRef.current,
        botName: bot.name, botStrength: bot.strengthLabel, botId: bot.id, botElo: bot.engine.elo, botSkill: bot.engine.skill, timeCategory: timeControl.category,
        minutes: timeControl.minutes, increment: timeControl.increment, openingName: detectedOpeningName,
      },
    ).then((id) => id && setSavedLocalId(id));
    // Only the game ending matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameOverReason]);

  // Endgame practice: offer "Claim the win/draw" when the Lichess tablebase proves it (never before the user has moved,
  // see endgameClaim.ts). Only positions are sent, only with <= 7 pieces; offline there is simply no button.
  const endgameGoal = positionGame?.endgameId ? ENDGAMES.find((e) => e.id === positionGame.endgameId)?.goal ?? null : null;
  const claimFen = game.fen();
  const claimMoves = moves.length;
  useEffect(() => {
    setClaimable(null);
    if (!endgameGoal || !positionGame || gameOverReason || mode !== "vs-computer" || claimMoves === 0) return;
    let cancelled = false;
    void queryTablebase(claimFen).then((tb) => {
      if (cancelled || !tb) return;
      const userMoves = game.history({ verbose: true }).filter((m) => m.color === playerColor).length;
      setClaimable(
        claimOffer({ goal: endgameGoal, user: playerColor, startFen: positionGame.fen, fen: claimFen, userMoves, gameOver: false, tablebase: { category: tb.category, dtm: tb.dtm } }),
      );
    });
    return () => {
      cancelled = true;
    };
    // The position (and the game ending) is what matters; `game` is read inside only for the move count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimFen, claimMoves, endgameGoal, gameOverReason, mode]);

  const handleClaim = () => {
    if (!claimable) return;
    claimedRef.current = claimable;
    setGameOverReason(claimable === "win" ? "Claimed win: the tablebase confirms this position is won for you." : "Claimed draw: the tablebase confirms this position is a dead draw.");
    soundManager.playSuccess();
  };

  // Start an untimed engine game from a FEN, the user on `userColor`. Retry and "Play it out" both use it.
  // The game starts from the FEN with empty history (so no move list for the coach or Review replay);
  // if the engine is to move, the bot effect plays its move straight away.
  const startGameFromPosition = (fenStr: string, userColor: "w" | "b", botProfile: BotProfile | null, info: PositionGameInfo | null) => {
    const built = buildPositionGame(fenStr, userColor);
    if (!built) return;
    // Everything that described the previous game is reset, the way handleStartGame does.
    setStoredGameId(null);
    setGame(built.game);
    setMoves([]);
    setCurrentPly(0);
    setAnalysisReport(null);
    setAnalysisPly(0);
    setEvalScore(0);
    clockSnapsRef.current = {};
    setReviewView(null);
    setMode("vs-computer");
    setLiveMode("vs-computer");
    setGameSetUp(true);
    setEvalMate(null);
    setGameOverReason(null);
    claimedRef.current = null;
    setClaimable(null);
    setLastMove(null);
    setPlayerColor(built.playerColor);
    setIsFlipped(built.isFlipped);
    if (botProfile) setBot(botProfile);
    setPositionGame(info);
    setEvalBarGameChoice(null);
    // Always an untimed game against the engine.
    const untimedTc = TIME_CONTROLS.find((t) => t.category === "unlimited") ?? timeControl;
    setTimeControl(untimedTc);
    setWhiteTime(untimedTc.minutes * 60);
    setBlackTime(untimedTc.minutes * 60);
    setIsClockActive(false);
  };

  // Retry Position (keeps the current bot)
  const handleRetryBlunder = (blunder: AnalyzedMove) => startGameFromPosition(blunder.fenBefore, blunder.color, null, null);

  // "Play it out" from a drill or Review: same, at the chosen strength, remembering where to go back to.
  const handlePlayItOut = (req: PlayItOutRequest) => {
    const returnTo = req.returnTo !== undefined ? req.returnTo : storedGameId ? { kind: "review" as const, gameId: storedGameId, ply: analysisPly } : null;
    confirmReplacingLiveGame(() => startGameFromPosition(req.fen, req.userColor, req.bot, { fen: req.fen, source: req.source, drillId: req.drillId, endgameId: req.endgameId, label: req.label, returnTo }));
  };
  // A must-know endgame from the Plan tab's card: untimed game vs Stockfish at about the player's level.
  const handlePlayEndgame = async (p: EndgamePlayPosition) => {
    let bot: BotProfile;
    if (p.botElo) bot = botForLevel({ elo: p.botElo });
    else {
      const ratings = await gameStore.all().then(latestRatingsByClass).catch(() => null);
      bot = resolvePlayItOutBot("auto", pickPlayItOutElo(loadCoachingPrefs(), ratings, null, "hold", (await loadCalibration()).offset));
    }
    handlePlayItOut({
      fen: p.fen,
      userColor: p.userColor === "white" ? "w" : "b",
      bot,
      label: p.label,
      source: "endgame_set",
      endgameId: p.endgameId,
      returnTo: { kind: "improve", tab: "plan", endgameId: p.endgameId },
    });
  };
  const playItOutRef = useRef(handlePlayItOut);
  useEffect(() => {
    playItOutRef.current = handlePlayItOut;
  });
  useEffect(() => {
    setPlayItOutHandler((r) => playItOutRef.current(r));
    return () => setPlayItOutHandler(null);
  }, []);

  // Back to the drill (or Review) a position game came from; asks first when the game is still running.
  const handleBackToSource = () => {
    const rt = positionGame?.returnTo;
    if (!rt) return;
    const go = () => {
      saveReturnTo(rt);
      if (positionGame?.source === "endgame_set") writeEndgamesOpen(true);
      if (rt.kind === "review") void handleOpenStoredGame(rt.gameId, rt.ply);
      else selectTab("training");
    };
    if (rt.kind === "review") confirmReplacingLiveGame(go);
    else if (guardLeave("training", "return", go)) go();
  };

  // Preview Engine Continuation on Board (single move or line)
  const handlePreviewEngineMove = (moveOrMoves: string | string[], fenBefore: string) => {
    const previewG = new Chess(fenBefore);
    try {
      const movesList = Array.isArray(moveOrMoves) ? moveOrMoves : [moveOrMoves];
      let lastM: any = null;
      for (const san of movesList) {
        const m = previewG.move(san);
        if (m) lastM = m;
      }
      setReviewView({ game: previewG, lastMove: lastM ? { from: lastM.from, to: lastM.to } : null, openingLine: reviewView?.openingLine ?? viewLine, preview: true });
    } catch (e) {
      console.warn("Could not preview engine move:", e);
    }
  };

  // Initialize Game
  const handleStartGame = (config: {
    mode: GameMode;
    bot: BotProfile | null;
    playerColor: "w" | "b" | "random";
    timeControl: TimeControl;
  }) => {
    const newG = new Chess();
    setGameStartedAt(Date.now());
    setStoredGameId(null);
    setPositionGame(null);
    setGame(newG);
    setMoves([]);
    setCurrentPly(0);
    setLastMove(null);
    setEvalScore(0);
    setEvalMate(null);
    setGameOverReason(null);
    setAnalysisReport(null);
    setReviewView(null);

    setMode(config.mode);
    setLiveMode(config.mode);
    setGameSetUp(true);
    if (config.bot) setBot(config.bot);

    let color: "w" | "b" = "w";
    if (config.playerColor === "random") {
      color = Math.random() < 0.5 ? "w" : "b";
    } else {
      color = config.playerColor;
    }
    setPlayerColor(color);
    setIsFlipped(color === "b");

    setTimeControl(config.timeControl);
    const secs = config.timeControl.minutes * 60;
    setWhiteTime(secs);
    setBlackTime(secs);
    setIsClockActive(false);
    clockSnapsRef.current = {};
  };

  // Takeback
  const handleTakeback = () => {
    if (moves.length === 0 || gameOverReason) return;
    // The game object is the source of truth; the list, opening, last-move
    // highlight, eval (follows the FEN) and captured pieces are derived from it.
    const back = takeBack(game, takebackPlies(game, playerColor, mode === "vs-computer"));
    if (!back) return;
    const sans = back.history();
    // Drop any in-flight bot search; the engine effect also ignores its late reply.
    stockfishService.cancelKey("bot-move");
    isBotThinkingRef.current = false;
    setGame(back);
    setMoves((prev) => prev.slice(0, sans.length));
    setCurrentPly(sans.length);
    const last = back.history({ verbose: true }).at(-1);
    setLastMove(last ? { from: last.from, to: last.to } : null);
    // Put the clocks back to when this position was reached; no snapshot or no clock = unchanged.
    const restored = restoreClocksAfterTakeback(clockSnapsRef.current, sans.length);
    clockSnapsRef.current = restored.snaps;
    if (restored.clocks && timeControl.category !== "unlimited") {
      setWhiteTime(restored.clocks.w);
      setBlackTime(restored.clocks.b);
      lastChargeRef.current = performance.now();
      if (sans.length === 0) setIsClockActive(false); // the clock starts with the first move
    }
  };

  // Header switch between the two play tabs: keep `liveMode` equal to the mode being played, and
  // confirm only when the switch changes who moves next (see playModeSwitch).
  const switchTab = (m: GameMode) => {
    const sw = playModeSwitch({
      liveMode,
      nextMode: m,
      gameOver: !!gameOverReason,
      moveCount: game.history().length,
      turn: game.turn(),
      playerColor,
      gameSetUp,
    });
    const go = () => {
      if (shouldStartFreshPassPlay(liveMode, m)) {
        // A loaded game is on the board: Pass & Play gets its own empty board, not that game.
        handleStartGame({ mode: "pass-play", bot: null, playerColor: "w", timeControl });
        return;
      }
      if (shouldStartFreshEnginePlay(liveMode, m)) {
        // A stored/PGN game is on the board: Play vs Engine gets its own fresh board, not that game.
        handleStartGame({ mode: "vs-computer", bot, playerColor: "w", timeControl });
        return;
      }
      if (sw.syncLiveMode) setLiveMode(m);
      selectTab(m);
    };
    if (sw.confirm && (m === "vs-computer" || m === "pass-play")) {
      setPendingReplace({
        run: go,
        title: "Switch play mode?",
        message: playModeSwitchMessage(m),
        confirmLabel: "Switch",
      });
    } else {
      go();
    }
  };

  const selectTab = (m: GameMode) => {
    setMode(m);
    if (m === "analysis" && !analysisReport && moves.length > 0) {
      handleRunAnalysis();
    }
  };

  return (
    <div className={`min-h-screen bg-[#0b0c10] text-slate-100 flex flex-col selection:bg-emerald-700 selection:text-white`}>
      {/* Top Navigation */}
      <Navbar
        currentMode={mode}
        onSelectMode={(m) => {
          if (guardLeave(m, "tab")) switchTab(m);
        }}
        theme={theme}
        onChangeTheme={setTheme}
        isMuted={isMuted}
        onToggleMute={() => {
          const muted = soundManager.toggleMute();
          setIsMuted(muted);
        }}
        onOpenCoach={toggleCoach}
        isCoachOpen={coachOpen}
        engineLabel={engineReady ? stockfishService.getEngineName() : null}
        engineError={engineFailed}
      />

      {mode !== "training" && (
        <TodayReminder onBack={() => { if (guardLeave("training", "tab")) switchTab("training"); }} />
      )}

      {/* Everything under the header reserves the coach's width while it is open; the header itself never reflows. */}
      <div className={`flex-1 min-w-0 flex flex-col${isAiCoachOpen && !coachInTab ? ` ${COACH_ROOT_RESERVE}` : ""}`}>
      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 md:p-4 flex flex-col justify-start">
        {notice && (
          <div className="mb-4 bg-amber-950/40 border border-amber-700/50 p-3 rounded-xl text-xs text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{notice}</span>
            <button onClick={() => setNotice(null)} className="text-amber-300 cursor-pointer">Dismiss</button>
          </div>
        )}

        {/* Game Review Progress Banner */}
        {analysisProgress?.active && (
          <div className="mb-4 bg-[#141824] border border-emerald-500/40 p-3.5 rounded-xl shadow-lg flex flex-col gap-2 animate-in fade-in duration-200">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-medium text-emerald-300">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>Analyzing with {stockfishService.getEngineName()}…</span>
              </div>
              <span className="font-mono text-xs text-slate-300">
                Ply {analysisProgress.currentPly} / {analysisProgress.totalPlies} ({analysisProgress.percent}%)
              </span>
            </div>
            <div className="w-full bg-[#202534] h-2 rounded-full overflow-hidden">
              <div
                className="bg-gradient-to-r from-emerald-600 to-teal-400 h-full transition-all duration-150 rounded-full"
                style={{ width: `${analysisProgress.percent}%` }}
              />
            </div>
          </div>
        )}

        {positionGame && mode === "vs-computer" && (
          <div className="mb-3 bg-[#141824] border border-[#2b3142] rounded-xl px-3 py-2 text-xs text-slate-300 flex items-center gap-2" data-testid="position-game-bar">
            <span className="flex-1">{positionGame.label}: playing on from your position vs {bot.engine.elo ? `Stockfish about ${bot.engine.elo}` : bot.name}.</span>
            {positionGame.returnTo && (
              <button onClick={handleBackToSource} className={`px-2.5 py-1 rounded-lg border cursor-pointer ${gameOverReason ? "bg-emerald-700 border-emerald-500 text-white font-semibold" : "bg-[#212634] border-[#30384c] text-slate-200"}`}>
                {backToSourceLabel(positionGame)}
              </button>
            )}
            {claimable && !gameOverReason && (
              <button onClick={handleClaim} className="px-2.5 py-1 rounded-lg border cursor-pointer bg-emerald-700 border-emerald-500 text-white font-semibold">
                {claimable === "win" ? "Claim the win" : "Claim the draw"}
              </button>
            )}
          </div>
        )}

        {/* View Router */}
        {mode === "training" || mode === "puzzles" || mode === "engine-match" || mode === "openings" ? (
          <Suspense fallback={<div className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>}>
            {mode === "training" ? (
              <ImproveView theme={theme} onOpenGame={(id, ply) => confirmReplacingLiveGame(() => void handleOpenStoredGame(id, ply))} onOpenOpenings={() => setMode("openings")} onPlayEndgame={(p) => void handlePlayEndgame(p)} />
            ) : mode === "puzzles" ? (
              <PuzzlesView theme={theme} />
            ) : mode === "engine-match" ? (
              <EngineTrainerView theme={theme} />
            ) : (
              <OpeningExplorer theme={theme} onOpenAccounts={() => {
                accountsRequest.request();
                setMode("training");
              }} onPractiseRepertoire={() => {
                saveImproveState({ ...readImproveState(), tab: "repertoire" });
                setMode("training");
              }} />
            )}
          </Suspense>
        ) : passPlayHeld ? (
          <div className="max-w-md mx-auto mt-10 bg-[#141824] border border-[#232733] rounded-xl p-6 text-center flex flex-col items-center gap-3">
            <h2 className="text-base font-semibold text-slate-100">Pass &amp; Play</h2>
            <p className="text-sm text-slate-300">
              Two players, one device. Your game against the engine is still on the Play tab; starting a Pass &amp; Play game replaces it.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setIsNewGameModalOpen(true)}
                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg border border-emerald-500/50 shadow cursor-pointer"
              >
                Start Pass &amp; Play
              </button>
              <button
                onClick={() => switchTab("vs-computer")}
                className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] cursor-pointer"
              >
                Back to my game
              </button>
            </div>
          </div>
        ) : (
          /* Play / Analysis View */
          <div className={`grid grid-cols-1 gap-6 items-start ${mode === "analysis" ? "lg:grid-cols-[max-content_minmax(0,1fr)] lg:[--board-size:min(720px,max(360px,calc(100dvh_-_200px)),calc(var(--page-w)_*_0.55))]" : "lg:grid-cols-12"}`}>
            {/* Left: Board & Evaluation Bar. In Review the board column hugs the board (the panel takes the rest), so a height-limited board leaves no gap. */}
            <div className={`${mode === "analysis" ? REVIEW_BOARD_STICKY : "lg:col-span-7 "} flex flex-col items-center`}>
              {/* Active Opening Banner: fixed-height slot, always rendered so the board never shifts
                  when the name appears, changes, or disappears (undo, lazy ECO table load). */}
              <div
                aria-live="polite"
                className={`w-full max-w-[var(--board-size)] mb-2 h-8 flex items-center gap-2 px-3 rounded-lg border text-xs font-medium shadow-sm ${
                  detectedOpeningName
                    ? "bg-[#141620] border-[#242836] text-slate-300"
                    : "bg-transparent border-transparent text-transparent"
                }`}
              >
                {detectedOpeningName && (
                  <>
                    <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{detectedOpeningName}</span>
                  </>
                )}
              </div>

              <BoardClock position="top" {...boardClockProps} />
              <div className="flex gap-2.5 md:gap-3 w-full justify-center">
                {/* Real-time Vertical Evaluation Bar */}
                {showEvalBar && !(inReview && helpLocked) && !mistakeBoard && (
                  <EvaluationBar
                    score={barEval.score}
                    mate={barEval.mate}
                    live={inReview && barEval.source === "live"}
                    isFlipped={isFlipped}
                    isCheckmate={viewGame.isCheckmate()}
                    turn={viewGame.turn()}
                  />
                )}

                {/* Primary Interactive Board */}
                <Chessboard
                  game={viewGame}
                  onMove={mistakeBoard ? (mv) => mistakeMoveRef.current?.(mv) : makeMove}
                  isFlipped={isFlipped}
                  theme={theme}
                  lastMove={viewLastMove}
                  interactive={mistakeBoard ? mistakeBoard.interactive : !inReview && !gameOverReason && (mode === "pass-play" || game.turn() === playerColor)}
                  customSquareStyles={mistakeBoard?.styles}
                />
              </div>

              <BoardClock position="bottom" {...boardClockProps} />

              {/* Material / captured pieces */}
              <MaterialBar game={viewGame} isFlipped={isFlipped} className="mt-2 w-full max-w-[var(--board-size)]" />

              {/* Status Bar */}
              <div className="mt-2 w-full max-w-[var(--board-size)] flex items-center justify-between text-xs text-slate-400 bg-[#11131a] px-4 py-2 rounded-lg border border-[#232733]">
                <div className="flex items-center gap-2 font-medium">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      viewGame.turn() === "w" ? "bg-white ring-1 ring-slate-400" : "bg-slate-700 ring-1 ring-slate-600"
                    }`}
                  />
                  <span>
                    {viewStatus.turnText}
                    {viewStatus.checkText}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showEvalBar}
                    onClick={toggleEvalBar}
                    className="flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-white cursor-pointer transition rounded focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    <span>Eval bar</span>
                    <span
                      aria-hidden="true"
                      className={`relative inline-block w-7 h-4 rounded-full transition-colors ${showEvalBar ? "bg-emerald-500" : "bg-slate-600"}`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${showEvalBar ? "translate-x-3" : ""}`}
                      />
                    </span>
                  </button>
                  <span className="font-mono text-slate-400 text-[11px]">
                    {viewStatus.moveText}
                  </span>
                </div>
              </div>

              {mode === "analysis" && storedGameId && storedResult && (
                <p role="status" className="mt-2 w-full max-w-[var(--board-size)] text-xs text-slate-300 text-center">
                  {storedResult}
                </p>
              )}

              {/* Game concluded: docked under the board's status bar (never over the player bar) */}
              {showGameOverBanner && (
                <div role="status" className="relative mt-2 w-full max-w-[var(--board-size)] bg-[#151822] border border-[#2b3142] p-3 pr-10 rounded-xl shadow-lg flex flex-col gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#212634] border border-[#30384c] flex items-center justify-center">
                      <Flag className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div>
                      <h4 className="text-white font-bold text-sm tracking-wide">GAME CONCLUDED</h4>
                      <p className="text-xs text-slate-300">{gameOverReason}</p>
                      {/* Reserved line: never shifts the buttons below when the save lands. */}
                      <p className="text-[11px] text-emerald-300 min-h-4" aria-live="polite">{savedThisGame ? "Saved to My games. Review it later." : "\u00A0"}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss"
                    title="Dismiss"
                    onClick={() => setDismissedBannerFor(gameOverReason)}
                    className="absolute top-2 right-2 p-1 rounded text-slate-400 hover:text-white hover:bg-[#222736] cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setIsNewGameModalOpen(true)}
                      className="px-3 py-1.5 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#30384c] transition shadow cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                      New Game
                    </button>
                    <button
                      onClick={handleRunAnalysis}
                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg shadow border border-emerald-500/50 transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <BarChart2 className="w-3.5 h-3.5" />
                      Run Game Review
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Controls, Move History, or Analysis Report */}
            <div className={`${mode === "analysis" ? "min-w-0 " : "lg:col-span-5 "}flex flex-col gap-4`}>
              {mode === "analysis" && analysisReport ? (
                <AnalysisPanel
                  report={analysisReport}
                  timeClass={storedGameId ? reviewTimeClass : null}
                  ratingOffset={storedGameId ? reviewOffset : null}
                  selectedPly={analysisPly}
                  onSelectPly={selectReviewPly}
                  onRetryBlunder={handleRetryBlunder}
                  retrySide={retrySide({ liveMode, storedGameId, playerColor })}
                  currentFen={viewGame.fen()}
                  pgn={game.pgn() || moves.map((m) => m.san).join(" ")}
                  onLoadPgn={(pgn) => confirmReplacingLiveGame(() => void handleLoadPgn(pgn))}
                  onAddToTrainingPlan={storedGameId ? undefined : handleAddToTrainingPlan}
                  onOpenCoach={openCoach}
                  onPreviewEngineMove={handlePreviewEngineMove}
                  engineHelpLocked={helpLocked}
                  clockUser={{ side: retrySide({ liveMode, storedGameId, playerColor }), initialSeconds: storedGameId ? reviewInitialSeconds : null }}
                  coachTab={coachInTab ? { active: reviewTab, onChange: setReviewTab } : undefined}
                  onCoachSlot={setCoachSlot}
                  noteGameId={storedGameId}
                  reviewMistakes={{ game: reviewGame, onBoard: handleMistakeBoard, moveRef: mistakeMoveRef, onOpenMyMistakes: openMyMistakes }}
                />
              ) : (
                <>
                  <GameControls
                    whiteTime={whiteTime}
                    blackTime={blackTime}
                    turn={game.turn()}
                    isClockActive={isClockActive}
                    bot={mode === "vs-computer" ? bot : null}
                    playerColor={playerColor}
                    passPlay={mode === "pass-play"}
                    untimed={timeControl.category === "unlimited"}
                    isMuted={isMuted}
                    onToggleMute={() => {
                      const muted = soundManager.toggleMute();
                      setIsMuted(muted);
                    }}
                    onFlipBoard={() => setIsFlipped((f) => !f)}
                    onResign={() => {
                      const pp = mode === "pass-play";
                      setGameOverReason(resignBanner(resigningSide(mode, game.turn(), playerColor), pp));
                      soundManager.playBlunder();
                    }}
                    onDraw={() => {
                      setGameOverReason("Game concluded by mutual draw.");
                    }}
                    onTakeback={handleTakeback}
                    onNewGame={() => setIsNewGameModalOpen(true)}
                    onAnalyzeGame={() => {
                      if (guardLeave("analysis", "review-button")) handleRunAnalysis();
                    }}
                    canTakeback={moves.length > 0 && canTakeBack(game)}
                    isGameOver={!!gameOverReason}
                  />

                  {/* Move History */}
                  <div className="bg-[#161821] p-3 rounded-xl border border-[#2d3342] shadow-xl">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                        Score Sheet Notation
                      </h4>
                      <span className="text-[11px] text-slate-500 font-mono">
                        {moves.length} plies
                      </span>
                    </div>
                    <MoveHistory
                      moves={moves}
                      currentPly={currentPly}
                      onSelectPly={handleSelectPly}
                      hideGrades={helpLocked}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </main>

      {/* New Game Setup Modal */}
      <NewGameModal
        isOpen={isNewGameModalOpen}
        onClose={() => setIsNewGameModalOpen(false)}
        onStartGame={(config) => {
          // A Pass & Play game replaces a running engine game: ask first, like opening a stored game.
          if (config.mode === "pass-play" && liveMode === "vs-computer") confirmReplacingLiveGame(() => handleStartGame(config));
          else handleStartGame(config);
        }}
        initialMode={newGameInitialMode(mode, liveMode)}
      />

      {pendingLeave && (
        <LeaveGameDialog
          message={leaveWarningMessage(pendingLeave.next, timedGameLive)}
          onStay={() => setPendingLeave(null)}
          onLeave={() => {
            const { next, via, then } = pendingLeave;
            setPendingLeave(null);
            if (via === "return" && then) then();
            else if (via === "review-button") handleRunAnalysis();
            else selectTab(next);
          }}
        />
      )}

      {pendingReplace && (
        <LeaveGameDialog
          title={pendingReplace.title ?? "Replace your game?"}
          message={pendingReplace.message ?? REPLACE_GAME_MESSAGE}
          stayLabel="Cancel"
          leaveLabel={pendingReplace.confirmLabel ?? "Replace"}
          onStay={() => setPendingReplace(null)}
          onLeave={() => {
            const { run } = pendingReplace;
            setPendingReplace(null);
            run();
          }}
        />
      )}

      </div>

      {/* AI Coach Drawer */}
      <AiCoachDrawer
        isOpen={coachOpen}
        locked={helpLocked}
        prepare={() => ensurePlayerProfile(() => gameStore.all().then(statsGamesFromPref), () => ({ repertoire: loadRepertoire(), planFocus: planFocusLines(), weeklyGoal: currentPlanGoal() }))}
        onClose={closeCoach}
        placement={coachInTab ? "tab" : "drawer"}
        slot={coachInTab ? coachSlot : null}
        reviewNav={
          mode === "analysis" && analysisReport
            ? {
                ply: analysisPly,
                total: analysisReport.moves.length,
                onFirst: () => selectReviewPly(1),
                onPrev: () => analysisPly > 1 && selectReviewPly(analysisPly - 1),
                onNext: () => analysisPly < analysisReport.moves.length && selectReviewPly(analysisPly + 1),
                onLast: () => selectReviewPly(analysisReport.moves.length),
              }
            : undefined
        }
        getBoard={() =>
          selectCoachContext(mode, {
            live: snapshotOf(game),
            review: snapshotOf(viewGame),
            reviewPreview: inReview && !!reviewView?.preview,
            isFlipped,
            gameOver: !!gameOverReason,
            published: coachBoards.snapshot(),
            openingFor: (sans) => {
              const o = detectOpening(sans);
              return o ? `${o.eco} ${o.name}` : undefined;
            },
          })
        }
        getExtras={() => {
          // Review details only while Game Review shows exactly the position after the viewed ply.
          const m = mode === "analysis" && analysisReport ? analysisReport.moves[analysisPly - 1] : undefined;
          const showing = m && viewGame.fen() === m.fenAfter;
          // While a live game is in progress grades and engine data stay out of the coach's context.
          const open = showing && !helpLocked && !mistakeBoard;
          // The student's side is known for stored games and engine games (live or reviewed), not pasted or pass-and-play games.
          const studentColor =
            mode === "vs-computer" || (mode === "analysis" && (storedGameId || liveMode === "vs-computer")) ? playerColor : undefined;
          const opponentColor = studentColor === "w" ? "b" : "w";
          const opponent = storedGameId && storedPlayers ? storedPlayers[opponentColor] : liveMode === "vs-computer" ? { name: bot.name, rating: null } : null;
          // The whole-game summary carries grades and engine data, so it needs a finished review and unlocked help.
          const gameSummary =
            mode === "analysis" && analysisReport && !helpLocked && !mistakeBoard
              ? summarizeGameForCoach({
                  report: analysisReport,
                  initialSeconds: storedGameId ? reviewInitialSeconds : null,
                  gameId: storedGameId,
                  confirmed: confirmLog.snapshot(),
                  studentColor,
                  opponent,
                  resultText: storedGameId ? storedResult : gameOverReason,
                  openingName: (() => {
                    const o = detectOpening(analysisReport.moves.map((x) => x.san));
                    return o ? `${o.eco} ${o.name}` : null;
                  })(),
                })
              : undefined;
          const cachedProfile = getCachedPlayerProfile();
          // The cached text may predate the latest Plan; restate its priorities from the current one.
          const profileText = cachedProfile ? formatPlayerProfile({ ...cachedProfile.profile, planFocus: planFocusLines() }) : "";
          return {
            studentColor,
            playerProfile: profileText || undefined,
            playerRating: ratingForTimeClass(cachedProfile?.profile ?? null, storedGameId ? reviewTimeClass : null),
            gameSummary,
            moveNumber: m ? m.moveNumber : undefined,
            reviewSan: showing ? m.san : undefined,
            playedMove: open ? { san: m.san, grade: displayGrade(m), eval: m.evalAfter, explanation: m.explanation, color: m.color } : undefined,
            engineMove: open ? { san: m.bestMoveSan, eval: m.evalBefore } : undefined,
            moveNote: showing && !helpLocked ? coachNoteLine(moveNotes.peek(noteKey({ gameId: storedGameId, ply: m.ply, fen: m.fenBefore, san: m.san }))) ?? undefined : undefined,
            weaknesses: planFocusLines(),
            // Published by the Engine match tab only after the guess is in.
            engineMatch: mode === "engine-match" ? engineMatchRounds.current() ?? undefined : undefined,
            evalGuess: mode === "engine-match" ? evalGuessRounds.current() ?? undefined : undefined,
          };
        }}
      />
    </div>
  );
}

export default App;
