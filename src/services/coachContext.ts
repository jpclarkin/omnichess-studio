/**
 * Which board does the AI Coach look at? Exactly the one on the active tab.
 *
 * `selectCoachContext` is pure: given the tab id and the state each tab owns, it returns the
 * position to coach (or null when the tab has no board). Tabs that own their own board
 * (Opening Explorer, Puzzles, My Improvement drills) publish it to `coachBoards`; App passes the
 * live game and the Game Review view. The live game is only read when the active tab is a play tab.
 */
import { Chess } from "chess.js";
import type { GameMode } from "../types/chess";

export type CoachBoardSource = "live-game" | "game-review" | "opening-explorer" | "puzzle" | "drill" | "engine-match";

export interface CoachContext {
  tab: GameMode;
  fen: string;
  /** SAN moves from the standard start position; empty when the board began from a custom FEN. */
  movesSan: string[];
  /** Opening name for this exact move list, when one is known. */
  openingName?: string;
  /** Side shown at the bottom of the board. */
  orientation: "w" | "b";
  source: CoachBoardSource;
  /** The live game has ended (resigned, mated, timed out, drawn). Only set for the live-game source. */
  gameOver?: boolean;
  /** Puzzle or drill title for the header, e.g. "Endgame · Short". */
  label?: string;
  /** Stable id for the coach thread (e.g. the puzzle id), so a label that changes on reveal does not split the thread. */
  threadId?: string;
  /** Game Review is showing a previewed engine line, not a position from the game. */
  preview?: boolean;
  /**
   * Puzzle and drill boards: false until the student has solved or revealed it, so the coach
   * offers hints only. Absent (every other source) means "answered": nothing changes.
   */
  answered?: boolean;
}

/** What a tab publishes about its own board. */
export interface PublishedBoard {
  fen: string;
  movesSan: string[];
  orientation: "w" | "b";
  /** Short label for the header, e.g. a drill or puzzle title. */
  label?: string;
  /** Stable id for the coach thread; see CoachContext.threadId. */
  threadId?: string;
  /** Puzzles and drills: has the student solved or revealed it? See CoachContext.answered. */
  answered?: boolean;
}

export interface BoardSnapshot {
  fen: string;
  movesSan: string[];
}

export interface CoachContextInputs {
  /** The live Play vs Engine / Pass & Play game. */
  live: BoardSnapshot;
  /** The board Game Review is showing (viewed ply or engine preview). */
  review: BoardSnapshot;
  isFlipped: boolean;
  /** The review board is an engine-line preview rather than a game position. */
  reviewPreview?: boolean;
  /** The live game has ended. */
  gameOver?: boolean;
  /** Boards published by tabs that keep their own state, keyed by tab id. */
  published: Partial<Record<GameMode, PublishedBoard>>;
  /** Opening lookup for a move list; injected so this stays pure and testable. */
  openingFor: (movesSan: string[]) => string | undefined;
}

/**
 * Snapshot of a chess.js game for the coach. `movesSan` is the history only if replaying it from the
 * standard start really reaches this position; otherwise (board built from a FEN, e.g. an engine
 * preview in Game Review) it is empty, so a partial list never gets an opening name.
 */
export function snapshotOf(game: Chess): BoardSnapshot {
  const fen = game.fen();
  const history = game.history();
  if (history.length === 0) return { fen, movesSan: [] };
  try {
    const replay = new Chess();
    for (const m of history) replay.move(m);
    return { fen, movesSan: replay.fen() === fen ? history : [] };
  } catch {
    return { fen, movesSan: [] };
  }
}

export function selectCoachContext(tab: GameMode, inputs: CoachContextInputs): CoachContext | null {
  const flip: "w" | "b" = inputs.isFlipped ? "b" : "w";
  const named = (movesSan: string[]) => {
    const openingName = movesSan.length ? inputs.openingFor(movesSan) : undefined;
    return openingName ? { openingName } : {};
  };
  switch (tab) {
    case "vs-computer":
    case "pass-play":
      return { tab, fen: inputs.live.fen, movesSan: inputs.live.movesSan, orientation: flip, source: "live-game", ...(inputs.gameOver ? { gameOver: true } : {}), ...named(inputs.live.movesSan) };
    case "analysis": {
      // Review my mistakes publishes its position as a drill (hint-only until answered); see ReviewMistakes.
      const b = inputs.published.analysis;
      if (b) return { tab, fen: b.fen, movesSan: b.movesSan, orientation: b.orientation, source: "drill", ...(b.label ? { label: b.label } : {}), ...(b.threadId ? { threadId: b.threadId } : {}), ...(b.answered === undefined ? {} : { answered: b.answered }) };
      return { tab, fen: inputs.review.fen, movesSan: inputs.review.movesSan, orientation: flip, source: "game-review", ...(inputs.reviewPreview ? { preview: true } : {}), ...named(inputs.review.movesSan) };
    }
    case "openings": {
      const b = inputs.published.openings;
      if (!b) return null;
      return { tab, fen: b.fen, movesSan: b.movesSan, orientation: b.orientation, source: "opening-explorer", ...named(b.movesSan) };
    }
    case "engine-match": {
      // Published only after the guess, so the coach never sees the engine's answer first.
      const b = inputs.published["engine-match"];
      if (!b) return null;
      return { tab, fen: b.fen, movesSan: b.movesSan, orientation: b.orientation, source: "engine-match", ...(b.label ? { label: b.label } : {}), ...(b.threadId ? { threadId: b.threadId } : {}) };
    }
    case "puzzles":
    case "training": {
      const b = inputs.published[tab];
      if (!b) return null;
      return { tab, fen: b.fen, movesSan: b.movesSan, orientation: b.orientation, source: tab === "puzzles" ? "puzzle" : "drill", ...(b.label ? { label: b.label } : {}), ...(b.threadId ? { threadId: b.threadId } : {}), ...(b.answered === undefined ? {} : { answered: b.answered }) };
    }
  }
}

