import { describe, expect, it } from "vitest";
import {
  biggestSwingText, currentItem, effectsOf, flowReducer, initFlow, isAnswered, judgeCandidate, mistakeKey, MAX_TRIES, missesText,
  stepHeader, summarize, summaryHeadline, type FlowAction, type FlowItem, type FlowState,
} from "./reviewMistakesFlow";

const items: FlowItem[] = [
  { id: "g#1", type: "hung_material", phase: "opening", winDrop: 0.2, moveNumber: 1 },
  { id: "g#5", type: "positional", phase: "middlegame", winDrop: 0.24, moveNumber: 17 },
  { id: "g#9", type: "hung_material", phase: "middlegame", winDrop: 0.12, moveNumber: 5 },
];
const run = (s: FlowState, ...a: FlowAction[]) => a.reduce(flowReducer, s);
const start = () => initFlow(items.map((i) => i.id));

describe("walkthrough reducer", () => {
  it("steps next / prev and finishes on the summary", () => {
    let s = start();
    s = run(s, { type: "next" }, { type: "next" });
    expect(s.index).toBe(2);
    expect(s.done).toBe(false);
    s = run(s, { type: "next" });
    expect(s.done).toBe(true);
    s = run(s, { type: "prev" });
    expect(s).toMatchObject({ done: false, index: 2 });
    expect(run(start(), { type: "prev" }).index).toBe(0);
  });
  it("first-try correct", () => {
    const s = run(start(), { type: "attempt", correct: true });
    expect(currentItem(s)).toEqual({ status: "found", tries: 1, firstTry: true, recorded: true });
  });
  it(`reveals after ${MAX_TRIES} wrong tries; a later move is ignored`, () => {
    let s = run(start(), { type: "attempt", correct: false });
    expect(currentItem(s)).toMatchObject({ status: "open", tries: 1, firstTry: false });
    s = run(s, { type: "attempt", correct: false });
    expect(currentItem(s)).toMatchObject({ status: "revealed", tries: 2 });
    expect(run(s, { type: "attempt", correct: true })).toEqual(s);
  });
  it("a correct second try is found but not first-try", () => {
    const s = run(start(), { type: "attempt", correct: false }, { type: "attempt", correct: true });
    expect(currentItem(s)).toMatchObject({ status: "found", firstTry: false });
  });
  it("reveal without trying counts as a miss", () => {
    const s = run(start(), { type: "reveal" });
    expect(currentItem(s)).toEqual({ status: "revealed", tries: 0, firstTry: false, recorded: true });
    expect(isAnswered(currentItem(s))).toBe(true);
  });
  it("skip marks the item and moves on; skipping the last opens the summary; answered items are not re-marked", () => {
    let s = run(start(), { type: "skip" });
    expect(s.items["g#1"].status).toBe("skipped");
    expect(s.index).toBe(1);
    s = run(s, { type: "reveal" }, { type: "skip" });
    expect(s.items["g#5"].status).toBe("revealed");
    s = run(s, { type: "skip" });
    expect(s.done).toBe(true);
  });
  it("a skipped item can still be answered later", () => {
    const s = run(start(), { type: "skip" }, { type: "prev" }, { type: "attempt", correct: true });
    expect(s.items["g#1"]).toMatchObject({ status: "found", firstTry: true });
  });
});

describe("recording effects (same rules as drills)", () => {
  const st = (p: Partial<ReturnType<typeof currentItem> & object> = {}) => ({ status: "open" as const, tries: 0, firstTry: null, recorded: false, ...p });
  it("scores the first result once, solves on any correct", () => {
    const a = st();
    const wrong = { ...a, tries: 1, firstTry: false, recorded: true };
    const found = { ...wrong, status: "found" as const, tries: 2 };
    expect(effectsOf(a, wrong)).toEqual({ attempt: { correct: false, firstTry: false, revealed: false }, solved: false });
    expect(effectsOf(wrong, found)).toEqual({ attempt: null, solved: true });
    expect(effectsOf(a, { ...a, status: "found", tries: 1, firstTry: true, recorded: true })).toEqual({ attempt: { correct: true, firstTry: true, revealed: false }, solved: true });
  });
  it("reveal before trying is a recorded miss; revisiting an answered item records nothing", () => {
    const rev = { status: "revealed" as const, tries: 0, firstTry: false, recorded: true };
    expect(effectsOf(st(), rev)).toEqual({ attempt: { correct: false, firstTry: false, revealed: true }, solved: false });
    expect(effectsOf(rev, rev)).toEqual({ attempt: null, solved: false });
    expect(effectsOf(null, rev)).toEqual({ attempt: null, solved: false });
  });
  it("end to end through the reducer: one record per item", () => {
    let s = start();
    const calls: string[] = [];
    for (const a of [{ type: "attempt", correct: false }, { type: "attempt", correct: true }, { type: "reveal" }] as FlowAction[]) {
      const before = currentItem(s);
      s = flowReducer(s, a);
      const fx = effectsOf(before, currentItem(s));
      if (fx.attempt) calls.push(`attempt:${fx.attempt.correct}`);
      if (fx.solved) calls.push("solved");
    }
    expect(calls).toEqual(["attempt:false", "solved"]);
  });
});

