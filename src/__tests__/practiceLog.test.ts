import { describe, expect, it, vi } from "vitest";
import {
  compactionIds,
  createPracticeLog,
  makeEvent,
  memoryStore,
  newEventId,
  parseEvent,
  shapePayload,
  type PracticeStore,
} from "../services/practiceLog";

const drill = { drillId: "g1:12", correct: true, firstTry: true, hintsUsed: 0, ms: 4200, revealed: false };

function counterLog(cap?: number, compactEvery?: number) {
  let t = 1000;
  let n = 0;
  return createPracticeLog(memoryStore(), { now: () => ++t, newId: () => `id-${++n}`, cap, compactEvery });
}

describe("event shaping", () => {
  it("builds a typed event with id and timestamp", () => {
    const ev = makeEvent("drill_attempt", drill, 5, "abc");
    expect(ev).toEqual({ id: "abc", kind: "drill_attempt", at: 5, payload: drill });
  });
  it("clamps numbers, trims text, and drops unknown fields", () => {
    const p = shapePayload("drill_attempt", { ...drill, drillId: "x".repeat(500), hintsUsed: 99, ms: -3, extra: 1 } as never)!;
    expect(p.drillId).toHaveLength(200);
    expect(p.hintsUsed).toBe(3);
    expect(p.ms).toBe(0);
    expect("extra" in p).toBe(false);
  });
  it("rejects payloads missing their identifier or enum", () => {
    expect(shapePayload("drill_attempt", { ...drill, drillId: "" })).toBeNull();
    expect(shapePayload("bot_game", { botId: "b", result: "won" as never, plies: 3, timeControl: "x" })).toBeNull();
    expect(shapePayload("feedback", { target: "drill", id: "d", value: "meh" as never })).toBeNull();
    expect(shapePayload("plan_built", { weekKey: "", focusIds: [] })).toBeNull();
  });
  it("keeps optional bot elo only when numeric", () => {
    expect(shapePayload("bot_game", { botId: "b", elo: 1500, result: "win", plies: 40, timeControl: "10+0" })).toMatchObject({ elo: 1500 });
    expect("elo" in shapePayload("bot_game", { botId: "b", result: "draw", plies: 40, timeControl: "10+0" })!).toBe(false);
    // A claimed endgame win is logged as a win with claimed: true; anything else for the flag is dropped.
    expect(shapePayload("bot_game", { botId: "b", result: "win", plies: 6, timeControl: "unlimited", claimed: true })).toMatchObject({ result: "win", claimed: true });
    expect("claimed" in shapePayload("bot_game", { botId: "b", result: "win", plies: 6, timeControl: "unlimited", claimed: "yes" as never })!).toBe(false);
  });
  it("shapes the remaining kinds", () => {
    expect(shapePayload("task_done", { taskId: "t", done: true, weekKey: "2026-12-07", kind: "drills", focusId: "f" })).toMatchObject({ done: true });
    expect(shapePayload("puzzle_attempt", { puzzleId: "p", correct: false, hintsUsed: 1, ms: 900, theme: "fork", rating: 1400 })).toMatchObject({ rating: 1400 });
    expect(shapePayload("plan_built", { weekKey: "w", focusIds: ["a", "b"] })).toEqual({ weekKey: "w", focusIds: ["a", "b"] });
  });
  it("shapes engine_match events and rejects unknown source or phase", () => {
    const ok = { matched: true, strict: false, goal: 3, streak: 2, source: "game" as const, phase: "middlegame" as const, ms: 4200 };
    expect(shapePayload("engine_match", ok)).toEqual(ok);
    expect(shapePayload("engine_match", { ...ok, goal: 99, streak: -1, ms: 1e12 })).toMatchObject({ goal: 10, streak: 0, ms: 3_600_000 });
    expect(shapePayload("engine_match", { ...ok, source: "x" as never })).toBeNull();
    expect(shapePayload("engine_match", { ...ok, phase: "x" as never })).toBeNull();
    expect(parseEvent({ id: "1", kind: "engine_match", at: 9, payload: ok })).toMatchObject({ kind: "engine_match" });
  });
  it("clamps the sequence fields of engine_match and omits them on old events", () => {
    const ok = { matched: true, strict: false, goal: 3, streak: 2, source: "game" as const, phase: "middlegame" as const, ms: 10 };
    expect(shapePayload("engine_match", { ...ok, seqIndex: 3, side: "b" })).toMatchObject({ seqIndex: 3, side: "b" });
    expect(shapePayload("engine_match", { ...ok, seqIndex: 0 })).toMatchObject({ seqIndex: 1 });
    expect(shapePayload("engine_match", { ...ok, seqIndex: 5000 })).toMatchObject({ seqIndex: 99 });
    const bad = shapePayload("engine_match", { ...ok, seqIndex: "x" as never, side: "z" as never })!;
    expect("seqIndex" in bad || "side" in bad).toBe(false);
  });
  it("clamps the calc-line fields of engine_match (mode, len, run) and omits them on other events", () => {
    const ok = { matched: false, strict: true, goal: 3, streak: 2, source: "game" as const, phase: "middlegame" as const, ms: 10 };
    expect(shapePayload("engine_match", { ...ok, mode: "calc", len: 5, run: 2 })).toMatchObject({ mode: "calc", len: 5, run: 2 });
    expect(shapePayload("engine_match", { ...ok, mode: "calc", len: 99, run: 99 })).toMatchObject({ len: 7, run: 7 });
    expect(shapePayload("engine_match", { ...ok, mode: "calc", len: 0, run: -3 })).toMatchObject({ len: 1, run: 0 });
    const junk = shapePayload("engine_match", { ...ok, mode: "calc", len: "x" as never, run: NaN })!;
    expect("len" in junk || "run" in junk).toBe(false);
    const other = shapePayload("engine_match", { ...ok, mode: "step" as never, len: 5, run: 2 })!;
    expect("mode" in other || "len" in other || "run" in other).toBe(false);
    expect(shapePayload("engine_match", ok)).toEqual(ok);
  });
  it("shapes eval_guess events: clamps and optional fields", () => {
    const ok = { mode: "precise" as const, band: 2, guessedBand: 1, guessPawns: 1.5, truthPawns: 1.84, result: "hit" as const, streak: 3, source: "game" as const, phase: "middlegame" as const, ms: 5000 };
    expect(shapePayload("eval_guess", ok)).toEqual(ok);
    expect(shapePayload("eval_guess", { ...ok, band: 9, guessPawns: 99, truthPawns: -50, ms: 1e12, streak: -1 })).toMatchObject({ band: 3, guessPawns: 8, truthPawns: -10, ms: 3_600_000, streak: 0 });
    const quick = shapePayload("eval_guess", { mode: "quick", truthPawns: 0.2, result: "correct", streak: 1, source: "opening", phase: "opening", ms: 10 });
    expect(quick).toEqual({ mode: "quick", truthPawns: 0.2, result: "correct", streak: 1, source: "opening", phase: "opening", ms: 10 });
    expect(shapePayload("eval_guess", { ...ok, result: "x" as never })).toBeNull();
    expect(shapePayload("eval_guess", { ...ok, source: "x" as never })).toBeNull();
    expect(shapePayload("eval_guess", { ...ok, truthPawns: Number.NaN })).toBeNull();
    expect(parseEvent({ id: "1", kind: "eval_guess", at: 9, payload: ok })).toMatchObject({ kind: "eval_guess" });
  });
  it("parseEvent validates unknown input", () => {
    expect(parseEvent(null)).toBeNull();
    expect(parseEvent({ id: "1", kind: "nope", at: 1, payload: {} })).toBeNull();
    expect(parseEvent({ id: "1", kind: "feedback", at: 0, payload: { target: "task", id: "t", value: "ok" } })).toBeNull();
    expect(parseEvent({ id: "1", kind: "feedback", at: 9, payload: { target: "task", id: "t", value: "ok" } })).toMatchObject({ id: "1", at: 9 });
  });
  it("generates unique uuid-shaped ids", () => {
    const a = newEventId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newEventId()).not.toBe(a);
  });
});

