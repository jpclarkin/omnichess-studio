import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Timer } from "lucide-react";
import type { AnalyzedMove } from "../types/chess";
import { chartLayout, clockUse, fmtSeconds, gradeWord, hasClockUse, moveRef, summaryText, tooltipText } from "../services/clockUse";

const STORE_KEY = "omnichess_clock_card_open_v1";
const MIN_BAR_PX = 7;
const CHART_H = 84;

function readOpen(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(STORE_KEY) === "1";
  } catch {
    return false;
  }
}
function writeOpen(v: boolean): void {
  try {
    globalThis.sessionStorage?.setItem(STORE_KEY, v ? "1" : "0");
  } catch {
    /* storage can be blocked */
  }
}

interface Props {
  moves: AnalyzedMove[];
  /** The reviewer's side; null when unknown (shows White). */
  userSide: "w" | "b" | null;
  initialSeconds: number | null;
  /** Increment is not stored on game records, so this is usually undefined. */
  increment?: number | null;
  selectedPly: number;
  onSelectPly: (ply: number) => void;
  /** A live game is in progress: render nothing. */
  hidden?: boolean;
}

function barFill(grade: string): string {
  if (grade === "mistake" || grade === "blunder" || grade === "missed_win") return "#ef4444";
  if (grade === "inaccuracy") return "#f59e0b";
  return "#64748b";
}

export const ClockUseCard: React.FC<Props> = ({ moves, userSide, initialSeconds, increment, selectedPly, onSelectPly, hidden = false }) => {
  const [open, setOpen] = useState<boolean>(readOpen);
  const [active, setActive] = useState<number | null>(null);
  const color = userSide ?? "w";
  const result = useMemo(() => clockUse(moves, color, initialSeconds, increment), [moves, color, initialSeconds, increment]);

  if (hidden) return null;
  if (!hasClockUse(result)) {
    return <p className="text-[11px] text-slate-500 px-1">Clock times weren&apos;t saved for this game.</p>;
  }
  const use = result;
  const width = Math.max(320, use.user.moves.length * MIN_BAR_PX);
  const layout = chartLayout(use, width, CHART_H);
  const who = userSide ? "You" : "White";
  const summary = summaryText(use, who);
  const activeBar = active != null ? layout.bars[active] : null;
  const toggle = () => {
    setOpen((o) => {
      writeOpen(!o);
      return !o;
    });
  };
  const poly = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const ariaSummary = `Seconds spent per move for ${userSide ? "your" : "White's"} ${use.user.moves.length} moves. ${summary.join(" ")}`;

  return (
    <div className="bg-[#11131a] p-3 rounded-xl border border-[#232733]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="clock-use-body"
        className="w-full flex items-center justify-between text-xs text-slate-300 font-semibold cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Timer className="w-3.5 h-3.5 text-sky-400" />
          Time per move
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500" />}
      </button>
      {open && (
        <div id="clock-use-body" className="mt-2 flex flex-col gap-2">
          <div className="overflow-x-auto bg-[#0a0c10] rounded-lg border border-[#1e222d]">
            <svg
              role="img"
              aria-label={ariaSummary}
              viewBox={`0 0 ${width} ${CHART_H}`}
              style={{ width: `${width}px`, height: `${CHART_H}px`, minWidth: "100%" }}
              className="block"
            >
              {layout.troubleRegion && (
                <rect x={layout.troubleRegion.x} y={0} width={layout.troubleRegion.width} height={CHART_H} fill="#ef4444" opacity="0.1" />
              )}
              {layout.bars.map((b) => (
                <rect
                  key={b.ply}
                  x={b.x}
                  y={CHART_H - 2 - b.h}
                  width={b.width}
                  height={Math.max(b.h, 0)}
                  fill={barFill(b.move.grade)}
                  stroke={selectedPly === b.ply ? "#ffffff" : "none"}
                  strokeWidth={1.5}
                  tabIndex={0}
                  role="button"
                  aria-label={tooltipText(b.move)}
                  className="cursor-pointer outline-none focus:stroke-white"
                  onClick={() => onSelectPly(b.ply)}
                  onMouseEnter={() => setActive(b.index)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(b.index)}
                  onBlur={() => setActive(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectPly(b.ply);
                    }
                  }}
                />
              ))}
              {layout.opponentClockPoints.length > 1 && (
                <polyline points={poly(layout.opponentClockPoints)} fill="none" stroke="#94a3b8" strokeWidth="1" opacity="0.35" pointerEvents="none" />
              )}
              {layout.userClockPoints.length > 1 && (
                <polyline points={poly(layout.userClockPoints)} fill="none" stroke="#38bdf8" strokeWidth="1.5" opacity="0.6" pointerEvents="none" />
              )}
            </svg>
          </div>
          {/* Fixed-height line so the tooltip never moves the layout */}
          <div className="h-4 text-[11px] font-mono text-slate-300 truncate" aria-hidden="true">
            {activeBar ? tooltipText(activeBar.move) : <span className="text-slate-600">Hover or focus a bar for details</span>}
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">
            Bars: seconds spent ({"grey normal, amber inaccuracy, red mistake"}). Blue line: your clock left; faint line: opponent&apos;s. Shaded: time trouble.
            {use.incrementAssumed ? " Increment isn't stored, so times may read a little short in increment games." : ""}
          </p>
          <p className="text-xs text-slate-300 leading-snug">{summary.join(" ")}</p>
          <ul className="sr-only">
            {use.user.slowest.map((s) => (
              <li key={s.ply}>
                Slowest move {moveRef(s)}: {fmtSeconds(s.spent)}, {gradeWord(s.grade)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
