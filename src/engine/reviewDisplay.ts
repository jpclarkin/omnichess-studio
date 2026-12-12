/**
 * Display-only helpers for the review panel. Nothing here touches grading, depth or MultiPV.
 *
 * Perspective: every eval shown in the review panel is from White's point of view (positive means
 * White is better), the same as the eval bar. `winDrop` is the exception: it is mover-relative, and is
 * never shown as an eval.
 */
import { Chess } from "chess.js";
import type { AnalyzedMove, EngineCandidateLine } from "../types/chess";
import { generateCoachExplanation } from "./commentaryEngine";
import { isEngineTopFlagged, ENGINE_TOP_MOVE_NOTE } from "./gradeDisplay";

/** White-POV eval text: "+1.20", "-1.44", "0.00", "+M3" / "-M3". */
export function formatWhiteEval(score: number, isMate?: boolean, mateIn?: number): string {
  if (isMate || Math.abs(score) >= 9000) {
    const n = mateIn || Math.max(1, Math.round((10000 - Math.abs(score)) / 10));
    return score >= 0 ? `+M${n}` : `-M${n}`;
  }
  const val = score / 100;
  return val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
}

export interface EngineBestInfo {
  /** The move to show as "Engine Best": #1 of the list currently on screen. */
  san: string;
  /** Where that move came from. */
  source: "saved" | "live";
  /** Set only when the saved analysis picked a different move than the list's #1. */
  savedSan: string | null;
}

/**
 * "Engine Best" must agree with the list's #1 line. The grade badge comes from the saved analysis
 * (depth 12, MultiPV 2); a live list (MultiPV 3) is a different search and can rank moves differently,
 * so when they disagree we show the list's move and name the saved one rather than contradicting it.
 */
export function resolveEngineBest(
  savedBestSan: string,
  lines: Pick<EngineCandidateLine, "san">[],
  liveActive: boolean,
): EngineBestInfo {
  const top = lines[0]?.san;
  if (!top) return { san: savedBestSan, source: "saved", savedSan: null };
  return {
    san: top,
    source: liveActive ? "live" : "saved",
    savedSan: top !== savedBestSan && savedBestSan ? savedBestSan : null,
  };
}

/**
 * Coach text with evals in White's view. Saved games carry text generated with the old mover-relative
 * numbers, so the panel regenerates it from the stored evals; falls back to the stored text.
 */
export function explanationForDisplay(m: AnalyzedMove): string {
  const flagged = isEngineTopFlagged(m);
  const text = explanationText(m, flagged);
  return flagged ? `${text} ${ENGINE_TOP_MOVE_NOTE}` : text;
}

function explanationText(m: AnalyzedMove, flagged: boolean): string {
  try {
    const mv = new Chess(m.fenBefore).move(m.san);
    return generateCoachExplanation({
      grade: flagged ? "best" : m.grade,
      san: m.san,
      piece: mv.piece,
      from: mv.from,
      to: mv.to,
      color: m.color,
      captured: mv.captured,
      promotion: mv.promotion,
      flags: mv.flags,
      bestMoveSan: m.bestMoveSan,
      evalBefore: m.evalBefore,
      evalAfter: m.evalAfter,
      ply: m.ply,
      moveNumber: m.moveNumber,
      fenBefore: m.fenBefore,
      fenAfter: m.fenAfter,
    });
  } catch {
    return flagged ? `${m.san} is the engine's top move.` : m.explanation;
  }
}

export interface BarEval {
  score: number;
  mate: number | null;
  /** "saved": the stored analysis value (same number the panel header shows). "live": a fresh engine search. */
  source: "saved" | "live";
}

const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/**
 * The eval bar must agree with the panel header on the same ply. While Game Review shows exactly the
 * position after the selected move, use that move's stored evalAfter (White's view). Any other position
 * (an explored engine line, ply 0) falls back to the live search and is flagged as live.
 */
export function resolveBarEval(
  selected: Pick<AnalyzedMove, "fenAfter" | "evalAfter" | "scoreAfter"> | undefined,
  viewFen: string,
  live: { score: number; mate: number | null },
): BarEval {
  if (selected && positionKey(selected.fenAfter) === positionKey(viewFen)) {
    return { score: selected.evalAfter, mate: selected.scoreAfter?.mate ?? null, source: "saved" };
  }
  return { score: live.score, mate: live.mate, source: "live" };
}
