/**
 * The live-search adapter for Eval guess: the shared Stockfish worker at high priority.
 * No fallback engine: when Stockfish cannot run, `available` is false and the UI says so.
 */
import { stockfishService, EngineCancelled } from "../engine/stockfishService";
import { scoreToCp } from "../engine/grading";
import type { EvalAnalyze, EvalLine } from "./evalGuess";

export const analyzeEvalWithStockfish: EvalAnalyze = async (fen, { depth, movetime, multipv }) => {
  try {
    const res = await stockfishService.analyze(fen, { depth, movetime, multipv }, { priority: "high", key: "eval-guess" });
    if (res.source !== "stockfish") return { lines: [], available: false };
    const lines: EvalLine[] = res.lines
      .filter((l) => l.pvUci.length > 0)
      .map((l) => ({ uci: l.pvUci[0], san: l.pvSan[0] ?? l.pvUci[0], cp: scoreToCp(l.score), mate: l.score.mate, pvSan: l.pvSan, pvUci: l.pvUci }));
    return { lines, available: lines.length > 0 };
  } catch (e) {
    if (e instanceof EngineCancelled) throw e;
    return { lines: [], available: false };
  }
};
