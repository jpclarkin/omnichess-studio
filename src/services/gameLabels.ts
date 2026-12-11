/** Pure helpers for how stored games are named and described in Review. */

export type Side = "w" | "b";
export interface PlayerInfo {
  name: string;
  rating: number | null;
}
export interface PlayersByColor {
  w: PlayerInfo;
  b: PlayerInfo;
}

/** "name (rating)", or just the name when there is no rating. */
export function formatPlayer(p: PlayerInfo): string {
  return p.rating ? `${p.name} (${p.rating})` : p.name;
}

/**
 * Human-readable "how it ended" for the *loser's* or the game's termination value, as stored by
 * Chess.com (game result codes) and Lichess (status). `outcome` is from the user's point of view.
 * Returns e.g. "won on time", "lost by resignation", "drawn by repetition".
 */
export function terminationText(termination: string, outcome: "win" | "loss" | "draw"): string {
  const t = termination.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const verb = outcome === "win" ? "won" : outcome === "loss" ? "lost" : "drawn";
  switch (t) {
    case "timeout":
    case "outoftime":
    case "time":
      return outcome === "draw" ? "drawn (time ran out, insufficient material)" : `${verb} on time`;
    case "timevsinsufficient":
    case "timevsinsufficientmaterial":
      return "drawn (time ran out, insufficient material)";
    case "resign":
    case "resigned":
      return `${verb} by resignation`;
    case "checkmate":
    case "checkmated":
    case "mate":
      return `${verb} by checkmate`;
    case "abandoned":
      return `${verb} by abandonment`;
    case "stalemate":
      return "drawn by stalemate";
    case "agreed":
    case "draw":
      return "drawn by agreement";
    case "repetition":
      return "drawn by repetition";
    case "insufficient":
      return "drawn by insufficient material";
    case "50move":
    case "fiftymove":
      return "drawn by the 50-move rule";
    case "kingofthehill":
      return `${verb} (king of the hill)`;
    case "threecheck":
      return `${verb} (three checks)`;
    case "cheat":
      return `${verb} (opponent violated fair play)`;
    case "nostart":
    case "aborted":
      return "game aborted";
    case "variantend":
      return `${verb} (variant ending)`;
    case "bughousepartnerlose":
      return `${verb} (partner lost)`;
    case "timevalue":
      return outcome === "draw" ? "drawn (time ran out, insufficient material)" : `${verb} on time`;
    case "unknownfinish":
    case "unknown":
    case "":
      return verb;
    default:
      return `${verb} (${termination.replace(/[_-]+/g, " ")})`;
  }
}

/** Banner text for a stored game opened in Review. */
export function storedGameBanner(
  rec: { white: PlayerInfo; black: PlayerInfo; outcome: "win" | "loss" | "draw"; termination: string }
): string {
  return `${formatPlayer(rec.white)} vs ${formatPlayer(rec.black)} • You ${terminationText(rec.termination, rec.outcome)}`;
}

/** Short result line for a stored game, e.g. "You won on time". */
export function storedResultLine(rec: { outcome: "win" | "loss" | "draw"; termination: string }): string {
  const t = terminationText(rec.termination, rec.outcome);
  if (t === "game aborted") return "Game aborted";
  return rec.outcome === "draw" ? `Game ${t}` : `You ${t}`;
}

export interface SideLabel {
  name: string;
  sub: string;
}

/** Name + subtitle shown on each side of the board in Review. */
export function reviewSideLabel(
  color: Side,
  opts: { players: PlayersByColor | null; engine: { level: string } | null; playerColor: Side }
): SideLabel {
  const sub = color === "w" ? "White" : "Black";
  if (opts.players) {
    const p = opts.players[color];
    return { name: p.name, sub: p.rating ? `${sub} • ${p.rating}` : sub };
  }
  if (opts.engine && color !== opts.playerColor) return { name: "Stockfish", sub: opts.engine.level };
  return { name: color === opts.playerColor ? "You" : "Opponent", sub };
}

/** Capitalised result for the Games table, e.g. "Lost on time", "Won by resignation", "Drawn by repetition". */
export function gameResultLabel(rec: { outcome: "win" | "loss" | "draw"; termination: string }): string {
  const t = terminationText(rec.termination, rec.outcome);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
