import { logPractice } from "../services/practiceLog";
import React, { useState, useEffect, useRef } from "react";
import { Chess, type Square } from "chess.js";
import confetti from "canvas-confetti";
import { Chessboard } from "./Chessboard";
import { puzzleService, ENRICHED_PUZZLE_DATABASE, formatSuccessRate, puzzleDisplayDescription, puzzleGameLabel, type PuzzleStats, type PuzzleSource } from "../services/puzzleService";
import { hintHighlights, hintMoveFor, nextHintTier, solveCountsForRating, type HintTier } from "../services/puzzleHints";
import { puzzleCoachLabel, puzzleThemeLabel, puzzleTitleLabel, puzzleDescriptionLabel } from "../services/puzzleReveal";
import { describeRefutation } from "../services/puzzleFeedback";
import { stockfishService } from "../engine/stockfishService";
import { PUZZLE_THEMES } from "../data/puzzleThemes";
import { soundManager } from "../audio/soundManager";
import { coachBoards } from "../services/coachContext";
import type { TacticalPuzzle, BoardTheme } from "../types/chess";
import {
  ChevronRight,
  RotateCcw,
  CheckCircle,
  Info,
  HelpCircle,
  Target,
  Sparkles,
  Flame,
  Award,
  ExternalLink,
  BookOpen,
  Filter,
  Wand2,
} from "lucide-react";

interface PuzzlesViewProps {
  theme: BoardTheme;
}

type PuzzleMode = "daily" | "ranked" | "themes";


