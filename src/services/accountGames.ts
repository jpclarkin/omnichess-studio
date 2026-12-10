/**
 * Group the saved games by the account they were played on, so games from an account the user no longer
 * uses can be reviewed and deleted. Pure: no browser or network APIs.
 */
import type { GameRecord } from "./gameTypes";

export type AccountPlatform = "chess.com" | "lichess";

export interface AccountGroup {
  /** `${platform}:${lowercased username}` */
  key: string;
  platform: AccountPlatform;
  /** The name as it appears most often in the games. */
  username: string;
  count: number;
  analyzed: number;
  firstEndTime: number;
  lastEndTime: number;
  ids: string[];
  /** This account is still set up for syncing, so its games would come back on the next sync. */
  syncing: boolean;
}

/** The user's own name in a game: the name on their side of the board. */
export function ownName(g: Pick<GameRecord, "white" | "black" | "playerColor">): string {
  return (g.playerColor === "w" ? g.white.name : g.black.name).trim();
}

/**
 * One group per (platform, username), newest activity first. Local games (played against the engine here)
 * and games with no readable name are not part of any account.
 * `syncing` marks the accounts that are still entered in the sync settings (names compare case-insensitively).
 */
export function groupByAccount(games: GameRecord[], syncing: { chesscomUsername: string; lichessUsername: string }): AccountGroup[] {
  const groups = new Map<string, AccountGroup & { names: Map<string, number> }>();
  for (const g of games) {
    if (g.platform !== "chess.com" && g.platform !== "lichess") continue;
    const name = ownName(g);
    if (!name) continue;
    const key = `${g.platform}:${name.toLowerCase()}`;
    let grp = groups.get(key);
    if (!grp) {
      const configured = (g.platform === "chess.com" ? syncing.chesscomUsername : syncing.lichessUsername).trim().toLowerCase();
      grp = {
        key, platform: g.platform, username: name, count: 0, analyzed: 0, firstEndTime: g.endTime, lastEndTime: g.endTime,
        ids: [], syncing: configured === name.toLowerCase(), names: new Map(),
      };
      groups.set(key, grp);
    }
    grp.count++;
    if (g.analysis) grp.analyzed++;
    grp.firstEndTime = Math.min(grp.firstEndTime, g.endTime);
    grp.lastEndTime = Math.max(grp.lastEndTime, g.endTime);
    grp.ids.push(g.id);
    grp.names.set(name, (grp.names.get(name) ?? 0) + 1);
  }
  return [...groups.values()]
    .map(({ names, ...rest }) => ({ ...rest, username: [...names.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.lastEndTime - a.lastEndTime);
}

/** What the confirmation says before anything is deleted. */
export function deletionSummary(group: Pick<AccountGroup, "count" | "analyzed">, cloud: boolean): string[] {
  const games = `${group.count} ${group.count === 1 ? "game" : "games"}`;
  const lines = [`This permanently removes ${games} from this browser${cloud ? " and from your cloud copy" : ""}.`];
  if (group.analyzed) {
    lines.push(`${group.analyzed} ${group.analyzed === 1 ? "has" : "have"} been analyzed; that analysis is deleted too and would have to be run again.`);
  }
  lines.push("Nothing is deleted on Chess.com or Lichess.");
  return lines;
}
