import React from "react";
import { Lightbulb } from "lucide-react";
import { suggestionText, type RepertoireSuggestion } from "../../services/repertoireSuggestions";

interface Props {
  items: readonly RepertoireSuggestion[];
  onBuild: (s: RepertoireSuggestion) => void;
  onDismiss: (s: RepertoireSuggestion) => void;
}

/** Offers from the games you play and the age of what you built. Nothing here changes the repertoire by itself. */
export const RepertoireSuggestions: React.FC<Props> = ({ items, onBuild, onDismiss }) => {
  if (items.length === 0) return null;
  return (
    <section aria-label="Repertoire suggestions" className="bg-[#11131a] rounded-lg border border-amber-500/30 p-3 flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-amber-200 flex items-center gap-1.5">
        <Lightbulb className="w-3.5 h-3.5" /> Suggestions for your repertoire
      </h4>
      <ul className="flex flex-col gap-2">
        {items.map((s) => (
          <li key={s.id} className="text-[11px] text-slate-300 leading-relaxed flex flex-col gap-1.5">
            <span>{suggestionText(s)}</span>
            <span className="flex gap-2">
              <button type="button" onClick={() => onBuild(s)} className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-violet-700 hover:bg-violet-600 text-white cursor-pointer">
                {s.kind === "new-opening" ? "Build it" : "Rebuild"}
              </button>
              <button type="button" onClick={() => onDismiss(s)} className="px-2.5 py-1 text-xs rounded-lg border border-[#2f3648] text-slate-400 hover:text-white cursor-pointer">
                Not now
              </button>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[10px] text-slate-500">Building shows a preview first. Nothing is added to your repertoire until you save it.</p>
    </section>
  );
};
