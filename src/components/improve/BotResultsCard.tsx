import { useMemo } from "react";
import type { GameRecord } from "../../services/gameTypes";
import { botResults, estimateOffset, levelLine, offsetLine, scoreText, wdlText } from "../../services/botCalibration";
import { latestRatingsByClass } from "../../services/playItOut";

/** "How you score against the bots": W-D-L per level and what it says about your strength on the engine scale. Only with local games. */
export function BotResultsCard({ games }: { games: GameRecord[] }) {
  const results = useMemo(() => botResults(games), [games]);
  const offset = useMemo(() => estimateOffset(results, latestRatingsByClass(games)), [results, games]);
  if (!results.length) return null;
  return (
    <section aria-labelledby="bot-results-title" data-testid="bot-results" className="bg-[#151822] border border-[#2b3142] rounded-xl px-4 py-3 text-xs">
      <h3 id="bot-results-title" className="text-sm font-semibold text-slate-200">How you score against the bots</h3>
      <p className="text-slate-500 mt-0.5">Engine Elo is Stockfish's own scale, not a Chess.com or Lichess rating, so your results tell more than the label.</p>
      <ul className="mt-2 divide-y divide-[#232733]">
        {results.map((r) => (
          <li key={r.key} className="py-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3 text-slate-200">
              <span className="font-medium">{r.label}</span>
              <span className="font-mono text-slate-400">{wdlText(r)} (W-D-L)</span>
              <span className="font-mono">{scoreText(r)}</span>
            </div>
            <p className="text-slate-400">{levelLine(r)}</p>
          </li>
        ))}
      </ul>
      {offset && <p className="mt-2 text-slate-300">{offsetLine(offset)}</p>}
    </section>
  );
}
