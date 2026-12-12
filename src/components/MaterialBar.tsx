import React, { useMemo } from "react";
import type { Chess } from "chess.js";
import { ChessPiece } from "./ChessPiece";
import { startFenOf, summarizeMaterial, type CapturablePiece } from "../engine/material";

interface MaterialBarProps {
  /** The position to summarize: the viewed game (Review ply) or the live game. */
  game: Chess;
  isFlipped?: boolean;
  className?: string;
}

/** Pieces each side has captured (derived from the position) and the material lead, if any. */
export const MaterialBar: React.FC<MaterialBarProps> = ({ game, isFlipped = false, className = "" }) => {
  const fen = game.fen();
  const startFen = startFenOf(game);
  const { capturedByWhite, capturedByBlack, diff } = useMemo(() => summarizeMaterial(fen, startFen), [fen, startFen]);

  const side = (label: string, captured: CapturablePiece[], capturedColor: "w" | "b", lead: number) => (
    <div
      className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0"
      title={`${label} has captured ${captured.length} piece${captured.length === 1 ? "" : "s"}`}
    >
      <span className="text-[11px] text-slate-500 font-medium shrink-0">{label}</span>
      <div className="flex flex-wrap items-center min-w-0 min-h-5 pr-1.5">
        {captured.map((t, i) => (
          <ChessPiece key={i} type={t} color={capturedColor} className="w-5 h-5 shrink-0 -mr-1.5 select-none pointer-events-none" />
        ))}
      </div>
      {lead > 0 && (
        <span className="text-[11px] font-mono font-semibold text-emerald-400 shrink-0" aria-label={`ahead by ${lead}`}>
          +{lead}
        </span>
      )}
    </div>
  );

  const white = side("Captured by White", capturedByWhite, "b", Math.max(0, diff));
  const black = side("Captured by Black", capturedByBlack, "w", Math.max(0, -diff));

  return (
    <div
      className={`grid grid-cols-2 items-start gap-3 bg-[#11131a] px-3 py-1 rounded-lg border border-[#232733] min-h-[30px] [&>*:last-child]:justify-self-end ${className}`}
    >
      {isFlipped ? black : white}
      {isFlipped ? white : black}
    </div>
  );
};
