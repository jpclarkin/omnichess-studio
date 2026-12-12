import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, Eye, EyeOff, Play } from "lucide-react";
import {
  buildPlayPosition, endgameStatus, endgameSummaryTitle, groupByCategory, readEndgamesOpen, readVariantSeeds, shownKeyMoves, writeEndgamesOpen, writeVariantSeeds,
} from "../../services/endgameSetView";
import { makeVariant } from "../../services/endgameVariants";
import {
  ENDGAME_PROGRESS_EVENT, goalAchieved, readEndgameProgress, type EndgameProgress,
} from "../../services/endgameProgress";

/** What the App hands to its "play a position vs Stockfish" entry (startGameFromPosition). */
export interface EndgamePlayPosition {
  fen: string;
  userColor: "white" | "black";
  label: string;
  source: "endgame_set";
  returnTo: "endgames";
  botElo?: number;
  /** The endgame id, so the App can call recordEndgameResult(id, result) at game end. */
  endgameId: string;
}

export interface EndgameSetProps {
  onPlay: (position: EndgamePlayPosition) => void;
  /** Optional Elo for the bot; omitted lets the App use the player's level. */
  botElo?: number;
  /** Start expanded (default collapsed). */
  defaultOpen?: boolean;
}

const DIFFICULTY_LABEL = ["", "Easy", "Medium", "Hard"] as const;

const BTN = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";

export function EndgameSet({ onPlay, botElo, defaultOpen = false }: EndgameSetProps) {
  // Open/closed is remembered for the session, so the card is still open after a practice game ("Back to endgames").
  const [open, setOpen] = useState(() => readEndgamesOpen() ?? defaultOpen);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  // The variant started most recently for each position (a seed, so it can be rebuilt after returning from the game).
  const [seeds, setSeeds] = useState<Record<string, number>>(() => readVariantSeeds());
  const [progress, setProgress] = useState<EndgameProgress>(() => readEndgameProgress());

  useEffect(() => {
    const refresh = () => setProgress(readEndgameProgress());
    window.addEventListener(ENDGAME_PROGRESS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(ENDGAME_PROGRESS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return (
    <section className="rounded-xl border border-[#30384c] bg-[#161a24]">
      <button
        type="button"
        onClick={() => setOpen((o) => { writeEndgamesOpen(!o); return !o; })}
        aria-expanded={open}
        aria-controls="endgame-set"
        className={`w-full flex items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-100 cursor-pointer ${BTN}`}
      >
        <span>{endgameSummaryTitle(progress)}</span>
        {open ? <ChevronUp className="w-4 h-4" aria-hidden /> : <ChevronDown className="w-4 h-4" aria-hidden />}
      </button>
      {open && (
        <div id="endgame-set" className="px-4 pb-4 space-y-4">
          {groupByCategory().map(({ category, items }) => (
            <div key={category}>
              <h3 className="text-xs uppercase tracking-wide text-slate-400 mb-2">{category}</h3>
              <ul className="space-y-2">
                {items.map((e) => {
                  const rec = progress[e.id];
                  const done = goalAchieved(e.goal, rec?.best);
                  const status = endgameStatus(e.goal, rec);
                  const isShown = !!shown[e.id];
                  const variant = seeds[e.id] !== undefined ? makeVariant(e, seeds[e.id]) : null;
                  const key = shownKeyMoves(e, variant);
                  return (
                    <li key={e.id} className="rounded-lg border border-[#30384c] bg-[#1a1e2b] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {done && <Check className="w-4 h-4 text-emerald-400 shrink-0" aria-label="Goal achieved" />}
                        <span className="text-sm font-medium text-slate-100">{e.title}</span>
                        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${e.goal === "win" ? "bg-emerald-900/50 text-emerald-300" : "bg-sky-900/50 text-sky-300"}`}>
                          {e.goal === "win" ? "Win" : "Draw"}
                        </span>
                        <span className="text-[11px] text-slate-400">{DIFFICULTY_LABEL[e.difficulty]}</span>
                        <span className="ml-auto flex gap-2">
                          <button
                            type="button"
                            onClick={() => setShown((s) => ({ ...s, [e.id]: !s[e.id] }))}
                            aria-expanded={isShown}
                            className={`text-xs px-3 py-1.5 rounded-md bg-[#212634] hover:bg-[#2a3042] border border-[#30384c] text-slate-200 cursor-pointer inline-flex items-center gap-1 ${BTN}`}
                          >
                            {isShown ? <EyeOff className="w-3.5 h-3.5" aria-hidden /> : <Eye className="w-3.5 h-3.5" aria-hidden />}
                            {isShown ? "Hide" : "Show me"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const seed = Date.now() % 2147483647;
                              const next = { ...seeds, [e.id]: seed };
                              setSeeds(next);
                              writeVariantSeeds(next);
                              writeEndgamesOpen(true);
                              onPlay(buildPlayPosition(e, botElo, seed));
                            }}
                            className={`text-xs font-semibold px-3 py-1.5 rounded-md bg-emerald-800 hover:bg-emerald-700 text-white cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${BTN}`}
                          >
                            <Play className="w-3.5 h-3.5" aria-hidden /> Play vs Stockfish
                          </button>
                        </span>
                      </div>
                      {variant && <div className="mt-1 text-xs text-slate-400">Variant: {variant.label}</div>}
                      {status && <div className={`mt-1 text-xs ${done ? "text-emerald-300" : "text-amber-300"}`}>{status}</div>}
                      {isShown && (
                        <div className="mt-2 text-xs text-slate-300 space-y-1">
                          <p>{e.idea}</p>
                          <p className="text-slate-400">
                            You play {variant?.userColor ?? e.userColor}.{" "}
                            {key.moves.length > 0 && <>Key moves: <span className="font-mono text-slate-200">{key.moves.join(" ")}</span></>}
                            {key.note && <span>{key.note}</span>}
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