export const PuzzlesView: React.FC<PuzzlesViewProps> = ({ theme }) => {
  const [mode, setMode] = useState<PuzzleMode>("daily");
  const [selectedTheme, setSelectedTheme] = useState<string>("All Themes");
  const [difficultyTier, setDifficultyTier] = useState<"novice" | "intermediate" | "advanced" | "master" | "all">("all");

  const [puzzleSource, setPuzzleSource] = useState<PuzzleSource | null>(null);
  const [isLoadingNext, setIsLoadingNext] = useState(false);
  const requestId = useRef(0);
  const [currentPuzzle, setCurrentPuzzle] = useState<TacticalPuzzle | null>(null);
  const [game, setGame] = useState<Chess>(new Chess());
  const [moveStep, setMoveStep] = useState(0);
  const [isSolved, setIsSolved] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  // Tiered hint: 1 piece, 2 target square, 3 the move. Resets after each correct move; hintUsed sticks for the puzzle.
  const [hintTier, setHintTier] = useState<HintTier>(0);
  const [hintUsed, setHintUsed] = useState(false);
  // What the wrong move allowed. `game` is the position after the wrong move plus Stockfish's reply; the
  // puzzle's own `game` state is left untouched so retry and "Solve for me" start from the right position.
  const [refutation, setRefutation] = useState<{
    wrongSan: string;
    status: "checking" | "done" | "unavailable";
    replySan?: string;
    game?: Chess;
    move?: { from: string; to: string };
  } | null>(null);
  const failToken = useRef(0);
  // True once the user asked for the solution. No rating change is recorded.
  const [isRevealed, setIsRevealed] = useState(false);
  const timers = useRef<number[]>([]);
  // Practice log: when the current puzzle appeared, and whether its attempt was already logged (once per try).
  const shownAtRef = useRef(Date.now());
  const attemptLoggedRef = useRef(false);
  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(() => clearTimers, []);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [isLoadingDaily, setIsLoadingDaily] = useState(false);
  const [stats, setStats] = useState<PuzzleStats>(() => puzzleService.getStats());

  // Tell the AI Coach which position this tab is showing (cleared when the tab unmounts).
  const coachFen = game.fen();
  const coachFlipped = currentPuzzle?.turn === "b";
  // Solution-revealing themes (mate patterns, tactic names) stay hidden until the puzzle is solved or revealed.
  // The Themes filter the user picked is already known to them, so it is not a spoiler.
  const themeRevealed = isSolved || isRevealed;
  const chosenTheme = mode === "themes" ? selectedTheme : undefined;
  const coachLabel = currentPuzzle ? puzzleCoachLabel(currentPuzzle, themeRevealed, chosenTheme) : undefined;
  useEffect(
    () => (currentPuzzle ? coachBoards.publish("puzzles", { fen: coachFen, movesSan: [], orientation: coachFlipped ? "b" : "w", label: coachLabel, threadId: currentPuzzle.id, answered: themeRevealed }) : undefined),
    [currentPuzzle, coachFen, coachFlipped, coachLabel, themeRevealed]
  );

  const setupBoard = (puz: TacticalPuzzle) => {
    const newGame = new Chess();
    try {
      newGame.load(puz.fen);
    } catch {
      console.warn("Invalid puzzle FEN:", puz.fen);
    }
    shownAtRef.current = Date.now();
    attemptLoggedRef.current = false;
    setGame(newGame);
    setCurrentPuzzle(puz);
    setMoveStep(0);
    setIsSolved(false);
    setIsFailed(false);
    setHintTier(0);
    setHintUsed(false);
    setRefutation(null);
    failToken.current++;
    setIsRevealed(false);
    clearTimers();
    setLastMove(null);
  };

  /** Fetch the next puzzle for the current filters (live from Lichess, else the offline bank). */
  const loadNext = async () => {
    const id = ++requestId.current;
    setIsLoadingNext(true);
    const { puzzle, source } = await puzzleService.getNextPuzzle({
      tier: mode === "ranked" ? difficultyTier : "all",
      theme: mode === "themes" ? selectedTheme : "All Themes",
    });
    if (id !== requestId.current) return; // a newer request superseded this one
    setPuzzleSource(source);
    setupBoard(puzzle);
    setIsLoadingNext(false);
  };

  // Load a puzzle whenever the mode or its filters change
  useEffect(() => {
    let isCancelled = false;

    async function loadForMode() {
      if (mode === "daily") {
        const id = ++requestId.current;
        setIsLoadingNext(false);
        setIsLoadingDaily(true);
        const daily = await puzzleService.fetchDailyPuzzle();
        if (!isCancelled && id === requestId.current && daily) {
          setPuzzleSource(daily === ENRICHED_PUZZLE_DATABASE[0] ? "offline" : "live");
          setupBoard(daily);
        }
        setIsLoadingDaily(false);
      } else {
        await loadNext();
      }
    }

    loadForMode();
    return () => {
      isCancelled = true;
      requestId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, difficultyTier, selectedTheme]);

  /** Ask Stockfish (shared singleton, high priority, no fallback engine) for the opponent's best reply to a wrong move. */
  const showRefutation = async (afterWrong: Chess, wrongSan: string) => {
    const token = ++failToken.current;
    setRefutation({ wrongSan, status: "checking" });
    const res = await stockfishService.analyze(afterWrong.fen(), { depth: 12 }, { priority: "high", key: "puzzle-refute" }).catch(() => null);
    if (token !== failToken.current) return; // reset, next puzzle or solution reveal superseded this
    if (!res || res.source !== "stockfish" || !res.bestMoveUci) {
      setRefutation({ wrongSan, status: "unavailable" });
      return;
    }
    try {
      const g = new Chess(afterWrong.fen());
      const reply = g.move({
        from: res.bestMoveUci.slice(0, 2) as Square,
        to: res.bestMoveUci.slice(2, 4) as Square,
        promotion: res.bestMoveUci[4],
      });
      setRefutation({ wrongSan, status: "done", replySan: reply.san, game: g, move: { from: reply.from, to: reply.to } });
    } catch {
      setRefutation({ wrongSan, status: "unavailable" });
    }
  };

  /** Practice log only: the first outcome of each try. hintsUsed is 0 or 1 (the view tracks whether any hint was used). */
  const logAttempt = (puzzle: TacticalPuzzle, correct: boolean) => {
    if (attemptLoggedRef.current) return;
    attemptLoggedRef.current = true;
    logPractice("puzzle_attempt", {
      puzzleId: puzzle.id,
      correct,
      hintsUsed: hintUsed ? 1 : 0,
      ms: Date.now() - shownAtRef.current,
      theme: puzzle.theme,
      rating: puzzle.rating,
    });
  };

  const handlePlayerMove = ({ from, to, promotion }: { from: string; to: string; promotion?: string }) => {
    if (!currentPuzzle || isSolved || isFailed || isRevealed) return;

    const gameCopy = new Chess(game.fen());
    let moveObj = null;
    try {
      moveObj = gameCopy.move({
        from: from as Square,
        to: to as Square,
        promotion: (promotion || "q") as "q" | "r" | "b" | "n",
      });
    } catch {
      return;
    }

    if (!moveObj) return;

    const expectedMoveSan = currentPuzzle.moves[moveStep];

    // Any checkmating move is as good as the listed one (puzzles often have several mates).
    const isExpected =
      moveObj.san === expectedMoveSan || (expectedMoveSan.endsWith("#") && moveObj.san.endsWith("#"));

    if (isExpected) {
      if (moveObj.captured) soundManager.playCapture();
      else soundManager.playMove();

      setGame(gameCopy);
      setLastMove({ from, to });

      const nextStep = moveStep + 1;
      setMoveStep(nextStep);
      setHintTier(0);

      // Check if puzzle is completed
      if (nextStep >= currentPuzzle.moves.length) {
        setIsSolved(true);
        logAttempt(currentPuzzle, true);
        soundManager.playSuccess();
        // A solve that used a hint is practice: no rating or streak change (same rule as "Solve for me").
        // The Lichess Daily is never rated (third argument), whether or not a hint was used.
        if (solveCountsForRating(hintUsed)) setStats(puzzleService.recordResult(currentPuzzle.id, true, mode !== "daily"));

        confetti({
          particleCount: 70,
          spread: 70,
          origin: { y: 0.6 },
        });
      } else {
        // Automatic opponent counter-move
        timers.current.push(window.setTimeout(() => {
          const opponentMoveSan = currentPuzzle.moves[nextStep];
          const oppGame = new Chess(gameCopy.fen());
          try {
            const oppMove = oppGame.move(opponentMoveSan);
            if (oppMove) {
              if (oppMove.captured) soundManager.playCapture();
              else soundManager.playMove();

              setGame(oppGame);
              setLastMove({ from: oppMove.from, to: oppMove.to });
              setMoveStep(nextStep + 1);
            }
          } catch {}
        }, 400));
      }
    } else {
      soundManager.playBlunder();
      setIsFailed(true);
      logAttempt(currentPuzzle, false);
      const updatedStats = puzzleService.recordResult(currentPuzzle.id, false, mode !== "daily");
      setStats(updatedStats);
      void showRefutation(gameCopy, moveObj.san);
    }
  };

  /** Plays out the rest of the solution on the board. Not counted as a solve and doesn't change the rating. */
  const handleSolveForMe = () => {
    if (!currentPuzzle || isSolved || isRevealed) return;
    clearTimers();
    logAttempt(currentPuzzle, false);
    setIsRevealed(true);
    setIsFailed(false);
    setHintTier(0);
    setRefutation(null);
    failToken.current++;

    const g = new Chess(game.fen());
    const startStep = moveStep;
    currentPuzzle.moves.slice(startStep).forEach((san, i) => {
      timers.current.push(
        window.setTimeout(() => {
          let m;
          try {
            m = g.move(san);
          } catch {
            return;
          }
          if (!m) return;
          if (m.captured) soundManager.playCapture();
          else soundManager.playMove();
          setGame(new Chess(g.fen()));
          setLastMove({ from: m.from, to: m.to });
          setMoveStep(startStep + i + 1);
        }, 350 + i * 800),
      );
    });
  };

  const handleNextPuzzle = () => {
    if (isLoadingNext) return;
    clearTimers();
    void loadNext();
  };

  const handleRetry = () => {
    if (currentPuzzle) setupBoard(currentPuzzle);
  };

  const hintMove = currentPuzzle ? hintMoveFor(game.fen(), currentPuzzle.moves[moveStep]) : null;
  const hintSquares = hintHighlights(hintMove, hintTier);
  const hintStyles: Record<string, string> = {};
  if (hintSquares.from) hintStyles[hintSquares.from] = "ring-4 ring-inset ring-amber-400 bg-amber-400/40";
  if (hintSquares.to) hintStyles[hintSquares.to] = "ring-4 ring-inset ring-sky-400 bg-sky-400/40";

  // After a hint highlights a square, bring the board into view if the page was scrolled away (no-op when visible).
  const boardColRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hintTier === 0) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    boardColRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [hintTier]);

  const handleHint = () => {
    setHintUsed(true);
    setHintTier((t) => nextHintTier(t));
  };

  if (!currentPuzzle) {
    return (
      <div className="flex items-center justify-center p-12 text-slate-400 text-xs">
        Loading tactical exercises...
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full max-w-6xl mx-auto items-start overflow-x-clip">
      {/* Chessboard Column */}
      <div ref={boardColRef} className="lg:col-span-7 flex flex-col items-center">
        <Chessboard
          game={refutation?.game ?? game}
          onMove={handlePlayerMove}
          isFlipped={currentPuzzle.turn === "b"}
          theme={theme}
          lastMove={refutation?.move ?? lastMove}
          interactive={!isSolved && !isRevealed}
          customSquareStyles={hintStyles}
        />
      </div>

      {/* Puzzle Controls & Stats Column */}
      <div className="lg:col-span-5 flex flex-col gap-3.5">
        {/* Mode Selector Tabs */}
        <div className="bg-[#151822] p-1.5 rounded-xl border border-[#2b3142] flex items-center justify-between text-xs">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setMode("daily")}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                mode === "daily"
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-[#1d2230]"
              }`}
            >
              <Sparkles className={`w-3.5 h-3.5 ${isLoadingDaily && mode === "daily" ? "animate-spin" : ""}`} />
              <span>{isLoadingDaily && mode === "daily" ? "Loading Daily..." : "Lichess Daily"}</span>
            </button>
            <button
              onClick={() => setMode("ranked")}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                mode === "ranked"
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-[#1d2230]"
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Ranked Lab</span>
            </button>
            <button
              onClick={() => setMode("themes")}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                mode === "themes"
                  ? "bg-emerald-700 text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-[#1d2230]"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Themes</span>
            </button>
          </div>

          <div className="flex items-center gap-2 pr-2 font-mono text-[11px] text-slate-400">
            <div className="flex items-center gap-1 text-amber-400 font-bold" title="Current Solve Streak">
              <Flame className="w-3.5 h-3.5" />
              <span>{stats.currentStreak}</span>
            </div>
            <span className="text-slate-600">•</span>
            <span className="text-emerald-400 font-bold" title="Puzzle Elo Rating">
              {stats.rating} Elo
            </span>
          </div>
        </div>

        {/* Sub-Filters for Ranked & Themes */}
        {mode === "ranked" && (
          <div className="flex items-center gap-1.5 bg-[#12141c] p-2 rounded-xl border border-[#262c3d] text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400 ml-1" />
            <span className="text-slate-400 text-[11px]">Tier:</span>
            {(["all", "novice", "intermediate", "advanced", "master"] as const).map((tier) => (
              <button
                key={tier}
                onClick={() => setDifficultyTier(tier)}
                className={`px-2 py-1 rounded text-[11px] capitalize font-mono transition cursor-pointer ${
                  difficultyTier === tier
                    ? "bg-[#252c3f] text-emerald-300 font-bold border border-emerald-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tier === "all" ? "All" : tier === "novice" ? "~1000" : tier === "intermediate" ? "~1400" : tier === "advanced" ? "~1700" : "2000+"}
              </button>
            ))}
          </div>
        )}

        {mode === "themes" && (
          <div className="flex flex-wrap items-center gap-1 bg-[#12141c] p-2 rounded-xl border border-[#262c3d] text-xs max-h-24 overflow-y-auto">
            {PUZZLE_THEMES.map((th) => (
              <button
                key={th}
                onClick={() => setSelectedTheme(th)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
                  selectedTheme === th
                    ? "bg-emerald-800 text-white font-bold"
                    : "bg-[#181c28] text-slate-400 hover:text-slate-200 border border-[#272e40]"
                }`}
              >
                {th}
              </button>
            ))}
          </div>
        )}

        {/* Main Exercise Card */}
        <div className="bg-[#161821] p-4 rounded-xl border border-[#2d3342] shadow-xl">
          {/* Header & Match Context */}
          <div className="flex items-center justify-between border-b border-[#262a36] pb-3 mb-3">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-400" />
              <h3 className="font-bold text-white text-xs uppercase tracking-wide">
                {mode === "daily" ? "Official Lichess Daily Challenge" : "Tactical Combination"}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-emerald-400 bg-[#10121a] px-2 py-0.5 rounded border border-[#2a3244]">
                Est. {currentPuzzle.rating} Elo
              </span>
              {mode === "daily" && (
                <span className="text-[10px] font-mono text-slate-400" title="The Lichess Daily never changes your training rating">
                  Daily puzzle: unrated
                </span>
              )}
            </div>
          </div>

          {/* Real Game Attribution */}
          {currentPuzzle.gameDetails && (
            <div className="bg-[#11131c] border border-emerald-900/30 p-2.5 rounded-lg mb-3 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[10px] uppercase font-mono bg-emerald-950 text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-500/40 font-semibold">
                  {puzzleGameLabel(currentPuzzle.gameDetails)}
                </span>
                <span className="text-slate-300 font-medium">
                  {currentPuzzle.gameDetails.white.name} ({currentPuzzle.gameDetails.white.rating}) vs{" "}
                  {currentPuzzle.gameDetails.black.name} ({currentPuzzle.gameDetails.black.rating})
                </span>
              </div>
              {currentPuzzle.sourceUrl && (
                <a
                  href={currentPuzzle.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:text-emerald-300 p-1 rounded hover:bg-[#1a2030] transition"
                  title="View original match on Lichess"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          )}

          {/* Specification Box */}
          <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733] mb-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-mono font-medium text-slate-300 bg-[#222736] px-2 py-0.5 rounded border border-[#333a4d]">
                {puzzleThemeLabel(currentPuzzle, themeRevealed, chosenTheme)}
              </span>
              <span className="text-xs text-slate-300 font-semibold">
                {currentPuzzle.turn === "w" ? "White to move" : "Black to move"}{" "}
                <span className="ml-2 font-mono text-[10px] text-slate-500" title="Where this puzzle came from">
                  {currentPuzzle.rating} · {puzzleSource === "live" ? "Lichess live" : "offline bank"}
                </span>
              </span>
            </div>
            <h4 className="text-white font-semibold text-xs mb-1">{puzzleTitleLabel(currentPuzzle, themeRevealed, chosenTheme)}</h4>
            <p className="text-xs text-slate-300 leading-relaxed">{puzzleDescriptionLabel(currentPuzzle, puzzleDisplayDescription(currentPuzzle), themeRevealed, chosenTheme)}</p>
          </div>

          {/* Solution Status */}
          {isSolved && (
            <div className="bg-emerald-950/50 border border-emerald-500/60 p-3 rounded-lg flex items-start gap-2.5 mb-3 animate-in fade-in">
              <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-emerald-300 font-semibold text-xs">
                  {hintUsed
                    ? mode === "daily" ? "Solved with a hint (daily puzzle: unrated)" : "Solved with a hint (no rating change)"
                    : `Continuation Verified! ${mode === "daily" ? "(daily puzzle: unrated)" : "(+12 Elo)"}`}
                </div>
                <p className="text-[11px] text-emerald-400/80 mt-0.5">
                  Best line found. Calculation accuracy confirmed.
                </p>
              </div>
            </div>
          )}

          {isRevealed && (
            <div className="bg-[#11131a] border border-[#2f3547] p-3 rounded-lg flex items-start gap-2.5 mb-3 animate-in fade-in">
              <Wand2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-slate-200 font-semibold text-xs">Solution shown (no rating change)</div>
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono">{currentPuzzle.moves.join(" ")}</p>
              </div>
            </div>
          )}

          {isFailed && (
            <div className="bg-red-950/40 border border-red-500/50 p-3 rounded-lg flex items-start gap-2.5 mb-3 animate-in fade-in">
              <Info className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-red-300 font-semibold text-xs">
                  {refutation ? `${refutation.wrongSan} is not the solution` : "Not the solution"}{" "}
                  {mode === "daily" ? "(daily puzzle: unrated)" : "(-8 Elo)"}
                </div>
                <p className="text-[11px] text-red-400/80 mt-0.5">
                  {refutation?.status === "done" && refutation.replySan
                    ? describeRefutation(refutation.wrongSan, refutation.replySan)
                    : refutation?.status === "unavailable"
                      ? "Stockfish isn't available, so the opponent's reply can't be shown."
                      : "Checking the opponent's best reply with Stockfish…"}{" "}
                  Reset to try again, or use Solve for me to see the correct move.
                </p>
              </div>
            </div>
          )}

          {/* Analytical Coach Hint */}
          {hintTier > 0 && !isSolved && !isRevealed && (
            <div className="bg-[#11131a] border border-[#2f3547] p-3 rounded-lg text-xs text-slate-300 mb-3 flex items-start gap-2 animate-in fade-in">
              <HelpCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block mb-0.5">Hint {hintTier} of 3 (no rating change if you solve it)</strong>
                {!hintMove
                  ? "No hint available for this position."
                  : hintTier === 1
                    ? "Move the highlighted piece."
                    : hintTier === 2
                      ? "Move the piece to the highlighted square."
                      : `Play ${hintMove.san}.`}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            {!isSolved && !isRevealed && (
              <button
                onClick={handleSolveForMe}
                title="Play out the solution for me (no rating change)"
                className="flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-0 py-1.5 px-3 bg-[#222736] hover:bg-[#2c3245] text-slate-300 hover:text-white text-xs font-medium rounded-lg border border-[#333a4d] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Solve for me</span>
              </button>
            )}

            {hintTier < 3 && !isSolved && !isRevealed && (
              <button
                onClick={handleHint}
                className="flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-0 py-1.5 px-3 bg-[#222736] hover:bg-[#2c3245] text-slate-300 hover:text-white text-xs font-medium rounded-lg border border-[#333a4d] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                <span>{hintTier === 0 ? "Show Hint" : "Next Hint"}</span>
              </button>
            )}

            {(isSolved || isFailed || isRevealed) && (
              <button
                onClick={handleRetry}
                className="flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-0 py-1.5 px-3 bg-[#222736] hover:bg-[#2c3245] text-slate-300 hover:text-white text-xs font-medium rounded-lg border border-[#333a4d] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}

            <button
              onClick={handleNextPuzzle}
              disabled={isLoadingNext}
              className="flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-0 py-1.5 px-3 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 disabled:cursor-wait text-white text-xs font-semibold rounded-lg shadow flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span>{isLoadingNext ? "Loading…" : "Next Puzzle"}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Puzzle Statistics Card */}
        <div className="bg-[#161821] p-3.5 rounded-xl border border-[#2d3342] shadow-xl text-xs">
          <div className="flex items-center justify-between text-slate-400 mb-2 font-mono text-[11px]">
            <span>TACTICAL MASTERY METRICS</span>
            <span className="text-slate-300 font-bold">{stats.solvedCount} Solved</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-[#10121a] p-2 rounded-lg border border-[#222736]">
              <span className="text-[10px] text-slate-500 uppercase block">Solve Streak</span>
              <span className="font-mono text-xs font-bold text-amber-400">{stats.currentStreak}</span>
            </div>
            <div className="bg-[#10121a] p-2 rounded-lg border border-[#222736]">
              <span className="text-[10px] text-slate-500 uppercase block">Best Streak</span>
              <span className="font-mono text-xs font-bold text-emerald-400">{stats.bestStreak}</span>
            </div>
            <div className="bg-[#10121a] p-2 rounded-lg border border-[#222736]">
              <span className="text-[10px] text-slate-500 uppercase block">Success Rate</span>
              <span className="font-mono text-xs font-bold text-white">
                {formatSuccessRate(stats)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
