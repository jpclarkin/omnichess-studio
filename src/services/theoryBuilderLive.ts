/** Real adapters for the theory builder: the Lichess explorer (FEN + fixed filters only) and Stockfish at LOW priority. */
import { queryLiveOpening } from "./cloudOpeningService";
import { stockfishService } from "../engine/stockfishService";
import { scoreToCp } from "../engine/grading";
import type { AnalyzeFn, FetchBook } from "./theoryBuilder";

/** The token goes only to explorer.lichess.org (queryLiveOpening); nothing but the FEN and filters is sent. */
export function liveFetchBook(lichessToken: string): FetchBook {
  return (fen, database, opts) => queryLiveOpening(fen, { database, lichessToken, ratings: opts?.ratings, speeds: opts?.speeds });
}

const SOUNDNESS_KEY = "theory-soundness";
const evalCache = new Map<string, Awaited<ReturnType<AnalyzeFn>>>();

/** Stockfish through the shared singleton at low priority, depth/MultiPV from the caller; results cached per position. */
export const liveAnalyze: AnalyzeFn = async (fen, { depth, multipv }) => {
  const key = `${fen.split(" ").slice(0, 4).join(" ")}|${depth}|${multipv}`;
  const hit = evalCache.get(key);
  if (hit) return hit;
  try {
    const res = await stockfishService.analyze(fen, { depth, multipv }, { priority: "low", key: SOUNDNESS_KEY });
    if (res.source !== "stockfish" || !res.lines.length) return null;
    const lines = res.lines.filter((l) => l.pvUci.length).map((l) => ({ uci: l.pvUci[0], cp: scoreToCp(l.score) }));
    if (!lines.length) return null;
    evalCache.set(key, lines);
    return lines;
  } catch {
    return null;
  }
};

export const cancelSoundnessCheck = () => stockfishService.cancelKey(SOUNDNESS_KEY);
