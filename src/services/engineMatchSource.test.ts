import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  buildSourceQueue, collectMissedTactics, effectiveSource, FALLBACK_NOTE, findStartPosition, hasEnoughMissedTactics, isForcingLine, MISSED_TACTICS_MIN, missedTacticPosition,
  NO_FORCING_NOTE, parseMatchSource, pickMissedQueue, type MatchData,
} from "./engineMatchSource";
import type { EngineMatchPosition, MatchLine, PickGame, VetResult } from "./engineMatch";
import type { AnalyzedMove } from "../types/chess";

// White to move can win the black queen with Rxd5; instead the game continued Kf1.
const WIN_Q = "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1";
const AFTER_KF1 = "4k3/8/8/3q4/8/8/8/3R1K2 b - - 1 1";
const move = (over: Partial<AnalyzedMove> = {}): AnalyzedMove => ({
  ply: 41, moveNumber: 21, san: "Kf1", from: "e1", to: "f1", color: "w", fenBefore: WIN_Q, fenAfter: AFTER_KF1, evalBefore: 800, evalAfter: 0, grade: "blunder",
  bestMoveSan: "Rxd5", bestMoveUci: "d1d5", uci: "e1f1", explanation: "", bestLineSan: ["Rxd5", "Ke7", "Rd1"], phase: "endgame",
  topLines: [{ san: "Rxd5", uci: "d1d5", score: 900, isMate: false, pv: ["Rxd5", "Ke7", "Rd1"] } as never],
  ...over,
});
const game = (id: string, moves: AnalyzedMove[], playerColor: "w" | "b" = "w"): PickGame => ({ id, playerColor, analysis: { moves } });