describe("compaction", () => {
  it("does nothing at or under the cap", () => {
    expect(compactionIds([{ id: "a", at: 1 }, { id: "b", at: 2 }], 2)).toEqual([]);
  });
  it("drops the oldest down to 90% of the cap", () => {
    const events = Array.from({ length: 11 }, (_, i) => ({ id: `e${i}`, at: i, sent: true }));
    expect(compactionIds(events, 10)).toEqual(["e0", "e1" ]);
  });
  it("drops uploaded events before unsent ones, even if newer", () => {
    const events = [
      { id: "old-unsent", at: 1 },
      { id: "new-sent", at: 9, sent: true },
      { id: "mid-unsent", at: 5 },
    ];
    expect(compactionIds(events, 2)).toEqual(["new-sent", "old-unsent"]);
  });
  it("the log compacts as it records", async () => {
    const log = counterLog(10, 1);
    for (let i = 0; i < 12; i++) await log.record("feedback", { target: "drill", id: `d${i}`, value: "ok" });
    expect(await log.count()).toBeLessThanOrEqual(10);
    const ids = (await log.all()).map((e) => (e.payload as { id: string }).id);
    expect(ids).toContain("d11");
    expect(ids).not.toContain("d0");
  });
});

describe("the log", () => {
  it("records, orders by time, and notifies subscribers", async () => {
    const log = counterLog();
    const seen: string[] = [];
    const off = log.subscribe((o) => seen.push(o));
    await log.record("drill_attempt", drill);
    await log.record("feedback", { target: "drill", id: "g1:12", value: "too_hard" });
    off();
    await log.record("plan_built", { weekKey: "w", focusIds: [] });
    expect(seen).toEqual(["local", "local"]);
    expect((await log.all()).map((e) => e.kind)).toEqual(["drill_attempt", "feedback", "plan_built"]);
  });
  it("skips unusable payloads without throwing", async () => {
    const log = counterLog();
    expect(await log.record("drill_attempt", { ...drill, drillId: "" })).toBeNull();
    expect(await log.count()).toBe(0);
  });
  it("swallows storage failures with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const broken: PracticeStore = {
      all: () => Promise.reject(new Error("boom")),
      putMany: () => Promise.reject(new Error("boom")),
      deleteMany: () => Promise.reject(new Error("boom")),
    };
    const log = createPracticeLog(broken);
    expect(await log.record("drill_attempt", drill)).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
  it("tracks unsent events and marks them sent", async () => {
    const log = counterLog();
    const a = (await log.record("drill_attempt", drill))!;
    await log.record("feedback", { target: "drill", id: "d", value: "ok" });
    expect(await log.unsent()).toHaveLength(2);
    await log.markSent([a.id]);
    expect((await log.unsent()).map((e) => e.kind)).toEqual(["feedback"]);
  });
  it("merges remote events by id, as sent, ignoring duplicates and junk", async () => {
    const log = counterLog();
    const seen: string[] = [];
    log.subscribe((o) => seen.push(o));
    const local = (await log.record("drill_attempt", drill))!;
    const remote = { id: "r1", kind: "feedback", at: 50, payload: { target: "task", id: "t", value: "ok" } };
    const added = await log.mergeRemote([remote, remote, { ...local }, { bad: true }, null]);
    expect(added).toBe(1);
    expect(await log.mergeRemote([remote])).toBe(0);
    expect(await log.count()).toBe(2);
    expect((await log.unsent()).map((e) => e.id)).toEqual([local.id]);
    expect(seen).toEqual(["local", "cloud"]);
  });
});
