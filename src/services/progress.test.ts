import { describe, expect, it } from "vitest";
import type { GameRecord } from "./gameTypes";
import type { MistakeExample } from "./insights";
import type { PracticeEvent } from "./practiceLog";
import {
  GRADUATION_THRESHOLDS, MIN_WINDOW_GAMES, analyzedGamesSince, computeAllProgress, computeAreaProgress, computePracticeStats, describeProgress,
  graduationStatus, indexMistakes, priorityAnchor, progressProfileLine, tCritical90, transferFlag, wilsonInterval, type AreaProgress,
} from "./progress";

const HANG_FEN = "4k3/8/8/4p3/3Q4/8/8/4K3 b - - 0 1";
const TACTIC_FEN = "4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

interface Spec {
  tc?: GameRecord["timeClass"];
  own?: number;
  hung?: number;
  missed?: number;
  mates?: number;
  positional?: number;
  /** own moves in the endgame phase and how many of them are mistakes */
  endgame?: number;
  endgameMistakes?: number;
  /** own moves with a clock and how many are in time trouble (clock 3s on a 300s game) */
  clocked?: number;
  tt?: number;
  /** own moves played from a decided position (eval +900) */
  decided?: number;
  accuracy?: number;
  outcome?: GameRecord["outcome"];
  winning?: boolean;
  expectedEval?: number;
  end?: number;
}

function game(i: number, s: Spec = {}): GameRecord {
  const own = s.own ?? 40;
  const kinds: string[] = [];
  const push = (k: string, n = 0) => { for (let j = 0; j < n; j++) kinds.push(k); };
  push("hung", s.hung); push("missed", s.missed); push("mate", s.mates); push("pos", s.positional);
  push("egm", s.endgameMistakes);
  push("decided", s.decided);
  while (kinds.length < own) kinds.push("good");
  const moves: unknown[] = [];
  let clocked = s.clocked ?? 0, tt = s.tt ?? 0, eg = s.endgame ?? 0;
  kinds.slice(0, own).forEach((k, idx) => {
    const ply = idx * 2 + 1;
    const base: Record<string, unknown> = {
      ply, moveNumber: idx + 1, color: "w", san: "Kf1", from: "e1", to: "f1", fenBefore: START, fenAfter: START, evalBefore: 20, evalAfter: 20,
      scoreBefore: { cp: 20, mate: null }, scoreAfter: { cp: 20, mate: null }, grade: "good", bestMoveSan: "Nf3", explanation: "", winDrop: 0, accuracy: s.accuracy ?? 90, phase: "middlegame",
    };
    if (k === "hung") Object.assign(base, { grade: "blunder", fenAfter: HANG_FEN, replyLineUci: ["e5d4"], winDrop: 0.3, san: "Qd4" });
    if (k === "missed") Object.assign(base, { grade: "blunder", fenBefore: TACTIC_FEN, bestLineSan: ["Qxd5+"], bestMoveSan: "Qxd5+", winDrop: 0.2 });
    if (k === "mate") Object.assign(base, { grade: "blunder", scoreAfter: { cp: 0, mate: -3 }, winDrop: 0.5 });
    if (k === "pos") Object.assign(base, { grade: "mistake", winDrop: 0.1 });
    if (k === "egm") Object.assign(base, { grade: "mistake", phase: "endgame", winDrop: 0.1 });
    if (k === "decided") Object.assign(base, { evalBefore: 900, scoreBefore: { cp: 900, mate: null }, evalAfter: 900, scoreAfter: { cp: 900, mate: null } });
    if (k !== "egm" && eg > 0 && (k === "good")) { base.phase = "endgame"; eg--; }
    if (clocked > 0) { base.clock = tt > 0 ? 3 : 200; clocked--; if (tt > 0) tt--; }
    moves.push(base);
    moves.push({ ...base, ply: ply + 1, color: "b", grade: "good", fenAfter: START, scoreBefore: { cp: 20, mate: null }, scoreAfter: { cp: 20, mate: null }, replyLineUci: undefined, bestLineSan: undefined, winDrop: 0, phase: "middlegame" });
  });
  // ply 24 eval for the opening metric
  const at24 = moves.find((m) => (m as { ply: number }).ply === 24) as Record<string, unknown> | undefined;
  if (at24 && s.expectedEval != null) Object.assign(at24, { scoreAfter: { cp: s.expectedEval, mate: null }, evalAfter: s.expectedEval });
  const winning = s.winning;
  if (winning) (moves[0] as Record<string, unknown>).evalAfter = 500;
  return {
    id: `g${i}`, platform: "lichess", url: "", endTime: s.end ?? 1_000_000 + i * 1000, timeClass: s.tc ?? "blitz", initialSeconds: 300, rated: true,
    white: { name: "me", rating: 1500 }, black: { name: "x", rating: 1500 }, playerColor: "w", outcome: s.outcome ?? "win", termination: "",
    eco: null, openingName: null, pgn: "",
    analysis: { moves, whiteAccuracy: s.accuracy ?? 90, blackAccuracy: 80, totalMoves: moves.length, gradeCounts: { w: {}, b: {} } } as never,
  } as GameRecord;
}