describe("missed tactics source", () => {
  it("builds the position BEFORE the user's own mistake with the engine's best line", () => {
    const p = missedTacticPosition(game("g1", [move()]), 0);
    expect(p).toMatchObject({ id: "m:g1:41", fen: WIN_Q, source: "game", phase: "endgame" });
    expect(p?.lines?.[0]).toMatchObject({ san: "Rxd5", uci: "d1d5" });
  });
  it("keeps only the user's own mistakes that missed a tactic with a long enough best line", () => {
    const g = (m: AnalyzedMove, color: "w" | "b" = "w") => missedTacticPosition(game("g", [m], color), 0);
    expect(g(move({ grade: "good" }))).toBeNull(); // not a mistake grade
    expect(g(move({ grade: "inaccuracy" }))).toBeNull();
    expect(g(move({ bestLineSan: ["Rxd5", "Ke7"] }))).toBeNull(); // best line under 3 plies
    expect(g(move({ bestLineSan: undefined }))).toBeNull();
    expect(g(move({ color: "b" }))).toBeNull(); // the opponent's move
    expect(g(move({ grade: "mistake", uci: "d1d5", bestMoveUci: "d1d5" }))).toBeNull(); // the engine's own top move, flagged by noise
    expect(g(move({ fenBefore: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", bestLineSan: ["Kd2", "Qa5+", "Kc2"], scoreBefore: { cp: 0, mate: null } }))).toBeNull(); // no material to win: positional
    expect(g(move({ grade: "missed_win" }))).not.toBeNull();
  });
  it("collects across games and needs at least ten before the source is offered", () => {
    const nine = Array.from({ length: 9 }, (_, i) => game(`g${i}`, [move()]));
    expect(collectMissedTactics(nine)).toHaveLength(9);
    expect(hasEnoughMissedTactics(9)).toBe(false);
    const ten = [...nine, game("g9", [move(), move({ ply: 43 })])];
    expect(collectMissedTactics(ten)).toHaveLength(11);
    expect(hasEnoughMissedTactics(collectMissedTactics(ten).length)).toBe(true);
    expect(MISSED_TACTICS_MIN).toBe(10);
    expect(collectMissedTactics([{ id: "x", playerColor: "w", analysis: null }])).toEqual([]);
  });
  it("queues them shuffled and deterministic, recent ones last", () => {
    const ps = collectMissedTactics(Array.from({ length: 6 }, (_, i) => game(`g${i}`, [move()])));
    const a = pickMissedQueue(ps, 7).map((p) => p.id);
    expect(pickMissedQueue(ps, 7).map((p) => p.id)).toEqual(a);
    expect([...a].sort()).toEqual(ps.map((p) => p.id).sort());
    const q = pickMissedQueue(ps, 7, [ps[0].id, ps[1].id]).map((p) => p.id);
    expect(q.slice(-2).sort()).toEqual([ps[0].id, ps[1].id].sort());
  });
});

describe("forcing-line classifier", () => {
  const afterE4D5 = (() => {
    const g = new Chess();
    g.move("e4");
    g.move("d5");
    return g.fen();
  })();
  it("counts captures and checks in the first three plies; two make a forcing line", () => {
    expect(isForcingLine(afterE4D5, ["exd5", "Qxd5", "Nc3"])).toBe(true); // two captures
    expect(isForcingLine(new Chess().fen(), ["e4", "d5", "exd5"])).toBe(false); // one capture
    expect(isForcingLine(new Chess().fen(), ["e4", "e5", "Nf3", "Nc6"])).toBe(false);
    // Scholar's mate pattern: Qxf7# is a capture and a check, but alone it is one forcing ply.
    const scholar = (() => {
      const g = new Chess();
      for (const m of ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6"]) g.move(m);
      return g.fen();
    })();
    expect(isForcingLine(scholar, ["Qxf7#"])).toBe(false);
    // one capture in three plies is not forcing
    const spanish = (() => {
      const g = new Chess();
      for (const m of ["e4", "d5", "exd5"]) g.move(m);
      return g.fen();
    })();
    expect(isForcingLine(spanish, ["Qxd5", "Nc3", "Qa5"])).toBe(false);
    expect(isForcingLine("4k3/8/8/8/8/8/4q3/4K2R w - - 0 1", ["Kxe2", "Kd7", "Rh7+"])).toBe(true); // capture, quiet, check
  });
  it("is false for a line that does not replay", () => {
    expect(isForcingLine(new Chess().fen(), ["Qxf7", "Nc6"])).toBe(false);
  });
});

const pos = (id: string, fen = new Chess().fen()): EngineMatchPosition => ({ id, fen, source: "puzzle", phase: "middlegame", label: id });
const line = (san: string, pvSan: string[]): MatchLine => ({ uci: "a1a1", san, cp: 0, mate: null, pvSan, pvUci: [] });

describe("source resolution and fallback", () => {
  it("parses the stored source, defaulting to Mixed", () => {
    expect([parseMatchSource("missed"), parseMatchSource("forcing"), parseMatchSource("mixed"), parseMatchSource("x"), parseMatchSource(null)]).toEqual(["missed", "forcing", "mixed", "mixed", "mixed"]);
  });
  it("falls back to Mixed with a note when My missed tactics has no positions", () => {
    expect(effectiveSource("missed", 0)).toEqual({ source: "mixed", note: FALLBACK_NOTE });
    expect(effectiveSource("missed", 3)).toEqual({ source: "missed", note: null });
    expect(effectiveSource("forcing", 0)).toEqual({ source: "forcing", note: null });
  });
  it("builds the queue from the chosen source, and from the mix when it has nothing", () => {
    const missed = collectMissedTactics([game("g0", [move()]), game("g1", [move()])]);
    const data: MatchData = { games: [], bank: [{ id: "b1", fen: afterFen() }], missed };
    expect(buildSourceQueue("missed", data, 1, []).every((p) => p.id.startsWith("m:"))).toBe(true);
    expect(buildSourceQueue("mixed", data, 1, []).some((p) => p.id.startsWith("m:"))).toBe(false);
    expect(buildSourceQueue("missed", { ...data, missed: [] }, 1, []).length).toBeGreaterThan(0);
  });
});
function afterFen() {
  const g = new Chess();
  g.move("e4");
  return g.fen();
}

describe("finding a start position", () => {
  const queue = (...ps: EngineMatchPosition[]) => {
    const q = [...ps];
    return () => q.shift();
  };
  const vets = (table: Record<string, VetResult>) => async (p: EngineMatchPosition) => table[p.id];
  const clear = (...pv: string[]): VetResult => ({ status: "clear", lines: [line(pv[0], pv)] });
  const unclear: VetResult = { status: "unclear", lines: [] };

  it("skips unclear positions silently and shows the first clear one", async () => {
    const r = await findStartPosition({ source: "mixed", next: queue(pos("a"), pos("b"), pos("c")), vet: vets({ a: unclear, b: clear("e4", "e5", "Nf3"), c: clear("d4") }), maxTries: 5 });
    expect(r?.position.id).toBe("b");
    expect(r?.note).toBeNull();
  });
  it("forcing: skips clear but quiet lines and shows the first forcing one", async () => {
    const quiet = clear("e4", "e5", "Nf3");
    const forcing: VetResult = { status: "clear", lines: [line("exd5", ["exd5", "Qxd5", "Nc3"])] };
    const r = await findStartPosition({ source: "forcing", next: queue(pos("a"), pos("b", afterE4D5()), pos("c")), vet: vets({ a: quiet, b: forcing, c: quiet }), maxTries: 5 });
    expect(r?.position.id).toBe("b");
    expect(r?.note).toBeNull();
  });
  it("forcing: with no forcing line within the tries, shows the first clear position with a note", async () => {
    const quiet = clear("e4", "e5", "Nf3");
    const r = await findStartPosition({ source: "forcing", next: queue(pos("a"), pos("b"), pos("c")), vet: vets({ a: unclear, b: quiet, c: quiet }), maxTries: 5 });
    expect(r?.position.id).toBe("b");
    expect(r?.note).toBe(NO_FORCING_NOTE);
  });
  it("shows the position as is when the engine cannot run, and honours cancellation", async () => {
    const r = await findStartPosition({ source: "mixed", next: queue(pos("a")), vet: vets({ a: { status: "unavailable", lines: [] } }), maxTries: 5 });
    expect(r?.vet.status).toBe("unavailable");
    expect(await findStartPosition({ source: "mixed", next: queue(pos("a")), vet: vets({ a: clear("e4") }), maxTries: 5, cancelled: () => true })).toBeNull();
  });
  it("stops after maxTries and returns the last candidate; null when nothing is queued", async () => {
    const r = await findStartPosition({ source: "mixed", next: queue(pos("a"), pos("b"), pos("c")), vet: vets({ a: unclear, b: unclear, c: unclear }), maxTries: 1 });
    expect(r?.position.id).toBe("b");
    expect(await findStartPosition({ source: "mixed", next: queue(), vet: vets({}), maxTries: 3 })).toBeNull();
  });
});
function afterE4D5() {
  const g = new Chess();
  g.move("e4");
  g.move("d5");
  return g.fen();
}
