export const ENDGAME_PROGRESS_KEY = "omnichess_endgames_v1";

export const ENDGAME_PROGRESS_EVENT = "omnichess:endgames-changed";

export type EndgameResult = "won" | "drew" | "lost";

export interface EndgameRecord {
  attempts: number;
  /** Best result so far: won > drew > lost. */
  best: EndgameResult;
  /** Epoch ms of the last attempt. */
  last: number;
}

export type EndgameProgress = Record<string, EndgameRecord>;

const RANK: Record<EndgameResult, number> = { lost: 0, drew: 1, won: 2 };

export function betterResult(a: EndgameResult, b: EndgameResult): EndgameResult {
  return RANK[b] > RANK[a] ? b : a;
}

/** Pure: returns a new progress map with one more attempt recorded. */
export function applyEndgameResult(progress: EndgameProgress, id: string, result: EndgameResult, now = Date.now()): EndgameProgress {
  const prev = progress[id];
  return {
    ...progress,
    [id]: { attempts: (prev?.attempts ?? 0) + 1, best: prev ? betterResult(prev.best, result) : result, last: now },
  };
}

/** A goal is achieved by a win for 'win' goals, and by a win or draw for 'draw' goals. */
export function goalAchieved(goal: "win" | "draw", best: EndgameResult | undefined): boolean {
  if (!best) return false;
  return goal === "win" ? best === "won" : best !== "lost";
}

export function parseEndgameProgress(raw: string | null | undefined): EndgameProgress {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: EndgameProgress = {};
    for (const [id, r] of Object.entries(v as Record<string, unknown>)) {
      const rec = r as Partial<EndgameRecord> | null;
      if (rec && typeof rec.attempts === "number" && (rec.best === "won" || rec.best === "drew" || rec.best === "lost")) {
        out[id] = { attempts: rec.attempts, best: rec.best, last: typeof rec.last === "number" ? rec.last : 0 };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readEndgameProgress(): EndgameProgress {
  try {
    return parseEndgameProgress(localStorage.getItem(ENDGAME_PROGRESS_KEY));
  } catch {
    return {};
  }
}

/** Records a finished endgame game (call from App at game end) and returns the updated progress. */
export function recordEndgameResult(id: string, result: EndgameResult, now = Date.now()): EndgameProgress {
  const next = applyEndgameResult(readEndgameProgress(), id, result, now);
  try {
    localStorage.setItem(ENDGAME_PROGRESS_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(ENDGAME_PROGRESS_EVENT));
  } catch {
    /* storage unavailable */
  }
  return next;
}
