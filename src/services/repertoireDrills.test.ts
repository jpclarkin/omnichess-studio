import { afterEach, describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import { buildOpeningTree } from "./openingTree";
import { parseRepertoire } from "./repertoire";
import {
  buildRepertoireDrills, dueRepertoireDrills, isRepertoireAnswer, isRepertoireId, loadRepertoireProgress, MAX_REPERTOIRE_DRILLS,
  recordRepertoireAttempt, REP_PROGRESS_KEY, repertoireDrillId, drillPositionLabel, repertoireTabLabel,
} from "./repertoireDrills";
import { loadDrillProgress, recordDrillAttempt, scheduleNext, solvedThisWeek } from "./coachPlan";
import { computePracticeStats, indexMistakes } from "./progress";
import type { GameRecord, Outcome } from "./gameTypes";
import type { PracticeEvent } from "./practiceLog";
import { shapePayload } from "./practiceLog";
import { buildSession, parseToday, stepsOf, recordDrill, progressLabel, repertoireLeft } from "./todaySession";

function game(id: string, sans: string[], color: "w" | "b", outcome: Outcome): GameRecord {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return {
    id, platform: "local", url: "", endTime: Number(id.replace(/\D/g, "")) || 1, timeClass: "blitz", initialSeconds: 300,
    rated: true, white: { name: "me", rating: 1500 }, black: { name: "them", rating: 1500 }, playerColor: color,
    outcome, termination: "", eco: null, openingName: null, pgn: c.pgn(), analysis: null,
  };
}
const mem = () => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  return m;
};
afterEach(() => vi.unstubAllGlobals());

const PGN = "1. e4 e5 2. Nf3 (2. Bc4) 2... Nc6 3. Bb5 *";

describe("buildRepertoireDrills", () => {
  const idx = parseRepertoire(PGN, "w").index;
  it("makes a drill per user-turn position with all accepted moves", () => {
    const d = buildRepertoireDrills(idx, "w");
    expect(d.map((x) => x.answers)).toEqual([["e4"], ["Nf3", "Bc4"], ["Bb5"]]);
    expect(d.every((x) => x.id.startsWith("rep:w:w|"))).toBe(true);
    expect(d[1].lineSan).toEqual(["e4", "e5"]);
    expect(d[1].id).toBe(repertoireDrillId("w", d[1].key));
    expect(isRepertoireAnswer(d[1], "Bc4")).toBe(true);
    expect(isRepertoireAnswer(d[1], "d4")).toBe(false);
    expect(isRepertoireId(d[0].id)).toBe(true);
  });
  it("black repertoire: only black-to-move positions", () => {
    const b = buildRepertoireDrills(parseRepertoire("1. e4 e5 2. Nf3 Nc6 *", "b").index, "b");
    expect(b.map((x) => x.answers)).toEqual([["e5"], ["Nc6"]]);
  });
  it("orders deviations first (most games), then reached positions, then the rest by depth", () => {
    const tree = buildOpeningTree([
      game("g1", ["e4", "e5", "Nf3", "Nc6", "Bc4"], "w", "loss"),
      game("g2", ["e4", "e5", "Nf3", "Nc6", "Bc4"], "w", "win"),
      game("g3", ["e4", "e5", "Nc3"], "w", "draw"),
    ]);
    const rep = parseRepertoire("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 *", "w").index;
    const d = buildRepertoireDrills(rep, "w", tree);
    expect(d.map((x) => x.answers[0])).toEqual(["Bb5", "Nf3", "e4", "Ba4"]);
    expect(d[0].leftGames).toBe(2);
    expect(d[1].leftGames).toBe(1);
    expect(d[2].leftGames).toBe(0);
    expect(d[2].reachedGames).toBe(3);
    expect(d[3].reachedGames).toBe(0);
  });
  it("caps the pool (default 400, keeping the highest priority)", () => {
    expect(MAX_REPERTOIRE_DRILLS).toBe(400);
    const rep = parseRepertoire("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 *", "w").index;
    const tree = buildOpeningTree([game("g1", ["e4", "e5", "Nc3"], "w", "loss")]);
    const d = buildRepertoireDrills(rep, "w", tree, 2);
    expect(d.map((x) => x.answers[0])).toEqual(["Nf3", "e4"]);
  });
  it("re-import: ids are stable; vanished positions drop, progress for them stays harmlessly", () => {
    mem();
    const before = buildRepertoireDrills(idx, "w");
    recordRepertoireAttempt(before[2].id, true, 1000);
    const after = buildRepertoireDrills(parseRepertoire("1. e4 e5 2. Nf3 Nc6 *", "w").index, "w");
    expect(after.map((d) => d.id)).toEqual(before.slice(0, 2).map((d) => d.id));
    expect(loadRepertoireProgress()[before[2].id].attempts).toBe(1);
    expect(dueRepertoireDrills(after, loadRepertoireProgress(), 5000)).toHaveLength(2);
  });
});

