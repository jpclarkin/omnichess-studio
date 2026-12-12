import { useEffect, useState } from "react";
import { gameStore } from "../services/gameStore";
import { collectMissedTactics, type MatchData } from "../services/engineMatchSource";

interface BankRow {
  i: string;
  f: string;
  t: string;
}

/** Loads the user's analysed games, the offline puzzle bank and the missed-tactic positions once. `enabled` false skips loading. */
export function useMatchData(enabled = true): MatchData | null {
  const [data, setData] = useState<MatchData | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let dead = false;
    void (async () => {
      let games: MatchData["games"] = [];
      try {
        games = (await gameStore.all()).filter((g) => g.analysis).map((g) => ({ id: g.id, playerColor: g.playerColor, analysis: g.analysis }));
      } catch {
        /* no archive: puzzle and opening positions only */
      }
      let bank: MatchData["bank"] = [];
      try {
        bank = ((await import("../data/puzzleBank.json")).default as BankRow[]).map((b) => ({ id: b.i, fen: b.f, theme: b.t }));
      } catch {
        /* bank unavailable: own games and openings only */
      }
      if (!dead) setData({ games, bank, missed: collectMissedTactics(games) });
    })();
    return () => {
      dead = true;
    };
  }, [enabled]);
  return data;
}