/** Games 0..n-1 in time order; spec may depend on the index. */
const series = (n: number, f: (i: number) => Spec, offset = 0) => Array.from({ length: n }, (_, i) => game(offset + i, { ...f(i) }));
const hungFor = (rates: number[]) => (i: number) => ({ hung: rates[i % rates.length] });

describe("metrics: counts and denominators", () => {
  it("hung material: mistakes per 100 own moves, with win-chance cost per game", () => {
    const games = series(50, () => ({ hung: 2, own: 40 }));
    const p = computeAreaProgress(games, "hung_material")!;
    expect(p.baseline.numerator).toBe(50);
    expect(p.baseline.denominator).toBe(1000);
    expect(p.baseline.rate).toBeCloseTo(5, 5);
    expect(p.current.games).toBe(25);
    expect(p.metric.lowerIsBetter).toBe(true);
    expect(p.metric.unit).toBe("per 100 moves");
    expect(p.secondary[0].current).toBeCloseTo(60, 5); // 2 x 0.3 win drop = 0.6 -> 60 points per game
    expect(p.verdict).toBe("no_clear_change");
  });

  it("missed tactics: opportunities are balanced-position own moves only", () => {
    // 8 of 40 moves come from a decided (+9) position and are not opportunities.
    const games = series(50, () => ({ missed: 2, decided: 8 }));
    const p = computeAreaProgress(games, "missed_tactic")!;
    expect(p.baseline.denominator).toBe(25 * 32);
    expect(p.baseline.numerator).toBe(50);
    expect(p.baseline.rate).toBeCloseTo((50 / 800) * 100, 5);
    expect(p.metric.label).toMatch(/balanced/);
  });

  it("mates: missed plus allowed per game", () => {
    const p = computeAreaProgress(series(40, () => ({ mates: 1 })), "mates")!;
    expect(p.current.rate).toBe(1);
    expect(p.current.denominator).toBe(20);
    expect(p.current.numerator).toBe(20);
    expect(p.metric.unit).toBe("per game");
  });

  it("opening: mean win probability at ply 24 per game, with the actual-minus-expected gap", () => {
    const games = series(40, (i) => ({ expectedEval: 0, outcome: i % 2 ? "win" : "loss" }));
    const p = computeAreaProgress(games, "opening")!;
    expect(p.current.rate).toBeCloseTo(50, 3);
    expect(p.current.denominator).toBe(20);
    expect(p.metric.lowerIsBetter).toBe(false);
    expect(p.secondary[0].current).toBeCloseTo(0, 0); // 10 wins, 10 losses = 50% vs 50% expected
  });

  it("endgame: mistakes per 100 own endgame moves", () => {
    const p = computeAreaProgress(series(40, () => ({ endgame: 10, endgameMistakes: 2 })), "endgame")!;
    expect(p.current.denominator).toBe(20 * 12);
    expect(p.current.numerator).toBe(40);
    expect(p.current.rate).toBeCloseTo((40 / 240) * 100, 5);
  });

  it("positional: positional mistakes per 100 own moves", () => {
    const p = computeAreaProgress(series(40, () => ({ positional: 4 })), "positional")!;
    expect(p.current.numerator).toBe(80);
    expect(p.current.denominator).toBe(800);
    expect(p.current.rate).toBeCloseTo(10, 5);
  });

  it("time trouble: share of clocked moves in time trouble, and share of mistakes in time trouble", () => {
    const p = computeAreaProgress(series(40, () => ({ clocked: 20, tt: 5, hung: 2 })), "time_trouble")!;
    expect(p.current.denominator).toBe(20 * 20);
    expect(p.current.numerator).toBe(100);
    expect(p.current.rate).toBeCloseTo(25, 5);
    // hung moves come first in the move list, the first 5 clocked moves are the time-trouble ones: both hung moves are in it
    expect(p.secondary[0].current).toBeCloseTo(100, 5);
  });

  it("conversion: converted over winning games", () => {
    const games = series(40, (i) => ({ winning: true, outcome: i % 4 === 0 ? "loss" : "win" }));
    const p = computeAreaProgress(games, "conversion")!;
    expect(p.current.denominator).toBe(20);
    expect(p.current.numerator).toBe(15);
    expect(p.current.rate).toBeCloseTo(75, 5);
    expect(p.metric.lowerIsBetter).toBe(false);
  });

  it("overall: mean accuracy, with win chance lost per move", () => {
    const p = computeAreaProgress(series(40, () => ({ accuracy: 80, hung: 1 })), "overall")!;
    expect(p.current.rate).toBe(80);
    expect(p.secondary[0].current).toBeCloseTo((0.3 / 40) * 100, 5);
  });

  it("skips mistakes the engine's own top move flagged, like computeInsights", () => {
    const games = series(40, () => ({ hung: 2 }));
    for (const g of games) for (const m of g.analysis!.moves) if (m.grade === "blunder") Object.assign(m, { uci: "d4e5", bestMoveUci: "d4e5" });
    const p = computeAreaProgress(games, "hung_material")!;
    expect(p.current.numerator).toBe(0);
  });

  it("returns null for pattern areas, unknown ids and empty data", () => {
    const games = series(40, () => ({ hung: 1 }));
    expect(computeAreaProgress(games, "pattern:hung_material:abc")).toBeNull();
    expect(computeAreaProgress(games, "nonsense")).toBeNull();
    expect(computeAreaProgress([], "hung_material")).toBeNull();
    expect(computeAreaProgress([{ ...games[0], analysis: null }], "hung_material")).toBeNull();
    expect(computeAllProgress([])).toEqual([]);
  });
});

