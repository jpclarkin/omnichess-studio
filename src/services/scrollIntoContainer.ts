/**
 * Pure math for "scroll the container so the child is visible" (the container-only equivalent of
 * `scrollIntoView({ block: "nearest" })`). Unlike scrollIntoView it never scrolls ancestors, so the
 * page (and the board above a move list) stays where it is.
 * All rects are viewport-relative (getBoundingClientRect top/bottom).
 */
export function scrollTopToReveal(
  containerTop: number,
  containerBottom: number,
  childTop: number,
  childBottom: number,
  currentScrollTop: number,
): number {
  if (childTop < containerTop) return currentScrollTop - (containerTop - childTop);
  if (childBottom > containerBottom) {
    // Never push the child's top above the container top when the child is taller than the container.
    const delta = Math.min(childBottom - containerBottom, childTop - containerTop);
    return currentScrollTop + delta;
  }
  return currentScrollTop;
}

/** Scroll only `container` so `child` is visible. Does not move the page. */
export function scrollChildIntoContainer(container: HTMLElement, child: HTMLElement): void {
  const c = container.getBoundingClientRect();
  const r = child.getBoundingClientRect();
  const next = scrollTopToReveal(c.top, c.bottom, r.top, r.bottom, container.scrollTop);
  if (next === container.scrollTop) return;
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  container.scrollTo({ top: next, behavior: reduce ? "auto" : "smooth" });
}
