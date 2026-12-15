import { peekOpenRecorder } from "../services/lineRecorderPrefs";
import { peekOpenTheoryBuilder } from "../services/theoryBuilderPrefs";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "./Chessboard";
import { OPENINGS_DATABASE, detectOpening, findCuratedByFen } from "../data/openings";
import { useEcoTableReady } from "../data/useEcoTableReady";
import { loadOpeningSearchIndex, searchOpenings, type OpeningSearchRow } from "../data/openingSearch";
import { playOnCopy, takeBack } from "../engine/takeback";
import { stockfishService } from "../engine/stockfishService";
import { soundManager } from "../audio/soundManager";
import { queryLiveOpening, type BookResult, type BookDatabase } from "../services/cloudOpeningService";
import { queryTablebase, countPiecesOnBoard, type TablebaseEvaluation } from "../services/tablebaseService";
import { WdlLegend } from "./WdlLegend";
import { MyGamesOpenings } from "./MyGamesOpenings";
import { coachBoards, snapshotOf } from "../services/coachContext";
import type { BoardTheme } from "../types/chess";
import {
  BookOpen,
  Cpu,
  Search,
  RotateCcw,
  GitBranch,
  Globe,
  ChevronLeft,
  Copy,
  Check,
  RotateCw,
  ShieldCheck,
  AlertCircle,
  Loader2,
  UserRound,
} from "lucide-react";

interface OpeningExplorerProps {
  theme: BoardTheme;
  /** Opens the My Improvement tab, where the Accounts panel holds the Lichess token. */
  onOpenAccounts?: () => void;
  /** Open My improvement > Repertoire. */
  onPractiseRepertoire?: () => void;
}