describe("windowing and anchoring", () => {
  it("current is the most recent window; baseline the window before, in time order regardless of input order", () => {
    const games = [...series(30, () => ({ hung: 4 })), ...series(30, () => ({ hung: 1 }), 30)].reverse();
    const p = computeAreaProgress(games, "hung_material", { window: 25 })!;
    expect(p.windowGames).toMatchObject({ baseline: 25, current: 25, window: 25, analyzedInTimeControl: 60 });
    expect(p.current.rate).toBeCloseTo(2.5, 5);
    expect(p.baseline.rate).toBeCloseTo((20 * 4 + 5 * 1) / (25 * 40) * 100, 5); // games 10..34: twenty at 4 hung, five at 1
    expect(p.baselineKind).toBe("previous_window");
    expect(p.current.from!).toBeGreaterThan(p.baseline.to!);
  });

  it("shrinks the window to half the games, with a floor of 15 each", () => {
    const p = computeAreaProgress(series(34, () => ({ hung: 1 })), "hung_material")!;
    expect(p.windowGames).toMatchObject({ baseline: 17, current: 17, window: 17 });
    expect(p.verdict).not.toBe("not_enough_data");
    const few = computeAreaProgress(series(29, () => ({ hung: 1 })), "hung_material")!;
    expect(few.verdict).toBe("not_enough_data");
    expect(few.gamesNeeded).toBe(1);
  });

  it("uses games before the anchor as the baseline when at least 15 are available", () => {
    const games = series(80, (i) => ({ hung: i < 40 ? 4 : 1 }));
    const anchorAt = games[40].endTime; // 40 games before it
    const p = computeAreaProgress(games, "hung_material", { anchorAt })!;
    expect(p.baselineKind).toBe("anchor");
    expect(p.baseline.rate).toBeCloseTo(10, 5);
    expect(p.baseline.to!).toBeLessThan(anchorAt);
    expect(p.current.rate).toBeCloseTo(2.5, 5);
    expect(p.verdict).toBe("improving");
  });

  it("falls back to the previous window when fewer than 15 games precede the anchor", () => {
    const games = series(60, () => ({ hung: 2 }));
    const p = computeAreaProgress(games, "hung_material", { anchorAt: games[10].endTime })!;
    expect(p.baselineKind).toBe("previous_window");
    expect(p.windowGames.baseline).toBe(25);
  });

  it("an anchor never lets the baseline overlap the current window", () => {
    const games = series(60, () => ({ hung: 2 }));
    const p = computeAreaProgress(games, "hung_material", { anchorAt: games[59].endTime + 1 })!;
    expect(p.baselineKind).toBe("anchor");
    expect(p.baseline.to!).toBeLessThan(p.current.from!);
  });

  it("builds a sparkline series ending at the current window", () => {
    const p = computeAreaProgress(series(80, (i) => ({ hung: i < 40 ? 4 : 1 })), "hung_material")!;
    expect(p.series.length).toBeGreaterThan(3);
    expect(p.series.length).toBeLessThanOrEqual(8);
    expect(p.series[p.series.length - 1].rate).toBeCloseTo(p.current.rate!, 5);
    expect(p.series[0].rate!).toBeGreaterThan(p.series[p.series.length - 1].rate!);
  });
});

