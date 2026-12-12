import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, Sparkles } from "lucide-react";
import type { Pattern, PatternResult, Reliability, TrendStatus } from "../../services/patterns";
import { plural } from "../../services/plural";
import { practiseLabel } from "../../services/drillFilter";

const SHOWN = 3;

const RELIABILITY: Record<Reliability, { label: string; cls: string; tip: string }> = {
  high: { label: "High confidence", cls: "text-emerald-300 border-emerald-700/60", tip: "Large sample: many moves, mistakes and games." },
  medium: { label: "Medium confidence", cls: "text-amber-300 border-amber-700/60", tip: "Moderate sample." },
  low: { label: "Low confidence", cls: "text-slate-400 border-slate-600", tip: "Small sample: treat as a hint to watch." },
};

/** Trend chip: for mistakes, up is bad (red) and down is good (green). */
function trendChip(p: Pattern): { label: string; cls: string; Icon: typeof Minus } | null {
  const t: { status: TrendStatus; changePp: number | null } = p.trend;
  const pp = t.changePp == null ? "" : ` (${t.changePp > 0 ? "+" : ""}${t.changePp.toFixed(0)} points)`;
  switch (t.status) {
    case "improving": return { label: `Improving${pp}`, cls: "text-emerald-300", Icon: ArrowDownRight };
    case "worsening": return { label: `Getting worse${pp}`, cls: "text-rose-300", Icon: ArrowUpRight };
    case "new": return { label: `New lately${pp}`, cls: "text-amber-300", Icon: ArrowUpRight };
    case "steady": return { label: "Steady", cls: "text-slate-300", Icon: Minus };
    default: return null;
  }
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function PatternRow({ p, onPractise, dueCount }: { p: Pattern; onPractise: (p: Pattern) => void; dueCount?: (p: Pattern) => number }) {
  const rel = RELIABILITY[p.reliability];
  const chip = trendChip(p);
  return (
    <li className="bg-[#11131a] border border-[#232733] rounded-lg p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="text-sm font-semibold text-white">{p.title}</div>
        <div className="flex items-center gap-2 text-[11px]">
          <span title={rel.tip} className={`border rounded px-1.5 py-0.5 ${rel.cls}`}>{rel.label}</span>
          {chip && <span className={`inline-flex items-center gap-0.5 ${chip.cls}`}><chip.Icon className="w-3.5 h-3.5" aria-hidden />{chip.label}</span>}
        </div>
      </div>
      <p className="text-xs text-slate-300">
        {pct(p.rate)} of these moves are mistakes versus {pct(p.baselineRate)} overall
        {" "}(<span className="font-semibold text-amber-300">{p.lift.toFixed(1)}x your average</span>).
        Cost: {Math.round(p.costPct)} win-chance points.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">Based on {plural(p.games, "game")}, {plural(p.mistakes, "mistake")} out of {p.opportunities} moves</span>
        <button
          onClick={() => onPractise(p)}
          className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          {dueCount ? practiseLabel(dueCount(p), p.drillIds.length) : `Practise these (${p.drillIds.length})`}
        </button>
      </div>
    </li>
  );
}

export function PatternsCard({ result, onPractise, dueCount }: { result: PatternResult; onPractise: (p: Pattern) => void; dueCount?: (p: Pattern) => number }) {
  const [more, setMore] = useState(false);
  const list = more ? result.patterns : result.patterns.slice(0, SHOWN);
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4" aria-label="Patterns in your mistakes">
      <h3 className="text-white font-bold text-sm mb-1 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-amber-400" aria-hidden /> Patterns in your mistakes</h3>
      {!result.enough ? (
        <p className="text-xs text-slate-400">Not enough analyzed games for reliable patterns yet (needs about {result.minGames}; you have {result.analyzedGames}).</p>
      ) : !result.patterns.length ? (
        <p className="text-xs text-slate-400">No clear pattern stands out in your last {plural(result.analyzedGames, "analyzed game")}: your mistakes are spread fairly evenly.</p>
      ) : (
        <>
          <p className="text-xs text-slate-500 mb-3">Situations where you make mistakes much more often than your own average ({pct(result.baselineRate)} of your moves).</p>
          <ul className="flex flex-col gap-2">
            {list.map((p) => <PatternRow key={p.id} p={p} onPractise={onPractise} dueCount={dueCount} />)}
          </ul>
          {result.patterns.length > SHOWN && (
            <button onClick={() => setMore((v) => !v)} className="mt-2 text-xs text-sky-300 hover:text-sky-200 cursor-pointer">
              {more ? "Show fewer" : `Show more (${result.patterns.length - SHOWN})`}
            </button>
          )}
          <p className="text-[11px] text-slate-500 mt-3">Patterns are statistical hints from {plural(result.analyzedGames, "game")}, not certainties.</p>
        </>
      )}
    </div>
  );
}
