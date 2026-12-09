/** Copy for the resign confirmation dialog. The opponent wins if you resign. */
export function resignConfirmCopy(playerColor: "w" | "b"): { title: string; message: string } {
  const winner = playerColor === "w" ? "Black" : "White";
  return {
    title: "Resign this game?",
    message: `Resigning ends the game immediately and ${winner} wins.`,
  };
}