describe("intervals and verdicts", () => {
  it("wilson interval and t critical sanity", () => {
    const w = wilsonInterval(5, 100)!;
    expect(w.lo).toBeLessThan(0.05);
    expect(w.hi).toBeGreaterThan(0.05);
    expect(wilsonInterval(0, 0)).toBeNull();
    expect(wilsonInterval(0, 50)!.lo).toBe(0);
    expect(tCritical90(14)).toBeCloseTo(1.761, 1);
    expect(tCritical90(1000)).toBeCloseTo(1.645, 1);
  });

  it("a 6% -> 4% change on small samples is no_clear_change", () => {
    // 15 games x 30 own moves = 450 opportunities per window: 27 hung (6%) vs 18 (4%)
    const games = series(30, (i) => ({ own: 30, hung: i < 15 ? (i < 12 ? 2 : 1) : i < 18 ? 2 : 1 }));
    const base = games.slice(0, 15).reduce((n, g) => n + g.analysis!.moves.filter((m) => m.grade === "blunder").length, 0);
    const p = computeAreaProgress(games, "hung_material")!;
    expect(p.windowGames.current).toBe(15);
    expect(p.baseline.numerator).toBe(base);
    expect(p.verdict).toBe("no_clear_change");
    expect(p.interval.difference!.lo).toBeLessThan(0);
    expect(p.interval.difference!.hi).toBeGreaterThan(0);
  });

  it("the same relative change on a large sample is improving", () => {
    // 25 games x 80 moves per window: 6% -> 4%
    const games = series(50, (i) => ({ own: 80, hung: i < 25 ? (i % 5 === 0 ? 4 : 5) : (i % 5 === 0 ? 4 : 3) }));
    const p = computeAreaProgress(games, "hung_material")!;
    expect(p.baseline.rate!).toBeGreaterThan(5.5);
    expect(p.current.rate!).toBeLessThan(4.5);
    expect(p.verdict).toBe("improving");
    expect(p.delta.absolute!).toBeLessThan(0);
    expect(p.delta.relative!).toBeLessThan(-0.2);
    expect(p.interval.difference!.hi).toBeLessThan(0);
    expect(p.effect.value!).toBeLessThan(0);
    expect(p.effect.kind).toBe("cohens_h");
  });

  it("a large increase is worse; a higher-is-better metric flips direction", () => {
    const worse = computeAreaProgress(series(50, (i) => ({ own: 80, hung: i < 25 ? 2 : 6 })), "hung_material")!;
    expect(worse.verdict).toBe("worse");
    const acc = computeAreaProgress(series(50, (i) => ({ accuracy: i < 25 ? 70 + (i % 5) : 85 + (i % 5) })), "overall")!;
    expect(acc.verdict).toBe("improving");
    expect(acc.effect.kind).toBe("cohens_d");
    const accDown = computeAreaProgress(series(50, (i) => ({ accuracy: i < 25 ? 85 + (i % 5) : 70 + (i % 5) })), "overall")!;
    expect(accDown.verdict).toBe("worse");
  });

  it("identical windows are no_clear_change, and tiny changes under the 10% floor never get a verdict", () => {
    const same = computeAreaProgress(series(50, () => ({ own: 80, hung: 4 })), "hung_material")!;
    expect(same.verdict).toBe("no_clear_change");
    expect(same.delta.absolute).toBe(0);
    // 100% vs 109%... 5.00 -> 4.6 per 100 on a huge sample is under 10% relative change
    const tiny = computeAreaProgress(series(200, (i) => ({ own: 200, hung: i < 100 ? 10 : (i % 25 === 0 ? 9 : 10) })), "hung_material", { window: 100 })!;
    expect(Math.abs(tiny.delta.relative!)).toBeLessThan(0.1);
    expect(tiny.verdict).toBe("no_clear_change");
  });

  it("a zero baseline with later events is judged on the interval (relative change undefined)", () => {
    const p = computeAreaProgress(series(50, (i) => ({ own: 80, hung: i < 25 ? 0 : 4 })), "hung_material")!;
    expect(p.baseline.rate).toBe(0);
    expect(p.delta.relative).toBeNull();
    expect(p.verdict).toBe("worse");
  });

  it("clustered mistakes widen the interval (moves in a game are not independent)", () => {
    const spread = computeAreaProgress(series(50, (i) => ({ own: 40, hung: i < 25 ? 2 : 1 })), "hung_material")!;
    const clustered = computeAreaProgress(series(50, (i) => ({ own: 40, hung: i % 2 ? 0 : i < 25 ? 4 : 2 })), "hung_material")!;
    const width = (p: AreaProgress) => p.interval.difference!.hi - p.interval.difference!.lo;
    expect(width(clustered)).toBeGreaterThan(width(spread));
  });
});

