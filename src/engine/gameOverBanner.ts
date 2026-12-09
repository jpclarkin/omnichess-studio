export type GameOverBannerInput = {
  gameOverReason: string | null;
  mode: string;
  /** A stored or pasted game opened for review: the banner adds nothing there. */
  openedForReview: boolean;
  /** The reason text the user last dismissed, if any. */
  dismissedFor: string | null;
};

/** Whether to show the "game concluded" banner (only for a live game's board). */
export function shouldShowGameOverBanner({ gameOverReason, mode, openedForReview, dismissedFor }: GameOverBannerInput): boolean {
  if (!gameOverReason || openedForReview) return false;
  if (mode !== "vs-computer" && mode !== "pass-play") return false;
  return dismissedFor !== gameOverReason;
}
