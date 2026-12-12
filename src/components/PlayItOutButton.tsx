import { useEffect, useMemo, useState } from "react";
import { Swords } from "lucide-react";
import { gameStore, onGamesChanged } from "../services/gameStore";
import { loadCoachingPrefs } from "../services/coachingPrefs";
import {
  PLAY_IT_OUT_PRESETS,
  canPlayItOut,
  canPlayItOutFromReview,
  latestRatingsByClass,
  autoOptionLabel,
  levelText,
  resolvedLevelText,
  levelBasisText,
  pickPlayItOutElo,
  playItOutLabel,
  requestPlayItOut,
  resolvePlayItOutBot,
  type PlayItOutChoice,
  type PlayerRatings,
  type ReturnTo,
} from "../services/playItOut";
import type { TimeClass } from "../services/gameTypes";
import { loadCalibration } from "../services/botCalibrationLoad";
import type { OffsetEstimate } from "../services/botCalibration";

// Ratings come from the archive; read once and refreshed when games change.
let ratingsCache: Promise<PlayerRatings> | null = null;
function loadRatings(): Promise<PlayerRatings> {
  if (!ratingsCache) {
    ratingsCache = gameStore.all().then(latestRatingsByClass).catch(() => ({ byClass: {}, latest: null }));
    const off = onGamesChanged(() => {
      ratingsCache = null;
      off();
    });
  }
  return ratingsCache;
}

interface Props {
  fen: string;
  /** The side that made the mistake; the user plays it. */
  color: "w" | "b";
  source: "drill" | "review";
  /** Game the position came from (for its time class). */
  gameId?: string;
  drillId?: string;
  /** The user was clearly winning here: label it as conversion practice. */
  wasAhead?: boolean;
  returnTo?: ReturnTo | null;
  /** Review only: apply the Retry eligibility rules to this move. */
  review?: { grade: string; retrySide: "w" | "b" | null; locked: boolean };
}

/** "Play it out vs Stockfish": continue a drill or reviewed position as a normal engine game. */
export function PlayItOutButton({ fen, color, source, gameId, drillId, wasAhead = false, returnTo, review }: Props) {
  const [ratings, setRatings] = useState<PlayerRatings | null>(null);
  const [timeClass, setTimeClass] = useState<TimeClass | null>(null);
  const [calibration, setCalibration] = useState<OffsetEstimate | null>(null);
  const [choice, setChoice] = useState<PlayItOutChoice>("auto");
  useEffect(() => {
    let alive = true;
    void loadRatings().then((r) => alive && setRatings(r));
    void loadCalibration().then((c) => alive && setCalibration(c.offset));
    if (gameId) void gameStore.get(gameId).then((g) => alive && setTimeClass(g?.timeClass ?? null)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gameId]);
  const auto = useMemo(() => pickPlayItOutElo(loadCoachingPrefs(), ratings, timeClass, wasAhead ? "conversion" : "hold", calibration), [ratings, timeClass, wasAhead, calibration]);
  const bot = resolvePlayItOutBot(choice, auto);

  const ok = review ? canPlayItOutFromReview({ color, fenBefore: fen, grade: review.grade }, review.retrySide, review.locked) : canPlayItOut({ fen, color });
  if (!ok) return null;
  const label = source === "review" ? "Play it out" : playItOutLabel(wasAhead);
  const side = color === "w" ? "White" : "Black";
  return (
    <div className="flex flex-col gap-1.5 items-start" data-testid="play-it-out">
      <button
        type="button"
        onClick={() => requestPlayItOut({ fen, userColor: color, bot, label, source, drillId, returnTo })}
        className="whitespace-nowrap px-3 py-1.5 bg-[#212634] text-slate-200 text-xs rounded-lg border border-[#30384c] flex items-center gap-1.5 cursor-pointer hover:bg-[#2a3042]"
      >
        <Swords className="w-3.5 h-3.5 text-amber-400" /> {label}
      </button>
      <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
        <span>Start from this position as {side} vs Stockfish{choice === "auto" ? `, about your level: ${resolvedLevelText(auto)} (${levelBasisText(auto)})` : ` ${levelText(bot)}`}.</span>
        <label className="flex items-center gap-1">
          <span className="sr-only">Opponent strength</span>
          <select
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className="bg-[#11131a] border border-[#30384c] rounded px-1 py-0.5 text-[11px] text-slate-200"
          >
            <option value="auto">{autoOptionLabel(auto)}</option>
            {PLAY_IT_OUT_PRESETS.map((b) => (
              <option key={b.id} value={b.id}>{b.strengthLabel}</option>
            ))}
          </select>
        </label>
      </p>
    </div>
  );
}