describe("scheduling and isolation", () => {
  it("scheduleNext matches Leitner boxes 1,2,4,8,16 days and resets on a miss", () => {
    const day = 86_400_000;
    let p = scheduleNext(undefined, true, 0);
    expect([p.box, p.dueAt]).toEqual([1, 2 * day]);
    p = scheduleNext(p, true, 0);
    expect(p.dueAt).toBe(4 * day);
    p = scheduleNext(p, false, 0);
    expect([p.box, p.dueAt, p.attempts, p.solved]).toEqual([0, day, 2 + 1, 2]);
  });
  it("rep progress uses its own key and never touches mistake progress", () => {
    const m = mem();
    recordRepertoireAttempt("rep:w:w|x", true);
    expect(m.has(REP_PROGRESS_KEY)).toBe(true);
    expect(loadDrillProgress()).toEqual({});
    recordDrillAttempt("g#1", true);
    expect(Object.keys(loadRepertoireProgress())).toEqual(["rep:w:w|x"]);
    expect(Object.keys(loadDrillProgress())).toEqual(["g#1"]);
  });
  it("due: never tried or dueAt <= now", () => {
    const d = buildRepertoireDrills(parseRepertoire(PGN, "w").index, "w");
    const prog = { [d[0].id]: scheduleNext(undefined, true, 0), [d[1].id]: scheduleNext(undefined, false, 0) };
    expect(dueRepertoireDrills(d, prog, 3 * 86_400_000).map((x) => x.id)).toEqual(d.map((x) => x.id));
    expect(dueRepertoireDrills(d, prog, 1000).map((x) => x.id)).toEqual([d[2].id]);
  });
  it("the plan's weekly count ignores rep ids unless they are asked for", () => {
    expect(solvedThisWeek({ "rep:w:w|x": { ...scheduleNext(undefined, true, Date.now()), lastSolvedAt: Date.now() } }, new Set(["g#1"]), "2020-01-06")).toBe(0);
  });
});

describe("practice log", () => {
  const ev = (drillId: string): PracticeEvent => ({ id: drillId, kind: "drill_attempt", at: 1, payload: { drillId, correct: true, firstTry: true, hintsUsed: 0, ms: 1000, revealed: false, source: "repertoire" } });
  it("keeps source: repertoire and drops other values", () => {
    const p = { drillId: "rep:w:w|x", correct: true, firstTry: true, hintsUsed: 0, ms: 5, revealed: false };
    expect(shapePayload("drill_attempt", { ...p, source: "repertoire" })?.source).toBe("repertoire");
    expect(shapePayload("drill_attempt", { ...p, source: "x" } as never)).not.toHaveProperty("source");
    expect(shapePayload("drill_attempt", p)).not.toHaveProperty("source");
  });
  it("practice stats ignore rep ids", () => {
    const mistakes = indexMistakes([{ id: "g#1", type: "hung_material", timeTrouble: false, scoreBefore: null, color: "w" } as never], []);
    const s = computePracticeStats([ev("rep:w:w|x"), ev("rep:b:b|y")], "hung_material", mistakes);
    expect(s.attempts).toBe(0);
  });
});

describe("Today repertoire step", () => {
  const now = new Date(2026, 11, 11, 10).getTime();
  const reps = Array.from({ length: 8 }, (_, i) => `rep:w:k${i}`);
  it("adds up to 5 repertoire drills after the mistake drills and before tasks", () => {
    const s = buildSession({ now, dueIds: ["a", "b"], repDueIds: reps, tasks: [{ id: "t", title: "T", kind: "resource" }] });
    expect(s.repIds).toHaveLength(5);
    expect(stepsOf(s).map((x) => x.id)).toEqual(["drills", "repertoire", "t", "summary"]);
    expect(progressLabel({ ...s, stepIndex: 1 })).toContain("5 drills left");
  });
  it("no step without due repertoire drills; works with no mistake drills", () => {
    expect(stepsOf(buildSession({ now, dueIds: ["a"], tasks: [] })).map((x) => x.id)).toEqual(["drills", "summary"]);
    expect(stepsOf(buildSession({ now, dueIds: [], repDueIds: reps, tasks: [] })).map((x) => x.id)).toEqual(["repertoire", "summary"]);
  });
  it("records rep attempts, survives parse, rejects non-rep ids", () => {
    let s = buildSession({ now, dueIds: [], repDueIds: reps, tasks: [] });
    s = recordDrill(s, reps[0], { correct: true, solved: true });
    expect(repertoireLeft(s)).toBe(4);
    const back = parseToday(JSON.stringify({ ...s, repIds: [...reps.slice(0, 2), "g#9"] }), now)!;
    expect(back.repIds).toEqual(reps.slice(0, 2));
    expect(parseToday(JSON.stringify({ ...s, repIds: undefined }), now)!.repIds).toBeUndefined();
  });
});

describe("R13-11 labels", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  it("names the standard start position", () => {
    expect(drillPositionLabel({ fen: start, lineSan: [] })).toBe("Starting position");
    expect(drillPositionLabel({ fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1", lineSan: [] })).toBe("Position from your repertoire");
    expect(drillPositionLabel({ fen: start, lineSan: ["e4"] })).toBeNull();
  });
  it("says drills and due in the colour tab", () => {
    expect(repertoireTabLabel("w", 7, 3)).toBe("White (7 drills, 3 due)");
    expect(repertoireTabLabel("b", 1, 0)).toBe("Black (1 drill, 0 due)");
  });
});
