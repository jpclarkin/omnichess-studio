import type { BotProfile } from "../types/chess";

/** How many rungs the bot ladder has (BOT_PROFILES). Passed in so tests don't depend on the data file. */
export function botSubtitle(bot: Pick<BotProfile, "level" | "strengthLabel">, rungs: number): string {
  // "Level 4" is the bot's place on the app's ladder, not a strength: say so, so it can't be misread next to
  // "Skill Level 4" or an Elo. Custom bots (play it out) carry their own descriptive level text and are left alone.
  const m = /^Level (\d+)$/.exec(bot.level);
  const rung = m ? `Level ${m[1]} of ${rungs}` : bot.level;
  return `${rung} · ${bot.strengthLabel}`;
}