describe("judgeCandidate (injected checker)", () => {
  const item = { playedSan: "a3", bestSan: "e4", color: "w" as const, scoreBefore: { cp: 50, mate: null } };
  const never = async () => {
    throw new Error("engine must not run");
  };
  it("accepts the best move and the deeper target without the engine", async () => {
    expect((await judgeCandidate({ item, targetSan: "d4", candidateSan: "e4", winChanceAfter: never })).kind).toBe("best");
    expect((await judgeCandidate({ item, targetSan: "d4", candidateSan: "d4", winChanceAfter: never })).ok).toBe(true);
  });
  it("rejects the game move without the engine", async () => {
    const v = await judgeCandidate({ item, targetSan: "e4", candidateSan: "a3", winChanceAfter: never });
    expect(v).toMatchObject({ kind: "played", ok: false });
  });
  it("accepts a move within the drill tolerance, rejects a worse one, tolerates a missing engine", async () => {
    const target = 1 / (1 + Math.exp(-0.00368208 * 50));
    const mk = (got: number | null) => judgeCandidate({ item, targetSan: "e4", candidateSan: "Nf3", winChanceAfter: async () => got });
    expect((await mk(target - 0.02)).kind).toBe("alt");
    expect((await mk(target - 0.2)).kind).toBe("worse");
    expect((await mk(null)).kind).toBe("unchecked");
  });
});

describe("summary", () => {
  it("counts first-try finds and lists the misses", () => {
    let s = start();
    s = run(s, { type: "attempt", correct: true }, { type: "next" }); // 1 first try
    s = run(s, { type: "attempt", correct: false }, { type: "attempt", correct: true }, { type: "next" }); // found later
    s = run(s, { type: "skip" }); // skipped, finishes
    expect(s.done).toBe(true);
    const sum = summarize(s, items);
    expect(sum).toMatchObject({ total: 3, firstTry: 1, solvedLater: 1, revealed: 0, skipped: 1 });
    expect(sum.misses.map((m) => m.id)).toEqual(["g#5", "g#9"]);
    expect(summaryHeadline(sum)).toBe("You found 1 of 3 on the first try");
    expect(missesText(sum)).toBe("Missed: 1 positional / planning error, 1 left material en prise. By phase: 2 middlegame.");
    expect(biggestSwingText(sum.biggest)).toBe("Biggest swing: move 17 (-24% win chance)");
  });
  it("has nothing to list when everything was found first try", () => {
    const sum = summarize(start(), []);
    expect(sum.biggest).toBeNull();
    expect(biggestSwingText(null)).toBe("");
    expect(missesText({ missTypes: [], missPhases: [] })).toBe("");
  });
  it("header", () => {
    expect(stepHeader(1, 5, { moveNumber: 17, phase: "middlegame" }, "Blunder")).toBe("Mistake 2 of 5 - move 17, middlegame - Blunder");
  });
});

describe("keys", () => {
  const ev = (key: string, o: Partial<Parameters<typeof mistakeKey>[0]> = {}) => mistakeKey({ key, ctrlKey: false, metaKey: false, altKey: false, target: { tagName: "BODY" }, ...o });
  it("maps N / P / Enter / Esc", () => {
    expect([ev("n"), ev("P"), ev("Enter"), ev("Escape"), ev("x")]).toEqual(["next", "prev", "reveal", "exit", null]);
  });
  it("leaves typing, modifiers and a focused button's Enter alone", () => {
    expect(ev("n", { target: { tagName: "TEXTAREA" } })).toBeNull();
    expect(ev("n", { ctrlKey: true })).toBeNull();
    expect(ev("Enter", { target: { tagName: "BUTTON" } })).toBeNull();
    expect(ev("Escape", { target: { tagName: "BUTTON" } })).toBe("exit");
  });
});
