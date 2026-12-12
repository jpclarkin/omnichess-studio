import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";
import { lockScroll } from "../../services/scrollLock";
import { restoreFocus } from "./focusReturn";
import {
  ADAPT_AREAS,
  DRILL_CAP_RANGE,
  FAVOURITE_TIME_CONTROLS,
  MAX_DAILY_MINUTES,
  RATING_RANGE,
  WEEKDAY_LABELS,
  clampInt,
  dailyAverageMinutes,
  formatMinutes,
  loadCoachingPrefs,
  saveCoachingPrefs,
  subscribeCoachingPrefs,
  weeklyTargetMinutes,
  withDayMinutes,
  type AdaptArea,
  type CoachingPrefs,
  type FavouriteTimeControl,
} from "../../services/coachingPrefs";

const AREA_COPY: Record<AdaptArea, { label: string; why: string }> = {
  schedule: { label: "Weekly schedule", why: "Spreads your plan over the days and minutes above, and eases off after a missed week." },
  reviews: { label: "Drill reviews", why: "Spaced repetition decides which mistakes come back and when, so you review what is fading." },
  botLevel: { label: "Bot level", why: "Picks a practice opponent near your current level and moves it as your results change." },
  puzzles: { label: "Puzzle selection", why: "Chooses puzzle themes and difficulty from your weak spots and recent results." },
};

const FIELD = "bg-[#0f1118] border border-[#2b3142] rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400";

/** A number box that keeps what the user types and only clamps (and saves) when they leave it. */
function NumberField({ id, value, min, max, placeholder, onCommit, label, width = "w-20" }: {
  id: string; value: number | null; min: number; max: number; placeholder?: string; width?: string;
  onCommit: (v: number | null) => void; label: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? "" : String(value));
  const commit = () => {
    if (text === null) return;
    const t = text.trim();
    setText(null);
    onCommit(t === "" ? null : clampInt(t, min, max, value ?? min));
  };
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      aria-label={label}
      placeholder={placeholder}
      value={shown}
      className={`${FIELD} ${width} tabular-nums`}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
    />
  );
}

/**
 * Coaching preferences: weekly availability, optional goals, and which adaptive
 * areas the app manages ("Adapt automatically") or the user sets by hand.
 * Changes save as they are made. Esc closes; focus stays inside.
 */