const SOURCE_LABEL: Record<CoachBoardSource, string> = {
  "live-game": "Live game",
  "game-review": "Game Review",
  "opening-explorer": "Opening Explorer",
  puzzle: "Puzzle",
  drill: "Drill",
  "engine-match": "Engine match",
};

/**
 * Whether the engine-help lock applies to this coach context. `helpLocked` is the app-wide rule
 * (a live game is in progress); it only bites when the coach is looking at the live game's board:
 * the Play tab, or Game Review of that same game. Tactics, Explorer, drills, or no board: never.
 */
export function coachContextLocked(ctx: CoachContext | null, helpLocked = true): boolean {
  if (!helpLocked || !ctx) return false;
  return ctx.source === "live-game" || ctx.source === "game-review";
}

const START_PLACEMENT = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

/**
 * Fallback name for a board with no opening or explicit label. "Starting position" only when the board
 * really is the standard start; a position set up from a stored game (Retry, no move list) is named by its
 * move number from the FEN instead.
 */
export function fallbackPositionName(ctx: Pick<CoachContext, "fen" | "movesSan">): string {
  if (ctx.movesSan.length > 0) return "current position";
  const [placement, turn, , , , full] = ctx.fen.split(" ");
  const move = Number.parseInt(full ?? "", 10);
  const isStart = placement === START_PLACEMENT && turn !== "b" && (!Number.isFinite(move) || move <= 1);
  if (isStart) return "starting position";
  return Number.isFinite(move) && move >= 1 ? `position at move ${move}` : "current position";
}

/** Header text for the drawer. */
export function describeCoachContext(ctx: CoachContext | null, label?: string): string {
  if (!ctx) return "No board on this tab. General questions only.";
  const side = ctx.fen.split(" ")[1] === "b" ? "Black" : "White";
  if (ctx.preview && ctx.source === "game-review") {
    const [, , , , , full] = ctx.fen.split(" ");
    const move = Number.parseInt(full ?? "", 10);
    return `Previewing engine line${Number.isFinite(move) && move >= 1 ? ` (move ${move})` : ""} (${side} to move)`;
  }
  const name = label ?? ctx.label ?? ctx.openingName ?? fallbackPositionName(ctx);
  return `${ctx.source === "live-game" && ctx.gameOver ? "Finished game" : SOURCE_LABEL[ctx.source]}: ${name} (${side} to move)`;
}

/** Stable id of a coach context, so each tab/board source (and puzzle or drill) gets its own thread. */
export function coachThreadKey(ctx: CoachContext | null): string {
  if (!ctx) return "none";
  return `${ctx.tab}:${ctx.source}${ctx.source === "live-game" && ctx.gameOver ? ":over" : ""}${ctx.threadId ? `:${ctx.threadId}` : ctx.label ? `:${ctx.label}` : ""}`;
}

/** Short divider title for a thread (the header without the side to move). */
export function coachThreadTitle(ctx: CoachContext | null): string {
  if (!ctx) return "General questions";
  const kind = ctx.source === "live-game" && ctx.gameOver ? "Finished game" : SOURCE_LABEL[ctx.source];
  return ctx.label ? `${kind}: ${ctx.label}` : kind;
}

/**
 * Context-bar text while Game Review is on a graded move. While engine help is locked only the move
 * is named: the grade and the engine's best move would give the engine's judgment away.
 */
export function describeReviewMove(
  extras: { moveNumber?: number; reviewSan?: string; playedMove?: { san: string; grade?: string }; engineMove?: { san: string } },
  locked: boolean
): string | null {
  const san = extras.playedMove?.san ?? extras.reviewSan;
  if (!san) return null;
  const head = `Reviewing Move ${extras.moveNumber}: ${san}`;
  return locked || !extras.playedMove ? head : `${head} (${extras.playedMove.grade}) vs ${extras.engineMove?.san}★`;
}

/** Registry where tabs with their own board publish it. Module-level on purpose: App never mirrors it into state. */
const boards: Partial<Record<GameMode, PublishedBoard>> = {};
let boardsVersion = 0;
const boardListeners = new Set<() => void>();
const bumpBoards = () => {
  boardsVersion++;
  boardListeners.forEach((l) => l());
};

export const coachBoards = {
  /** Publish a tab's board. Returns a cleanup that clears it only if it is still the published one. */
  publish(tab: GameMode, board: PublishedBoard): () => void {
    boards[tab] = board;
    bumpBoards();
    return () => {
      if (boards[tab] === board) {
        delete boards[tab];
        bumpBoards();
      }
    };
  },
  /** For useSyncExternalStore: lets an open coach drawer re-render when a tab publishes or clears its board (e.g. a drill gets answered). */
  subscribe(listener: () => void): () => void {
    boardListeners.add(listener);
    return () => void boardListeners.delete(listener);
  },
  version(): number {
    return boardsVersion;
  },
  snapshot(): Partial<Record<GameMode, PublishedBoard>> {
    return { ...boards };
  },
};
