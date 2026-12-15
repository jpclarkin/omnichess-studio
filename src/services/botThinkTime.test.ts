import { describe, it, expect } from "vitest";
import { botThinkMs, THINK, type BotThinkInput } from "./botThinkTime";
import { eloDiff, scoreFraction, ladderVerdict } from "./ratingMath";

const mid = () => 0.5; // zero jitter
const TC = {
  bullet: { minutes: 1, increment: 0, category: "bullet" },
  blitz: { minutes: 3, increment: 2, category: "blitz" },
  rapid: { minutes: 10, increment: 0, category: "rapid" },
  classical: { minutes: 15, increment: 10, category: "classical" },
  none: { minutes: 0, increment: 0, category: "unlimited" },
};
const mk = (tc: keyof typeof TC, remainingS: number | null, ply: number, extra: Partial<BotThinkInput> = {}): BotThinkInput => ({
  baseMs: 400, timeControl: TC[tc], remainingMs: remainingS == null ? null : remainingS * 1000, ply, ...extra,
});

describe("botThinkMs", () => {
  it("untimed: fixed thinking time scaled to the bot, with jitter", () => {
    expect(botThinkMs(mk("none", null, 10), mid)).toBe(1200);
    expect(botThinkMs(mk("none", null, 10, { baseMs: 2000 }), mid)).toBe(2000);
    expect(botThinkMs(mk("none", null, 10, { isEngineFull: true, baseMs: 1000 }), mid)).toBe(1500);
    expect(botThinkMs(mk("none", null, 10), () => 0)).toBe(Math.round(1200 * 0.85));
    expect(botThinkMs(mk("none", null, 10), () => 0.999999)).toBeLessThanOrEqual(Math.round(1200 * 1.15));
  });
  it("is deterministic for a given rng", () => {
    const a = botThinkMs(mk("blitz", 120, 30), () => 0.3);
    expect(botThinkMs(mk("blitz", 120, 30), () => 0.3)).toBe(a);
  });
  it("1+0 bullet stays well under a couple of seconds", () => {
    for (const [rem, ply] of [[60, 4], [50, 24], [30, 40], [20, 60]] as const) {
      const t = botThinkMs(mk("bullet", rem, ply), mid);
      expect(t).toBeGreaterThanOrEqual(150);
      expect(t).toBeLessThanOrEqual(1200);
    }
  });
  it("3+2 and 10+0 give human-like times", () => {
    expect(botThinkMs(mk("blitz", 40, 40), mid)).toBeGreaterThan(800);
    expect(botThinkMs(mk("blitz", 40, 40), mid)).toBeLessThan(3000);
    const r = botThinkMs(mk("rapid", 600, 10), mid);
    expect(r).toBeGreaterThan(2000);
    expect(r).toBeLessThan(6000);
  });
  it("15+10 gets about 3-12 s per move early and mid", () => {
    const early = botThinkMs(mk("classical", 720, 10), mid);
    const middle = botThinkMs(mk("classical", 600, 30), mid);
    for (const t of [early, middle]) { expect(t).toBeGreaterThanOrEqual(3000); expect(t).toBeLessThanOrEqual(13000); }
    expect(early).toBeLessThan(middle); // opening moves are faster
  });
  it("never more with less time, never over 20% of the clock or the 20 s cap", () => {
    for (const tc of ["bullet", "blitz", "rapid", "classical"] as const) {
      for (const ply of [4, 24, 70]) {
        let prev = Infinity;
        for (const rem of [2000, 900, 600, 300, 120, 60, 30, 15, 9, 5, 2, 0.5]) {
          const t = botThinkMs(mk(tc, rem, ply), mid);
          expect(t).toBeLessThanOrEqual(prev);
          expect(t).toBeLessThanOrEqual(THINK.maxMs);
          expect(t).toBeLessThanOrEqual(Math.max(THINK.minMs, rem * 1000 * 0.2));
          expect(t).toBeGreaterThanOrEqual(150);
          prev = t;
        }
      }
    }
  });
  it("caps at 20 s", () => {
    expect(botThinkMs(mk("classical", 100000, 30), mid)).toBe(20000);
  });
  it("plays quickly on a low clock", () => {
    expect(botThinkMs(mk("classical", 9, 50), mid)).toBeLessThanOrEqual(400);
    expect(botThinkMs(mk("rapid", 50, 50), mid)).toBeLessThanOrEqual(400); // < 10% of 10 min
    expect(botThinkMs(mk("bullet", 20, 40), () => 0.99)).toBeLessThanOrEqual(400);
  });
  it("forced move is instant", () => {
    expect(botThinkMs(mk("classical", 720, 30, { legalMoveCount: 1 }), mid)).toBe(150);
    expect(botThinkMs(mk("none", null, 30, { legalMoveCount: 1 }), mid)).toBe(150);
    expect(botThinkMs(mk("classical", 720, 30, { legalMoveCount: 20 }), mid)).toBeGreaterThan(1000);
  });
});

describe("ratingMath", () => {
  it("score and Elo difference", () => {
    expect(scoreFraction(3, 2, 1)).toBeCloseTo(4 / 6);
    expect(scoreFraction(0, 0, 0)).toBe(0.5);
    expect(eloDiff(0.5, 10)).toBeCloseTo(0);
    expect(eloDiff(0.75, 100)).toBeCloseTo(190.8, 0);
    // clamped: a 100% score over 10 games is finite
    expect(eloDiff(1, 10)).toBeCloseTo(400 * Math.log10(0.95 / 0.05), 5);
    expect(eloDiff(0, 10)).toBeCloseTo(-eloDiff(1, 10), 5);
    expect(eloDiff(0.6, 0)).toBe(0);
  });
  it("ladder verdict", () => {
    const ok = ladderVerdict([{ upper: "a", lower: "b", score: 0.7 }]);
    expect(ok.monotonic).toBe(true);
    const bad = ladderVerdict([{ upper: "a", lower: "b", score: 0.7 }, { upper: "b", lower: "c", score: 0.5 }]);
    expect(bad.monotonic).toBe(false);
    expect(bad.bad).toHaveLength(1);
  });
});