export function CoachingPrefsDialog({ onClose, returnFocusTo }: { onClose: () => void; returnFocusTo?: RefObject<HTMLElement | null> }) {
  const [prefs, setPrefs] = useState<CoachingPrefs>(() => loadCoachingPrefs());
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // A cloud copy can replace the stored preferences while the dialog is open.
  useEffect(() => subscribeCoachingPrefs((origin) => origin === "cloud" && setPrefs(loadCoachingPrefs())), []);

  useEffect(() => {
    const release = lockScroll(document.body);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === "Tab" && dialogRef.current) {
        const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button, input, select, [href], [tabindex]:not([tabindex='-1'])")].filter((el) => !el.hasAttribute("disabled"));
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
      restoreFocus(returnFocusTo?.current ?? previouslyFocused, () => document.activeElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the opener ref is read when the dialog closes
  }, []);

  const update = (next: CoachingPrefs) => {
    setPrefs(next);
    setError(saveCoachingPrefs(next));
  };
  const setMode = (area: AdaptArea, auto: boolean) => update({ ...prefs, adaptation: { ...prefs.adaptation, [area]: auto ? "auto" : "manual" } });

  const weekly = weeklyTargetMinutes(prefs);
  const idBase = useId();

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-[#151822] border border-[#2b3142] rounded-xl p-5 text-slate-300 text-xs"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-white font-bold text-base">Coaching preferences</h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Saved as you change them, in this browser (and in your own cloud project if you turned on cloud sync). Nothing here changes your plan yet.
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close preferences" className={`ml-auto p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-[#1a1e2b] cursor-pointer ${FOCUS}`}>
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <fieldset className="mt-4">
          <legend className="text-slate-200 font-semibold text-sm">Time you can practise</legend>
          <p className="mt-1 text-[11px] text-slate-500">Minutes available each day. The default is 60 a day.</p>
          <div className="mt-2 grid grid-cols-4 sm:grid-cols-7 gap-1.5">
            {WEEKDAY_LABELS.map((d, i) => (
              <label key={d} className="flex flex-col items-center gap-1 text-[11px] text-slate-400">
                {d}
                <NumberField
                  id={`${idBase}-day-${i}`}
                  label={`${d} minutes`}
                  value={prefs.availability.minutes[i]}
                  min={0}
                  max={MAX_DAILY_MINUTES}
                  width="w-full min-w-0"
                  onCommit={(v) => update(withDayMinutes(prefs, i, v ?? 0))}
                />
              </label>
            ))}
          </div>
          <p className="mt-2 text-slate-300" aria-live="polite">
            Target: {formatMinutes(weekly)} a week (about {dailyAverageMinutes(prefs)} min a day)
          </p>
          <p className="text-[11px] text-slate-500">Source: {prefs.availability.source === "calendar" ? "your calendar" : "entered by hand"}.</p>
        </fieldset>

        <fieldset className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <legend className="text-slate-200 font-semibold text-sm mb-2">Goals (optional)</legend>
          <label className="flex flex-col gap-1">
            Favourite time control
            <select
              className={FIELD}
              value={prefs.favouriteTimeControl ?? ""}
              onChange={(e) => update({ ...prefs, favouriteTimeControl: (e.target.value || null) as FavouriteTimeControl | null })}
            >
              <option value="">No preference</option>
              {FAVOURITE_TIME_CONTROLS.map((t) => (
                <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Target rating
            <NumberField
              id={`${idBase}-target`}
              label="Target rating"
              value={prefs.targetRating}
              min={RATING_RANGE.min}
              max={RATING_RANGE.max}
              placeholder="e.g. 1600"
              width="w-full"
              onCommit={(v) => update({ ...prefs, targetRating: v })}
            />
          </label>
        </fieldset>

        <fieldset className="mt-4">
          <legend className="text-slate-200 font-semibold text-sm">Adapt automatically</legend>
          <p className="mt-1 text-[11px] text-slate-500">Leave these on and the coach adjusts as you improve. Turn one off to set it yourself.</p>
          <ul className="mt-2 flex flex-col gap-3">
            {ADAPT_AREAS.map((area) => {
              const auto = prefs.adaptation[area] === "auto";
              const copy = AREA_COPY[area];
              return (
                <li key={area} className="bg-[#11131a] border border-[#232733] rounded-lg p-3">
                  <label className="flex items-center gap-2 text-sm text-slate-200 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auto}
                      onChange={(e) => setMode(area, e.target.checked)}
                      aria-describedby={`${idBase}-why-${area}`}
                      className={`w-4 h-4 accent-emerald-500 cursor-pointer ${FOCUS}`}
                    />
                    {copy.label}
                  </label>
                  <p id={`${idBase}-why-${area}`} className="mt-1 ml-6 text-[11px] text-slate-500">{copy.why}</p>
                  {!auto && area === "schedule" && (
                    <p className="mt-2 ml-6 text-[11px] text-slate-400">Your plan will use the minutes above exactly as entered.</p>
                  )}
                  {!auto && area === "reviews" && (
                    <label className="mt-2 ml-6 flex items-center gap-2">
                      Drills per day, at most
                      <NumberField
                        id={`${idBase}-cap`}
                        label="Drills per day cap"
                        value={prefs.manual.drillsPerDayCap}
                        min={DRILL_CAP_RANGE.min}
                        max={DRILL_CAP_RANGE.max}
                        placeholder="no cap"
                        onCommit={(v) => update({ ...prefs, manual: { ...prefs.manual, drillsPerDayCap: v } })}
                      />
                    </label>
                  )}
                  {!auto && area === "botLevel" && (
                    <label className="mt-2 ml-6 flex items-center gap-2">
                      Bot Elo
                      <NumberField
                        id={`${idBase}-bot`}
                        label="Bot Elo"
                        value={prefs.manual.botElo}
                        min={RATING_RANGE.min}
                        max={RATING_RANGE.max}
                        placeholder="e.g. 1400"
                        onCommit={(v) => update({ ...prefs, manual: { ...prefs.manual, botElo: v } })}
                      />
                    </label>
                  )}
                  {!auto && area === "puzzles" && (
                    <label className="mt-2 ml-6 flex items-center gap-2">
                      Puzzle rating
                      <NumberField
                        id={`${idBase}-puz`}
                        label="Puzzle rating"
                        value={prefs.manual.puzzleRating}
                        min={RATING_RANGE.min}
                        max={RATING_RANGE.max}
                        placeholder="e.g. 1500"
                        onCommit={(v) => update({ ...prefs, manual: { ...prefs.manual, puzzleRating: v } })}
                      />
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>

        {error && <p role="alert" className="mt-3 text-rose-300">{error}</p>}
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className={`px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg cursor-pointer ${FOCUS}`}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