describe("data sufficiency", () => {
  it("not enough games reports how many more are needed", () => {
    const p = computeAreaProgress(series(20, () => ({ hung: 1 })), "hung_material")!;
    expect(p.verdict).toBe("not_enough_data");
    expect(p.gamesNeeded).toBe(10);
    expect(describeProgress(p)).toMatch(/needs about 10 more analyzed blitz games/);
  });

  it("enough games but too few opportunities is not_enough_data", () => {
    const p = computeAreaProgress(series(60, () => ({ endgame: 1, own: 40 })), "endgame")!;
    expect(p.verdict).toBe("not_enough_data");
    expect(p.gamesNeeded).toBeGreaterThan(0);
    const c = computeAreaProgress(series(60, () => ({ own: 40 })), "conversion")!;
    expect(c.verdict).toBe("not_enough_data");
  });
});

describe("time control class selection", () => {
  const mixed = () => [
    ...series(30, () => ({ tc: "rapid", hung: 1 })),
    ...series(60, (i) => ({ tc: "blitz", hung: i < 30 ? 4 : 1 }), 100),
    ...series(10, () => ({ tc: "bullet", hung: 9 }), 200),
  ];

  it("picks the class with the most analyzed games and says so", () => {
    const p = computeAreaProgress(mixed(), "hung_material")!;
    expect(p.timeControl).toEqual({ key: "blitz", label: "Blitz", auto: true });
    expect(p.windowGames.analyzedInTimeControl).toBe(60);
    expect(p.verdict).toBe("improving");
  });

  it("uses the selected time control when given, never mixing classes", () => {
    const p = computeAreaProgress(mixed(), "hung_material", { timeControl: "rapid" })!;
    expect(p.timeControl).toEqual({ key: "rapid", label: "Rapid", auto: false });
    expect(p.windowGames.analyzedInTimeControl).toBe(30);
    expect(p.current.rate).toBeCloseTo(2.5, 5);
    expect(computeAreaProgress(mixed(), "hung_material", { timeControl: "classical" })).toBeNull();
    expect(computeAreaProgress(mixed(), "hung_material", { timeControl: "all" })!.timeControl.auto).toBe(true);
  });

  it("breaks ties by the most recently played class", () => {
    const games = [...series(30, () => ({ tc: "rapid" })), ...series(30, () => ({ tc: "blitz" }), 100)];
    expect(computeAreaProgress(games, "hung_material")!.timeControl.key).toBe("blitz");
  });

  it("computeAllProgress covers every area from one pass and honours per-area anchors", () => {
    const games = series(80, (i) => ({ hung: i < 40 ? 4 : 1 }));
    const all = computeAllProgress(games, { anchors: { hung_material: games[40].endTime } });
    expect(all.map((a) => a.area)).toContain("overall");
    expect(all.find((a) => a.area === "hung_material")!.baselineKind).toBe("anchor");
    expect(all.find((a) => a.area === "positional")!.baselineKind).toBe("previous_window");
    expect(computeAllProgress(games, { areas: ["hung_material", "pattern:x:y"] })).toHaveLength(1);
  });
});

