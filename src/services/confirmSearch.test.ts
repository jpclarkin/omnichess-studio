import { describe, expect, it } from "vitest";
import {
  buildConfirmResult, classifyConfirm, confirmMistake, createConfirmLog, gradeConfirmed, hiddenIds, memoryConfirmStore, parseConfirmResult, playedUciFromSan,
  type AnalyzeFn, type ConfirmResult, type ConfirmTarget,
} from "./confirmSearch";
import { filterDrills, gradeCounts, typeCounts, motifCounts, captionCount } from "./drillFilter";
import type { MistakeExample } from "./insights";
import type { EngineLine, SearchResult } from "../engine/stockfishService";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const target: ConfirmTarget = { id: "g1#1", gameId: "g1", ply: 1, fen: START, color: "w", playedSan: "e4" };
const cp = (n: number) => ({ cp: n, mate: null });
const line = (rank: number, uci: string, san: string, score: number): EngineLine => ({ rank, score: cp(score), pvUci: [uci], pvSan: [san], depth: 18 });
const result = (fen: string, lines: EngineLine[], depth = 18): SearchResult => ({ fen, bestMoveUci: lines[0]?.pvUci[0] ?? "", bestMoveSan: lines[0]?.pvSan[0] ?? "", lines, depth, source: "stockfish" });

describe("gradeConfirmed / classifyConfirm", () => {
  it("uses the grading.ts thresholds", () => {
    // 0 vs -300 cp for White is a big win-chance drop.
    expect(gradeConfirmed("w", cp(0), cp(-300), false).grade).toBe("blunder");
    expect(gradeConfirmed("w", cp(0), cp(-150), false).grade).toBe("mistake");
    expect(gradeConfirmed("w", cp(0), cp(-60), false).grade).toBe("inaccuracy");
    expect(gradeConfirmed("w", cp(0), cp(-10), false).grade).not.toMatch(/mistake|blunder|inaccuracy/);
    // Black's drop is measured from Black's side.
    expect(gradeConfirmed("b", cp(0), cp(300), false).grade).toBe("blunder");
  });
  it("missed_win rule", () => {
    expect(gradeConfirmed("w", cp(500), cp(30), false).grade).toBe("missed_win");
  });
  it("status boundaries", () => {
    expect(classifyConfirm(0.049, null)).toBe("softened");
    expect(classifyConfirm(0.05, null)).toBe("confirmed");
    expect(classifyConfirm(0.3, 3)).toBe("confirmed");
    expect(classifyConfirm(0.3, 2)).toBe("confirmed");
    expect(classifyConfirm(0.0, 1)).toBe("reversed");
    expect(classifyConfirm(0.1, 1)).toBe("reversed"); // top move whatever the number says
    expect(classifyConfirm(0.02, 2)).toBe("reversed");
    expect(classifyConfirm(0.021, 2)).toBe("softened");
    expect(classifyConfirm(0.02, 3)).toBe("softened");
  });
});

describe("buildConfirmResult", () => {
  it("played move in the top 3: uses its line score, no after-search needed", () => {
    const r = buildConfirmResult(target, result(START, [line(1, "d2d4", "d4", 40), line(2, "e2e4", "e4", 20)]), "e2e4", null, "SF", 5)!;
    expect(r.playedRank).toBe(2);
    expect(r.bestSan).toBe("d4");
    expect(r.status).toBe("reversed"); // second-best within 0.02 win chance
    expect(r.engine).toBe("SF");
    expect(r.checkedAt).toBe(5);
  });
  it("played move outside the top 3: uses the after-search score and confirms a big drop", () => {
    const r = buildConfirmResult(target, result(START, [line(1, "d2d4", "d4", 40)]), "a2a3", cp(-300), "SF", 1)!;
    expect(r.playedRank).toBeNull();
    expect(r.confirmedGrade).toBe("blunder");
    expect(r.status).toBe("confirmed");
    expect(r.confirmedDrop).toBeGreaterThan(0.15);
  });
  it("null when there is nothing to compare", () => {
    expect(buildConfirmResult(target, result(START, []), "e2e4", null, "SF", 1)).toBeNull();
    expect(buildConfirmResult(target, result(START, [line(1, "d2d4", "d4", 0)]), "a2a3", null, "SF", 1)).toBeNull();
  });
});

