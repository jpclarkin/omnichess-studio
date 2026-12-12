import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  applyGuessToSequence, endHeadline, isTerminal, matchedLine, MAX_SEQUENCE_PLIES, missNote, nextGuessInfo, promptText, sequencePlies, sequenceRecord, startSequence, stopSequence,
} from "./engineMatchSequence";

const ok = { status: "ok" as const, matched: true };
const miss = { status: "ok" as const, matched: false };
const play = (s: ReturnType<typeof startSequence>, san: string, r: { status: "ok" | "engine_unavailable"; matched: boolean } = ok) => {
  const g = new Chess(s.fen);
  const m = g.move(san);
  return applyGuessToSequence(s, { uci: m.from + m.to + (m.promotion ?? ""), san: m.san }, r);
};

describe("sequence state machine", () => {
  it("a match advances with the USER's move and alternates the side to ask", () => {
    let s = startSequence(new Chess().fen());
    expect(nextGuessInfo(s)).toEqual({ seqIndex: 1, side: "w", own: true });
    expect(promptText(s)).toBe("Your move?");
    s = play(s, "e4").state;
    expect(s.fen.split(" ")[1]).toBe("b");
    expect(nextGuessInfo(s)).toEqual({ seqIndex: 2, side: "b", own: false });
    expect(promptText(s)).toBe("Your opponent's best reply?");
    const o = play(s, "e5");
    expect(o.ended).toBe(false);
    expect(o.state.steps.map((x) => x.san)).toEqual(["e4", "e5"]);
    expect(nextGuessInfo(o.state)).toEqual({ seqIndex: 3, side: "w", own: true });
  });
  it("continues from the user's near-best move, not the engine's", () => {
    const s = startSequence(new Chess().fen());
    const o = play(s, "d4"); // judged a match by the caller, whatever the engine's top was
    expect(new Chess(o.state.fen).history().length).toBe(0);
    expect(o.state.fen).toContain("3P4");
  });
  it("a miss ends the sequence, keeps the position, and records the missed move", () => {
    let s = play(play(startSequence(new Chess().fen()), "e4").state, "e5").state;
    s = play(s, "Nf3").state;
    const o = play(s, "a6", miss);
    expect(o.ended).toBe(true);
    expect(o.state).toMatchObject({ end: "miss", missSan: "a6", fen: s.fen });
    expect(sequenceRecord(o.state)).toBe("Your sequence: 1. e4 e5 2. Nf3 (all matched) — missed at 2... a6");
    expect(sequencePlies(o.state).map((p) => [p.label, p.matched, p.own])).toEqual([["1. e4", true, true], ["1... e5", true, false], ["2. Nf3", true, true], ["2... a6", false, false]]);
  });
  it("describes the kind of miss from the side that was missed", () => {
    const start = startSequence(new Chess().fen());
    expect(missNote(play(start, "a3", miss).state)).toBe("You missed the best first move.");
    const one = play(start, "e4").state;
    expect(missNote(play(one, "a6", miss).state)).toMatch(/missed the opponent's best defence/);
    const two = play(one, "e5").state;
    expect(missNote(play(two, "a3", miss).state)).toMatch(/missed your own best continuation/);
    expect(missNote(two)).toBeNull();
  });
  it("stop needs at least one match and ends with every ply matched", () => {
    const start = startSequence(new Chess().fen());
    expect(stopSequence(start).end).toBeNull();
    const s = stopSequence(play(start, "e4").state);
    expect(s.end).toBe("stop");
    expect(sequenceRecord(s)).toBe("Your sequence: 1. e4 (all matched)");
    expect(matchedLine(s)).toBe("1. e4");
    expect(missNote(s)).toBeNull();
    expect(endHeadline("stop", 1)).toContain("1 ply matched");
  });
  it("an unavailable engine ends the sequence without a match", () => {
    const o = play(startSequence(new Chess().fen()), "e4", { status: "engine_unavailable", matched: false });
    expect(o).toMatchObject({ ended: true, state: { end: "unavailable", steps: [] } });
  });
  it("ends on checkmate (terminal) with the mating move kept", () => {
    let s = startSequence(new Chess().fen());
    for (const san of ["f3", "e5", "g4"]) s = play(s, san).state;
    const o = play(s, "Qh4#");
    expect(o).toMatchObject({ ended: true, state: { end: "terminal" } });
    expect(o.state.steps).toHaveLength(4);
    expect(isTerminal(o.state.fen)).toBe(true);
  });
  it("ends when fewer than two legal moves remain", () => {
    // Black king in the corner with one legal move after Qb6... build: white to move, after the move black has exactly one reply
    const fen = "7k/8/5K2/8/8/8/8/6Q1 w - - 0 1";
    const o = play(startSequence(fen), "Qg6");
    expect(new Chess(o.state.fen).moves().length).toBeLessThan(2);
    expect(o.state.end).toBe("terminal");
  });
  it("ends at the ply cap", () => {
    let s = startSequence(new Chess().fen());
    const shuffle = ["Nf3", "Nf6", "Ng1", "Ng8"];
    let i = 0;
    while (!s.end) {
      s = play(s, shuffle[i++ % 4]).state;
      expect(i).toBeLessThanOrEqual(MAX_SEQUENCE_PLIES);
    }
    expect(s.end).toBe("cap");
    expect(s.steps).toHaveLength(MAX_SEQUENCE_PLIES);
  });
  it("a finished sequence ignores further guesses", () => {
    const s = stopSequence(play(startSequence(new Chess().fen()), "e4").state);
    expect(applyGuessToSequence(s, { uci: "e7e5", san: "e5" }, ok)).toEqual({ state: s, ended: true });
  });
});
