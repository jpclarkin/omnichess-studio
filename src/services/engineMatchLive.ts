/**
 * The live-search adapter for Engine match: the shared Stockfish worker at high priority.
 * No fallback engine: when Stockfish cannot run, `available` is false and the UI says so.
 */
import { stockfishService, EngineCancelled } from "../engine/stockfishService";
import { scoreToCp } from "../engine/grading";
import type { AnalyzeLines, MatchLine } from "./engineMatch";

export const analyzeWithStockfish: AnalyzeLines = async (fen, { depth, multipv }) => {
  try {
    const res = await stockfishService.analyze(fen, { depth, multipv }, { priority: "high", key: "engine-match" });
    if (res.source !== "stockfish") return { lines: [], available: false };
    const lines: MatchLine[] = res.lines
      .filter((l) => l.pvUci.length > 0)
      .map((l) => ({ uci: l.pvUci[0], san: l.pvSan[0] ?? l.pvUci[0], cp: scoreToCp(l.score), mate: l.score.mate, pvSan: l.pvSan, pvUci: l.pvUci }));
    return { lines, available: lines.length > 0 };
  } catch (e) {
    if (e instanceof EngineCancelled) throw e;
    return { lines: [], available: false };
  }
};
