import React from "react";
import { evalBarLayout } from "../engine/evalBar";

interface EvaluationBarProps {
  score: number; // Centipawns (+ for White, - for Black)
  mate?: number | null; // White-relative mate-in-N from the engine (+ White mates, - Black mates)
  isFlipped?: boolean;
  isCheckmate?: boolean;
  turn?: "w" | "b";
  /** True when the value is a fresh engine search rather than the saved review eval. */
  live?: boolean;
  className?: string;
}

export const EvaluationBar: React.FC<EvaluationBarProps> = ({
  score,
  mate = null,
  isFlipped = false,
  isCheckmate = false,
  turn = "w",
  live = false,
  className = "",
}) => {
  const { whitePercent, label, topColor, topPercent } = evalBarLayout(score, { isFlipped, isCheckmate, turn, mate });
  const WHITE_BG = "bg-[#f1f5f9]";
  const BLACK_BG = "bg-[#1b1e28]";
  const topBg = topColor === "w" ? WHITE_BG : BLACK_BG;
  const bottomBg = topColor === "w" ? BLACK_BG : WHITE_BG;

  return (
    <div
      className={`relative w-8 md:w-9 bg-[#1e222d] rounded-lg overflow-hidden border border-[#2d3342] shadow-inner flex flex-col justify-between select-none ${className}`}
      title={live ? `Live engine evaluation: ${label} (may differ slightly from the saved review value)` : `Engine Evaluation: ${label}`}
    >
      {/* Top portion: White when the board is flipped (White's pieces are at the top), else Black */}
      <div
        className={`w-full ${topBg} transition-all duration-300 ease-out`}
        style={{ height: `${topPercent}%` }}
      />
      {/* Bottom portion */}
      <div
        className={`w-full ${bottomBg} transition-all duration-300 ease-out`}
        style={{ height: `${100 - topPercent}%` }}
      />

      {/* Floating Eval Pill */}
      <div
        className="absolute inset-x-0 mx-auto text-center pointer-events-none transition-all duration-300"
        style={{
          top: `${Math.max(12, Math.min(88, topPercent))}%`,
          transform: "translateY(-50%)",
        }}
      >
        <span
          className={`inline-block whitespace-nowrap text-[10px] md:text-xs font-bold px-0.5 py-0.5 rounded shadow ${
            whitePercent >= 50
              ? "bg-[#0f172a] text-white border border-[#334155]"
              : "bg-white text-slate-900 border border-slate-300"
          }`}
        >
          {label}
        </span>
      </div>
    </div>
  );
};
