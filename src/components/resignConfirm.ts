/**
 * Who resigns. Against the engine it is always the human side; in Pass & Play it is the side to
 * move (both players share the device, so the one whose turn it is clicks Resign).
 */
export function resigningSide(
  mode: "pass-play" | "vs-computer" | string,
  turn: "w" | "b",
  playerColor: "w" | "b",
): "w" | "b" {
  return mode === "pass-play" ? turn : playerColor;
}

const name = (c: "w" | "b") => (c === "w" ? "White" : "Black");

/** Copy for the resign confirmation dialog. The opponent wins if the resigning side resigns. */
export function resignConfirmCopy(resigning: "w" | "b", named = false): { title: string; message: string } {
  const winner = name(resigning === "w" ? "b" : "w");
  return {
    title: "Resign this game?",
    message: named
      ? `${name(resigning)} resigns. ${winner} wins.`
      : `Resigning ends the game immediately and ${winner} wins.`,
  };
}

/** Game-over banner text for a resignation. */
export function resignBanner(resigning: "w" | "b", named = false): string {
  const winner = name(resigning === "w" ? "b" : "w");
  return named ? `${name(resigning)} resigned. ${winner} wins.` : `Player resigned. ${winner} wins.`;
}