describe("graduation", () => {
  it("graduates only when the current and the previous window both pass the threshold", () => {
    expect(GRADUATION_THRESHOLDS.hung_material).toBeDefined();
    const low = computeAreaProgress(series(75, () => ({ hung: 0, own: 40 })), "hung_material")!;
    expect(graduationStatus(low)).toBe("graduated");
    const justNow = computeAreaProgress(series(75, (i) => ({ hung: i < 50 ? 3 : 0 })), "hung_material")!;
    expect(graduationStatus(justNow)).toBe("active");
    const high = computeAreaProgress(series(75, () => ({ hung: 3 })), "hung_material")!;
    expect(graduationStatus(high)).toBe("active");
  });

  it("needs a previous window and never graduates overall", () => {
    const p = computeAreaProgress(series(20, () => ({ hung: 0 })), "hung_material")!;
    expect(p.previous).toBeNull();
    expect(graduationStatus(p)).toBe("active");
    expect(graduationStatus(computeAreaProgress(series(75, () => ({ accuracy: 99 })), "overall")!)).toBe("active");
  });

  it("higher-is-better areas graduate above the threshold", () => {
    const p = computeAreaProgress(series(75, () => ({ winning: true, outcome: "win" })), "conversion")!;
    expect(graduationStatus(p)).toBe("graduated");
  });
});

describe("priorityAnchor", () => {
  const built = (at: number, focusIds: string[]): PracticeEvent => ({ id: `b${at}`, kind: "plan_built", at, payload: { weekKey: "w", focusIds } });
  it("is the earliest plan of the latest unbroken run that includes the area", () => {
    const ev = [built(10, ["hung_material"]), built(20, ["endgame"]), built(30, ["hung_material"]), built(40, ["hung_material", "endgame"])];
    expect(priorityAnchor("hung_material", ev)).toBe(30);
    expect(priorityAnchor("endgame", ev)).toBe(40);
    expect(priorityAnchor("opening", ev)).toBeNull();
  });
  it("falls back to the saved plan's timestamp", () => {
    const plan = { generatedAt: 99, focus: [{ id: "opening" }] } as never;
    expect(priorityAnchor("opening", [], plan)).toBe(99);
    expect(priorityAnchor("endgame", [], plan)).toBeNull();
  });
});

