/**
 * Helpers for pattern-based Plan focus areas. Kept free of runtime imports so data/resources.ts can use
 * it without an import cycle with coachPlan.
 *
 * A pattern focus id is `pattern:<nearest static focus>:<pattern id>`, so the static focus used for
 * resources can be recovered from the id alone (saved plans only store the id).
 */
export type StaticFocusId = "hung_material" | "missed_tactic" | "mates" | "opening" | "endgame" | "positional" | "time_trouble" | "conversion";
export type PatternFocusId = `pattern:${StaticFocusId}:${string}`;

const STATIC_IDS: readonly string[] = ["hung_material", "missed_tactic", "mates", "opening", "endgame", "positional", "time_trouble", "conversion"];

export const isPatternFocusId = (id: string): id is PatternFocusId => id.startsWith("pattern:");

/** The static focus area whose lessons and resources fit this id best (itself for a static id). */
export function staticFocusOf(id: string): StaticFocusId {
  if (!isPatternFocusId(id)) return id as StaticFocusId;
  const s = id.split(":")[1];
  return STATIC_IDS.includes(s) ? (s as StaticFocusId) : "positional";
}

/** Nearest static focus area for a pattern's dimensions (time, position state, opening, phase, captures, checks). */
export function nearestStaticFocus(d: { time?: string; state?: string; opening?: string; phase?: string; capture?: string; check?: string; moveNo?: string }): StaticFocusId {
  if (d.time === "low") return "time_trouble";
  if (d.state === "ahead") return "conversion";
  if (d.opening || d.phase === "opening") return "opening";
  if (d.phase === "endgame") return "endgame";
  if (d.check) return "missed_tactic";
  if (d.capture === "capture") return "missed_tactic";
  return "positional";
}

/**
 * A pattern may become a Plan priority only when it names something specific the player can act on:
 * a piece, an opening, a clearly ahead/behind state, a time-left bucket, a capture/check, or an opponent band.
 * Phase, move-number bucket, colour and time control alone ("Moves in the middlegame") are too generic.
 */
export function isSpecificPattern(d: { piece?: string; opening?: string; state?: string; time?: string; capture?: string; check?: string; opponent?: string }): boolean {
  // Only a low clock names something to fix; "a moderate clock" or "plenty of time" alone does not.
  return !!(d.piece || d.opening || d.time === "low" || d.capture || d.check || d.opponent || d.state === "ahead" || d.state === "behind");
}
