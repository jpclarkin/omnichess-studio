import { ExternalLink } from "lucide-react";
import type { MistakeExample } from "../../services/insights";
import { practiseLabel } from "../../services/drillFilter";
import { tacticsCardRows, tacticsSummaryLine, type MotifId } from "../../services/tacticMotifs";

/** "Tactics you miss": the motifs of your missed tactics with a Practise button and a Lichess puzzle link each. */
export function TacticsCard({ mistakes, onPractise, dueCount }: { mistakes: MistakeExample[]; onPractise: (id: MotifId) => void; dueCount?: (id: MotifId) => number }) {
  const rows = tacticsCardRows(mistakes);
  if (!rows) return null;
  return (
    <div className="bg-[#151822] border border-[#2b3142] rounded-xl p-4">
      <h3 className="text-white font-bold text-sm mb-1">Tactics you miss</h3>
      <p className="text-xs text-slate-500 mb-3">
        {tacticsSummaryLine(rows)}. Counted from the engine's better move in your missed tactics.
      </p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
            <span className="min-w-[8rem]">{r.label}</span>
            <span className="font-mono text-slate-400">{r.count}</span>
            <button
              onClick={() => onPractise(r.id)}
              aria-label={`Practise ${r.label.toLowerCase()} (${r.count})`}
              className="px-2.5 py-1 bg-[#212634] text-slate-200 rounded-lg border border-[#30384c] cursor-pointer"
            >
              {dueCount ? practiseLabel(dueCount(r.id), r.count) : `Practise these (${r.count})`}
            </button>
            {r.url && (
              <a href={r.url} target="_blank" rel="noreferrer" className="text-emerald-400 hover:underline inline-flex items-center gap-1">
                More puzzles like this <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