describe("practice stats and the transfer flag", () => {
  const mistake = (id: string, type: MistakeExample["type"], extra: Partial<MistakeExample> = {}) => ({ id, type, timeTrouble: false, scoreBefore: null, color: "w", ...extra }) as MistakeExample;
  const mistakes = indexMistakes(
    Array.from({ length: 60 }, (_, i) => mistake(`g#${i}`, "hung_material")),
    [mistake("o#1", "endgame"), mistake("t#1", "hung_material", { timeTrouble: true })],
  );
  const attempt = (i: number, firstTry: boolean, id = `g#${i % 60}`): PracticeEvent => ({
    id: `a${i}`, kind: "drill_attempt", at: 1000 + i, payload: { drillId: id, correct: firstTry, firstTry, hintsUsed: 0, ms: 30_000, revealed: false },
  });

  it("first-try accuracy over the last N attempts vs the N before, minutes and distinct drills", () => {
    const ev = Array.from({ length: 40 }, (_, i) => attempt(i, i < 20 ? i % 2 === 0 : i % 4 !== 0));
    const s = computePracticeStats(ev, "hung_material", mistakes);
    expect(s.attempts).toBe(40);
    expect(s.drills).toBe(40);
    expect(s.minutes).toBeCloseTo(20, 5);
    expect(s.previous!.accuracy).toBeCloseTo(0.5, 5);
    expect(s.recent!.accuracy).toBeCloseTo(0.75, 5);
    expect(s.improvementPoints).toBeCloseTo(25, 5);
    expect(s.since).toBe(1000);
  });

  it("ignores other areas, unknown drills and non-drill events; counts engine-match by phase", () => {
    const ev: PracticeEvent[] = [
      attempt(0, true), attempt(1, true, "o#1"), attempt(2, true, "missing#1"),
      { id: "p", kind: "puzzle_attempt", at: 5, payload: { puzzleId: "x", correct: true, hintsUsed: 0, ms: 1, theme: "", rating: 1 } },
      { id: "m1", kind: "engine_match", at: 6, payload: { matched: true, strict: false, goal: 3, streak: 1, source: "game", phase: "endgame", ms: 1 } },
      { id: "m2", kind: "engine_match", at: 7, payload: { matched: false, strict: false, goal: 3, streak: 0, source: "game", phase: "endgame", ms: 1 } },
    ];
    expect(computePracticeStats(ev, "hung_material", mistakes).attempts).toBe(1);
    const eg = computePracticeStats(ev, "endgame", mistakes);
    expect(eg.attempts).toBe(1);
    expect(eg.engineMatch).toEqual({ attempts: 2, matched: 1 });
    expect(computePracticeStats(ev, "hung_material", mistakes).engineMatch).toBeNull();
    expect(computePracticeStats(ev, "time_trouble", mistakes).attempts).toBe(0);
    expect(computePracticeStats([], "hung_material", mistakes)).toMatchObject({ attempts: 0, accuracy: null, recent: null, improvementPoints: null });
  });

  it("flags 'practising but not yet transferring' only when all conditions hold", () => {
    const ev = Array.from({ length: 40 }, (_, i) => attempt(i, i < 20 ? i % 2 === 0 : i % 4 !== 0));
    const s = computePracticeStats(ev, "hung_material", mistakes);
    const flat = { verdict: "no_clear_change" } as const;
    expect(transferFlag(s, flat, 30)).toBe(true);
    expect(transferFlag(s, { verdict: "worse" }, 45)).toBe(true);
    expect(transferFlag(s, { verdict: "improving" }, 60)).toBe(false);
    expect(transferFlag(s, { verdict: "not_enough_data" }, 60)).toBe(false);
    expect(transferFlag(s, flat, 29)).toBe(false);
    const small = computePracticeStats(ev.slice(0, 18), "hung_material", mistakes);
    expect(transferFlag(small, flat, 60)).toBe(false);
    const noGain = computePracticeStats(Array.from({ length: 40 }, (_, i) => attempt(i, i % 2 === 0)), "hung_material", mistakes);
    expect(transferFlag(noGain, flat, 60)).toBe(false);
  });

  it("counts analyzed games since a time, optionally in one time control", () => {
    const games = [...series(5, () => ({ tc: "blitz" })), ...series(5, () => ({ tc: "rapid" }), 10), { ...game(99), analysis: null }];
    expect(analyzedGamesSince(games, games[0].endTime)).toBe(10);
    expect(analyzedGamesSince(games, games[0].endTime, "rapid")).toBe(5);
    expect(analyzedGamesSince(games, null)).toBe(0);
  });
});

describe("text", () => {
  it("describes progress in one plain sentence", () => {
    const p = computeAreaProgress(series(50, (i) => ({ own: 80, hung: i < 25 ? 4 : 2 })), "hung_material")!;
    expect(describeProgress(p)).toBe("Hanging pieces: 5.0 -> 2.5 per 100 moves over your last 25 blitz games (clear improvement)");
  });

  it("profile line names the clearest improving and worsening areas only", () => {
    const games = series(50, (i) => ({ own: 80, hung: i < 25 ? 4 : 1, positional: i < 25 ? 1 : 5 }));
    const line = progressProfileLine(computeAllProgress(games))!;
    expect(line).toMatch(/^Measured progress \(last 25 vs previous 25 blitz games\): improving: hanging pieces 5\.0 to 1\.\d per 100 moves; worse: positional play/);
    expect(progressProfileLine(computeAllProgress(series(60, () => ({ hung: 1 }))))).toBeNull();
    expect(progressProfileLine(computeAllProgress(series(20, (i) => ({ hung: i < 10 ? 4 : 0 }))))).toBeNull();
    expect(MIN_WINDOW_GAMES).toBe(15);
  });
});