export const OpeningExplorer: React.FC<OpeningExplorerProps> = ({ theme, onOpenAccounts, onPractiseRepertoire }) => {
  const [game, setGame] = useState<Chess>(new Chess());
  // Last encyclopedia entry the user loaded; only used by "Reset Line".
  const [loadedOpening, setLoadedOpening] = useState<{ moves: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  // Full-table search (lazy index chunk): debounced query, load status, retry counter.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  // null = not loaded yet (shown as "Loading" while a query is active).
  const [searchIndex, setSearchIndex] = useState<{
    status: "ready" | "error";
    rows: readonly OpeningSearchRow[];
  } | null>(null);
  const [searchRetry, setSearchRetry] = useState(0);
  const [engineSuggestion, setEngineSuggestion] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [copiedFen, setCopiedFen] = useState(false);

  // Phase 2: Live Cloud Explorer & 7-Piece Tablebase states
  const [activeTab, setActiveTab] = useState<"cloud" | "encyclopedia" | "mine">(() => (peekOpenRecorder() || peekOpenTheoryBuilder() ? "mine" : "cloud"));
  const [myColor, setMyColor] = useState<"w" | "b">("w");
  const [bookDb, setBookDb] = useState<BookDatabase>("masters");
  const [cloudResult, setCloudResult] = useState<{ key: string; data: BookResult } | null>(null);
  const [tablebaseResult, setTablebaseResult] = useState<{ fen: string; data: TablebaseEvaluation | null } | null>(null);

  const currentFen = game.fen();
  // Name comes from the position (ECO table by EPD), never from stale state: null at the
  // start position or when the line has never touched a named position.
  const ecoReady = useEcoTableReady();
  const historyLine = game.history().join(" ");
  const openingMatch = useMemo(() => (ecoReady ? detectOpening(historyLine) : null), [historyLine, ecoReady]);
  const curatedOpening = useMemo(() => findCuratedByFen(currentFen), [currentFen]);
  const wantsTablebase = countPiecesOnBoard(currentFen) <= 7;
  const cloudKey = `${bookDb}|${currentFen}`;
  const cloudBook = cloudResult?.key === cloudKey ? cloudResult.data : null;
  const cloudOpening = cloudBook?.status === "ok" ? cloudBook.data : null;
  const isLoadingCloud = cloudResult?.key !== cloudKey;
  const tablebaseEval = wantsTablebase && tablebaseResult?.fen === currentFen ? tablebaseResult.data : null;
  const isLoadingTablebase = wantsTablebase && tablebaseResult?.fen !== currentFen;

  // Tell the AI Coach which board this tab is showing (cleared when the tab unmounts).
  useEffect(
    () => coachBoards.publish("openings", { ...snapshotOf(game), orientation: isFlipped ? "b" : "w" }),
    [game, currentFen, isFlipped]
  );

  // Sync Live Cloud Book & Tablebase on FEN changes
  useEffect(() => {
    let isCancelled = false;
    if (wantsTablebase) {
      queryTablebase(currentFen).then((tb) => {
        if (!isCancelled) setTablebaseResult({ fen: currentFen, data: tb });
      });
    }
    queryLiveOpening(currentFen, { database: bookDb }).then((cloud) => {
      if (!isCancelled) setCloudResult({ key: `${bookDb}|${currentFen}`, data: cloud });
    });
    return () => {
      isCancelled = true;
    };
  }, [currentFen, wantsTablebase, bookDb]);

  // Debounce the search box; the index chunk is fetched only once something is typed.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 200);
    return () => clearTimeout(t);
  }, [searchQuery]);
  const wantsSearch = debouncedQuery.length > 0;
  useEffect(() => {
    if (!wantsSearch) return;
    let live = true;
    loadOpeningSearchIndex().then(
      (rows) => live && setSearchIndex({ status: "ready", rows }),
      () => live && setSearchIndex({ status: "error", rows: [] })
    );
    return () => {
      live = false;
    };
  }, [wantsSearch, searchRetry]);
  const searchOutcome = useMemo(
    () => (searchIndex?.status === "ready" && wantsSearch ? searchOpenings(searchIndex.rows, debouncedQuery) : null),
    [searchIndex, wantsSearch, debouncedQuery]
  );

  const loadOpening = useCallback((opening: { moves: string }) => {
    const newGame = new Chess();
    const tokens = opening.moves.split(" ").filter(Boolean);
    let lastM = null;
    for (const t of tokens) {
      try {
        lastM = newGame.move(t);
      } catch {}
    }
    setGame(newGame);
    setLoadedOpening(opening);
    setEngineSuggestion(null);
    setLastMove(lastM ? { from: lastM.from, to: lastM.to } : null);
  }, []);

  const applyPlayed = (next: Chess, m: { from: string; to: string; captured?: string }) => {
    if (m.captured) soundManager.playCapture();
    else soundManager.playMove();

    setGame(next);
    setLastMove({ from: m.from, to: m.to });
    setEngineSuggestion(null);
  };

  const handleBoardMove = ({ from, to, promotion }: { from: string; to: string; promotion?: string }) => {
    const played = playOnCopy(game, { from, to, promotion: promotion || "q" });
    if (played) applyPlayed(played.game, played.move);
  };

  const handlePlayContinuation = (san: string) => {
    const played = playOnCopy(game, san);
    if (played) applyPlayed(played.game, played.move);
  };

  const handleUndoMove = () => {
    const newGame = takeBack(game, 1);
    if (!newGame) return;

    const prev = newGame.history({ verbose: true }).at(-1);
    soundManager.playMove();
    setGame(newGame);
    setEngineSuggestion(null);
    setLastMove(prev ? { from: prev.from, to: prev.to } : null);
  };

  const handleLoadLine = (sans: string[]) => {
    const newGame = new Chess();
    let lastM = null;
    for (const san of sans) {
      try {
        lastM = newGame.move(san);
      } catch {
        break;
      }
    }
    setGame(newGame);
    setLastMove(lastM ? { from: lastM.from, to: lastM.to } : null);
    setEngineSuggestion(null);
  };

  const handleMyColorChange = (c: "w" | "b") => {
    setMyColor(c);
    setIsFlipped(c === "b");
  };

  const handleReset = () => {
    if (loadedOpening) loadOpening(loadedOpening);
    else handleResetToStart();
  };

  const handleResetToStart = () => {
    setGame(new Chess());
    setLastMove(null);
    setEngineSuggestion(null);
    setLoadedOpening(null);
  };

  const handleCopyFen = () => {
    navigator.clipboard.writeText(game.fen());
    setCopiedFen(true);
    setTimeout(() => setCopiedFen(false), 2000);
  };

  const handleFindNextMove = async () => {
    const res = await stockfishService.analyze(game.fen(), { depth: 18 }, { priority: "high", key: "explorer" }).catch(() => null);
    if (res?.source === "stockfish" && res.bestMoveSan) {
      setEngineSuggestion(res.bestMoveSan);
      soundManager.playSuccess();
    } else {
      setEngineSuggestion(null);
    }
  };

  const pieceCount = countPiecesOnBoard(game.fen());
  const historyMoves = game.history();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 w-full max-w-6xl mx-auto items-start">
      {/* Left Column: Chessboard & Navigation Toolbar */}
      <div className="lg:col-span-7 flex flex-col items-center">
        <Chessboard
          game={game}
          onMove={handleBoardMove}
          isFlipped={isFlipped}
          theme={theme}
          lastMove={lastMove}
          interactive={true}
        />

        {/* Move History Breadcrumbs */}
        {historyMoves.length > 0 && (
          <div className="mt-2.5 w-full max-w-[var(--board-size)] bg-[#11131a] px-3 py-1.5 rounded-lg border border-[#232733] flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
            <span className="text-slate-400 font-sans text-[11px] shrink-0">Line:</span>
            {historyMoves.map((m, idx) => (
              <span key={idx} className="text-slate-300 shrink-0">
                {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}.` : ""} <strong className="text-white">{m}</strong>
              </span>
            ))}
          </div>
        )}

        {/* Board Utility Toolbar */}
        <div className="mt-2 w-full max-w-[var(--board-size)] flex items-center justify-between text-xs text-slate-400 bg-[#11131a] px-3.5 py-2 rounded-lg border border-[#232733]">
          <div className="flex items-center gap-2">
            <button
              onClick={handleUndoMove}
              disabled={historyMoves.length === 0}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#181c28] hover:bg-[#222736] disabled:opacity-30 text-slate-300 hover:text-white transition cursor-pointer"
              title="Undo last move"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Step Back</span>
            </button>

            <button
              onClick={() => setIsFlipped(!isFlipped)}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#181c28] hover:bg-[#222736] text-slate-300 hover:text-white transition cursor-pointer"
              title="Flip chessboard perspective"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Flip</span>
            </button>

            <button
              onClick={handleReset}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#181c28] hover:bg-[#222736] text-slate-300 hover:text-white transition cursor-pointer"
              title="Reset to selected opening root"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Line</span>
            </button>

            <button
              onClick={handleResetToStart}
              className="text-[11px] text-slate-400 hover:text-slate-200 transition cursor-pointer underline ml-1"
            >
              Clear
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyFen}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition cursor-pointer"
              title="Copy FEN string"
            >
              {copiedFen ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copiedFen ? "Copied" : "Copy FEN"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Opening & Endgame Explorer Panel */}
      <div className="lg:col-span-5 flex flex-col gap-3.5">
        {/* Active Position / Opening Header */}
        <div className="bg-[#161821] p-4 rounded-xl border border-[#2d3342] shadow-xl">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono font-bold bg-[#222736] text-slate-300 px-2 py-0.5 rounded border border-[#333a4d]">
                  {openingMatch ? openingMatch.eco : "ECO"}
                </span>
                <span className="text-[10px] uppercase font-mono tracking-wider text-emerald-400 bg-emerald-950/70 border border-emerald-500/40 px-1.5 py-0.5 rounded">
                  {game.turn() === "w" ? "White to move" : "Black to move"}
                </span>
              </div>
              <h3 className={`font-bold text-base mt-1 ${openingMatch ? "text-white" : "text-slate-400"}`}>
                {openingMatch ? openingMatch.name : historyMoves.length === 0 ? "Starting position" : "No named opening"}
              </h3>
            </div>

            <button
              onClick={() => void handleFindNextMove()}
              className="py-1.5 px-2.5 bg-[#222736] hover:bg-[#2c3245] text-slate-200 text-xs font-semibold rounded-lg border border-[#333a4d] flex items-center gap-1.5 transition cursor-pointer"
              title="Calculate best move with Stockfish"
            >
              <Cpu className="w-3.5 h-3.5 text-sky-400" />
              Engine Move
            </button>
          </div>

          {/* Engine Suggestion Banner */}
          {engineSuggestion && (
            <div className="bg-[#11131a] border border-emerald-500/50 p-2.5 rounded-lg mb-3 flex items-center justify-between animate-in fade-in">
              <span className="text-xs text-slate-300">
                Stockfish: <strong className="font-mono text-emerald-400 text-xs ml-1">{engineSuggestion}</strong>
              </span>
              <button
                onClick={() => handlePlayContinuation(engineSuggestion)}
                className="text-xs bg-emerald-700 hover:bg-emerald-600 text-white font-medium px-2.5 py-1 rounded transition cursor-pointer"
              >
                Execute
              </button>
            </div>
          )}

          {/* 7-PIECE SYZYGY ENDGAME TABLEBASE (Phase 2) */}
          {pieceCount <= 7 && (
            <div className="mb-3.5 bg-gradient-to-br from-[#121622] to-[#171e2e] p-3.5 rounded-xl border border-sky-500/40 shadow-lg animate-in fade-in">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-sky-400" />
                  <span className="text-xs font-bold text-sky-300 uppercase tracking-wide">
                    Syzygy 7-Piece Tablebase
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">({pieceCount} pieces)</span>
                </div>

                {isLoadingTablebase ? (
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    <span>Resolving...</span>
                  </div>
                ) : tablebaseEval ? (
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded font-mono font-bold uppercase border ${
                      tablebaseEval.category === "win"
                        ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/60"
                        : tablebaseEval.category === "draw"
                        ? "bg-sky-950/80 text-sky-300 border-sky-500/60"
                        : "bg-rose-950/80 text-rose-300 border-rose-500/60"
                    }`}
                  >
                    {tablebaseEval.category === "win"
                      ? "Theoretical Win"
                      : tablebaseEval.category === "draw"
                      ? "Theoretical Draw"
                      : "Theoretical Loss"}
                  </span>
                ) : null}
              </div>

              {tablebaseEval && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs text-slate-300 bg-[#0d1017] p-2 rounded border border-[#21283a]">
                    {tablebaseEval.summary}
                  </p>

                  {/* Tablebase Moves */}
                  <div className="flex flex-col gap-1 max-h-32 overflow-y-auto pr-1">
                    {tablebaseEval.moves.slice(0, 6).map((m) => {
                      const isWin = m.category === "win";
                      const isDraw = m.category === "draw";
                      return (
                        <div
                          key={m.uci}
                          onClick={() => handlePlayContinuation(m.san)}
                          className={`flex items-center justify-between p-1.5 rounded cursor-pointer transition text-xs border ${
                            isWin
                              ? "bg-emerald-950/40 hover:bg-emerald-900/50 border-emerald-500/30 text-emerald-200"
                              : isDraw
                              ? "bg-sky-950/30 hover:bg-sky-900/40 border-sky-500/30 text-sky-200"
                              : "bg-rose-950/30 hover:bg-rose-900/40 border-rose-500/30 text-rose-200"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <strong className="font-mono text-white text-xs">{m.san}</strong>
                            <span className="text-[10px] opacity-75 uppercase font-mono">
                              {m.category}
                              {m.dtm !== null && isWin ? ` (Mate in ${Math.ceil(Math.abs(m.dtm) / 2)})` : ""}
                            </span>
                          </div>

                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-black/40">
                            Play ➔
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mode Selector Tabs: Live Cloud Book vs Curated Encyclopedia */}
          <div className="flex flex-wrap border-b border-[#232733] pb-2 mb-3 gap-2">
            <button
              onClick={() => setActiveTab("cloud")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "cloud"
                  ? "bg-[#202534] text-white border border-[#2f3648] shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>Live Cloud Book</span>
              <span className="text-[9px] font-mono px-1 rounded bg-sky-950 text-sky-300 border border-sky-500/40">
                {bookDb === "masters" ? "Masters" : "Players"}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("encyclopedia")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "encyclopedia"
                  ? "bg-[#202534] text-white border border-[#2f3648] shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
              <span>Encyclopedia</span>
            </button>

            <button
              onClick={() => {
                setActiveTab("mine");
                setIsFlipped(myColor === "b");
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "mine"
                  ? "bg-[#202534] text-white border border-[#2f3648] shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <UserRound className="w-3.5 h-3.5 text-amber-400" />
              <span>My Games</span>
            </button>
          </div>

          {/* TAB 3: OPENINGS FROM THE USER'S OWN GAMES */}
          {activeTab === "mine" && (
            <MyGamesOpenings
              fen={currentFen}
              color={myColor}
              onColorChange={handleMyColorChange}
              onPlayMove={handlePlayContinuation}
              onLoadLine={handleLoadLine}
              theme={theme}
              onOpenAccounts={onOpenAccounts}
              onPractiseRepertoire={onPractiseRepertoire}
            />
          )}

          {/* TAB 1: LIVE CLOUD BOOK (Phase 2) */}
          {activeTab === "cloud" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <span className="flex items-center gap-1 text-[11px]">
                  <GitBranch className="w-3.5 h-3.5 text-sky-400" />
                  Opening book: real games, most played first
                </span>
                {isLoadingCloud && (
                  <span className="flex items-center gap-1 text-[10px] text-sky-400 font-mono">
                    <Loader2 className="w-3 h-3 animate-spin" /> Fetching...
                  </span>
                )}
              </div>

              <div className="flex gap-1.5 text-[10px] font-mono">
                {(["masters", "lichess"] as const).map((db) => (
                  <button
                    key={db}
                    onClick={() => setBookDb(db)}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      bookDb === db
                        ? "bg-[#202534] text-white border-[#2f3648]"
                        : "text-slate-400 border-transparent hover:text-white"
                    }`}
                  >
                    {db === "masters" ? "Masters" : "Lichess players"}
                  </button>
                ))}
              </div>

              {cloudOpening && cloudOpening.moves.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <WdlLegend />
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto pr-1">
                  {cloudOpening.moves.map((cont, idx) => (
                    <div
                      key={cont.uci + idx}
                      onClick={() => handlePlayContinuation(cont.san)}
                      className="flex items-center justify-between p-2 rounded-lg bg-[#141722] hover:bg-[#1d2232] border border-[#242938] cursor-pointer transition group"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400 bg-[#0d0f17] px-1.5 py-0.5 rounded border border-[#1e2330]">
                          #{idx + 1}
                        </span>
                        <span className="font-mono font-bold text-white text-xs group-hover:text-emerald-400 transition">
                          {cont.san}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          ({cont.games.toLocaleString()} games)
                        </span>
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span
                          className="text-[10px] text-slate-300"
                          title={`White wins ${cont.whitePct}%, draws ${cont.drawPct}%, Black wins ${cont.blackPct}%`}
                        >
                          {cont.whitePct}% / {cont.drawPct}% / {cont.blackPct}%
                        </span>
                      </div>
                    </div>
                  ))}
                  </div>
                </div>
              ) : !isLoadingCloud && cloudBook ? (
                <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733] text-xs text-slate-400 flex flex-col gap-2">
                  <div className="flex items-center gap-1.5 text-amber-400">
                    <AlertCircle className="w-4 h-4" />
                    <span className="font-semibold">
                      {cloudBook.status === "error" ? "Opening book unavailable" : "Out of book"}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {cloudBook.status === "error"
                      ? cloudBook.message
                      : "No games in this database reach this position. Click Engine Move above to see Stockfish's suggestion."}
                  </p>
                  {cloudBook.status === "error" && cloudBook.reason === "needs-token" && onOpenAccounts && (
                    <button
                      onClick={onOpenAccounts}
                      className="self-start px-2.5 py-1 bg-[#212634] hover:bg-[#2b3245] text-slate-200 text-[11px] font-semibold rounded-lg border border-[#30384c] cursor-pointer"
                    >
                      Open My Improvement, then Accounts
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* TAB 2: CURATED REPERTOIRE DETAILS */}
          {activeTab === "encyclopedia" && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-slate-300 leading-relaxed bg-[#11131a] p-3 rounded-lg border border-[#232733]">
                {curatedOpening
                  ? curatedOpening.description
                  : "No curated notes for this exact position. Pick an opening from the encyclopedia below, or play on with the cloud book."}
              </p>

              {/* Master Statistics */}
              {curatedOpening?.stats && (
                <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733]">
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5 font-mono">
                    <span className="text-slate-200">White {curatedOpening.stats.whiteWinPct}%</span>
                    <span className="text-slate-400">Draw {curatedOpening.stats.drawPct}%</span>
                    <span className="text-slate-200">Black {curatedOpening.stats.blackWinPct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full overflow-hidden flex bg-[#1e222d] border border-[#2a2f3e]">
                    <div
                      className="bg-slate-300 h-full transition-all"
                      style={{ width: `${curatedOpening.stats.whiteWinPct}%` }}
                    />
                    <div
                      className="bg-slate-600 h-full transition-all"
                      style={{ width: `${curatedOpening.stats.drawPct}%` }}
                    />
                    <div
                      className="bg-slate-900 h-full transition-all"
                      style={{ width: `${curatedOpening.stats.blackWinPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1.5 block">
                    Sample: {curatedOpening.stats.games.toLocaleString()} master tournament games
                  </span>
                </div>
              )}

              {/* Curated Continuations */}
              {curatedOpening && (
              <div className="bg-[#11131a] p-3 rounded-lg border border-[#232733]">
                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-slate-400" />
                  Primary Lines
                </h4>
                <div className="flex flex-col gap-1.5">
                  {curatedOpening.continuations.map((cont) => (
                    <div
                      key={cont.san}
                      onClick={() => handlePlayContinuation(cont.san)}
                      className="flex items-center justify-between p-2 rounded bg-[#171a24] hover:bg-[#202534] border border-[#242938] cursor-pointer transition group"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-white text-xs group-hover:text-emerald-400 transition">
                          {cont.san}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          ({cont.games.toLocaleString()} games)
                        </span>
                      </div>

                      <div className="flex items-center gap-1 text-[11px] font-mono">
                        <span className="text-slate-300">{cont.whiteWinPct}%</span>
                        <span className="text-slate-500">/</span>
                        <span className="text-slate-400">{cont.drawPct}%</span>
                        <span className="text-slate-500">/</span>
                        <span className="text-slate-300">{cont.blackWinPct}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              )}
            </div>
          )}
        </div>

        {/* Repertoire Catalog Search */}
        <div className="bg-[#161821] p-4 rounded-xl border border-[#2d3342] shadow-xl">
          <div className="flex items-center justify-between mb-2.5">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-slate-400" />
              Opening Encyclopedia
            </h4>
          </div>

          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="search"
              aria-label="Search all openings by name or ECO code"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search all openings by name or ECO code..."
              className="w-full bg-[#11131a] text-slate-200 text-xs pl-8 pr-3 py-1.5 rounded-lg border border-[#2e3444] focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Status line (reserved height, announced to screen readers) */}
          <div role="status" aria-live="polite" className="min-h-4 mb-1.5 text-[10px] text-slate-400">
            {!wantsSearch ? (
              <span>Curated openings with notes. Type to search every named opening by name or ECO code.</span>
            ) : searchIndex?.status === "error" ? (
              <span className="flex items-center gap-1.5 text-amber-400">
                <AlertCircle className="w-3 h-3" />
                Could not load the opening index.
                <button
                  type="button"
                  onClick={() => {
                    setSearchIndex(null);
                    setSearchRetry((n) => n + 1);
                  }}
                  className="underline cursor-pointer hover:text-amber-300"
                >
                  Retry
                </button>
              </span>
            ) : !searchOutcome ? (
              <span className="flex items-center gap-1 text-sky-400">
                <Loader2 className="w-3 h-3 animate-spin" /> Loading openings...
              </span>
            ) : searchOutcome.total === 0 ? (
              <span>No openings match "{debouncedQuery}".</span>
            ) : searchOutcome.total > searchOutcome.results.length ? (
              <span>
                Showing {searchOutcome.results.length} of {searchOutcome.total} matches. Refine your search to narrow
                it down.
              </span>
            ) : (
              <span>
                {searchOutcome.total} {searchOutcome.total === 1 ? "match" : "matches"}
              </span>
            )}
          </div>

          <ul className="max-h-44 overflow-y-auto flex flex-col gap-1 pr-1 list-none m-0 p-0">
            {wantsSearch
              ? searchOutcome?.results.map((r, i) => (
                  <li key={`${r.eco}|${r.name}|${i}`}>
                    <button
                      type="button"
                      onClick={() => loadOpening(r)}
                      title={r.moves}
                      className="w-full text-left flex items-center gap-2 p-2 rounded cursor-pointer transition text-xs bg-[#11131a] hover:bg-[#191d28] border border-[#232733] text-slate-300"
                    >
                      <span className="font-mono text-[10px] text-slate-400 bg-[#1e222d] px-1.5 py-0.5 rounded shrink-0">
                        {r.eco}
                      </span>
                      <span className="truncate">{r.name}</span>
                    </button>
                  </li>
                ))
              : OPENINGS_DATABASE.map((op) => (
                  <li key={op.eco + op.name}>
                    <button
                      type="button"
                      onClick={() => loadOpening(op)}
                      aria-pressed={curatedOpening === op}
                      className={`w-full text-left flex items-center justify-between p-2 rounded cursor-pointer transition text-xs ${
                        curatedOpening === op
                          ? "bg-[#222736] border border-emerald-500 text-white font-medium"
                          : "bg-[#11131a] hover:bg-[#191d28] border border-[#232733] text-slate-300"
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="font-mono text-[10px] text-slate-400 bg-[#1e222d] px-1.5 py-0.5 rounded">
                          {op.eco}
                        </span>
                        <span className="truncate">{op.name}</span>
                      </span>
                      <span className="text-[10px] text-slate-500 shrink-0 ml-2">
                        {op.stats?.games.toLocaleString()} games
                      </span>
                    </button>
                  </li>
                ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