describe("confirmMistake with an injected engine", () => {
  const fenAfterA3 = "rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR b KQkq - 0 1";
  it("searches before, then after when the played move is not in the top 3; both low priority, one cancel key", async () => {
    const calls: { fen: string; priority: string; key?: string; multipv?: number; depth?: number; movetime?: number }[] = [];
    const analyze: AnalyzeFn = async (fen, opts, o) => {
      calls.push({ fen, priority: o.priority, key: o.key, multipv: opts.multipv, depth: opts.depth, movetime: opts.movetime });
      return fen === START ? result(fen, [line(1, "e2e4", "e4", 30)]) : result(fen, [line(1, "e7e5", "e5", -500)]);
    };
    const r = await confirmMistake(analyze, { ...target, playedSan: "a3" }, "SF", 9);
    expect(calls.map((c) => c.fen)).toEqual([START, fenAfterA3]);
    expect(calls.every((c) => c.priority === "low" && c.key === "confirm-search" && c.depth === 18 && c.movetime === 1500)).toBe(true);
    expect(calls[0].multipv).toBe(3);
    expect(r?.status).toBe("confirmed");
  });
  it("skips the after-search when the played move is in the top lines", async () => {
    let n = 0;
    const analyze: AnalyzeFn = async (fen) => (n++, result(fen, [line(1, "e2e4", "e4", 30)]));
    const r = await confirmMistake(analyze, target, "SF", 1);
    expect(n).toBe(1);
    expect(r?.status).toBe("reversed");
  });
  it("returns null when unavailable, shallow, or for an illegal SAN", async () => {
    const unavailable: AnalyzeFn = async (fen) => ({ fen, bestMoveUci: "", bestMoveSan: "", lines: [], depth: 0, source: "unavailable" });
    expect(await confirmMistake(unavailable, target, "SF", 1)).toBeNull();
    const shallow: AnalyzeFn = async (fen) => result(fen, [line(1, "e2e4", "e4", 0)], 10);
    expect(await confirmMistake(shallow, target, "SF", 1)).toBeNull();
    expect(await confirmMistake(shallow, { ...target, playedSan: "Qh9" }, "SF", 1)).toBeNull();
  });
  it("playedUciFromSan", () => {
    expect(playedUciFromSan(START, "Nf3")).toBe("g1f3");
    expect(playedUciFromSan(START, "Zz")).toBeNull();
  });
});

describe("persistence (memory fallback)", () => {
  const mk = (id: string, status: ConfirmResult["status"]): ConfirmResult => ({
    id, gameId: "g", ply: 1, fen: START, depth: 18, bestUci: "e2e4", bestSan: "e4", bestLineSan: ["e4"], bestScore: cp(0), playedScore: cp(0),
    playedRank: null, confirmedDrop: 0.2, confirmedGrade: "mistake", status, engine: "SF", checkedAt: 1,
  });
  it("saves, reloads into a fresh log, and notifies", async () => {
    const store = memoryConfirmStore();
    const log = createConfirmLog(store);
    let events = 0;
    log.subscribe(() => events++);
    await log.put(mk("g#1", "confirmed"));
    await log.put(mk("g#2", "softened"));
    expect(events).toBe(2);
    expect(log.snapshot().size).toBe(2);
    const again = createConfirmLog(store);
    expect(again.snapshot().size).toBe(0);
    await again.ready();
    expect([...again.snapshot().keys()].sort()).toEqual(["g#1", "g#2"]);
    expect(hiddenIds(again.snapshot())).toEqual(new Set(["g#2"]));
  });
  it("snapshot identity changes per put and junk rows are ignored", async () => {
    const store = memoryConfirmStore();
    await store.put({ id: "bad" } as unknown as ConfirmResult);
    const log = createConfirmLog(store);
    await log.ready();
    const a = log.snapshot();
    expect(a.size).toBe(0);
    await log.put(mk("g#1", "confirmed"));
    expect(log.snapshot()).not.toBe(a);
    expect(parseConfirmResult({ id: "x" })).toBeNull();
  });
});

describe("hidden set keeps badge, caption, Grade and Show counts consistent", () => {
  const ex = (id: string, grade: string, type: string, motif?: string) => ({ id, grade, type, motif } as unknown as MistakeExample);
  const ins = {
    mistakes: [ex("1", "blunder", "hung_material", "fork"), ex("2", "mistake", "hung_material"), ex("3", "blunder", "missed_tactic"), ex("4", "missed_win", "missed_tactic")],
    inaccuracies: [ex("5", "inaccuracy", "hung_material")],
  };
  const hidden = new Set(["1", "4"]);
  it("every derived count agrees with the visible list", () => {
    const list = filterDrills(ins, { grade: "all", inaccuracies: true, hidden });
    expect(list.map((m) => m.id)).toEqual(["2", "3", "5"]);
    const c = gradeCounts(ins, { inaccuracies: true, hidden });
    expect(c).toEqual({ all: 3, inaccuracy: 1, mistake: 1, blunder: 1, missed_win: 0 });
    expect(c.mistake + c.blunder + c.missed_win + c.inaccuracy).toBe(c.all);
    expect(Object.values(typeCounts(ins, "all", undefined, true, hidden)).reduce((a, b) => a + b, 0)).toBe(list.length);
    expect(motifCounts(ins, "all", undefined, true, hidden)).toEqual({});
    expect(captionCount(list, {}, true, 0)).toBe(list.length);
  });
  it("no hidden set behaves exactly as before", () => {
    expect(filterDrills(ins, { grade: "all" })).toHaveLength(4);
    expect(gradeCounts(ins, { hidden: new Set() }).all).toBe(4);
  });
  it("due scope plus hidden", () => {
    const due = { progress: {}, now: 0 };
    expect(filterDrills(ins, { grade: "all", due, hidden })).toHaveLength(2);
    expect(gradeCounts(ins, { due, hidden }).all).toBe(2);
  });
});
