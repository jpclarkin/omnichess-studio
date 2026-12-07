/** Minimal shape of the element whose scrolling is locked (document.body). */
export interface ScrollLockTarget {
  style: { overflow: string };
}

let lockCount = 0;
let savedOverflow = "";

/**
 * Lock background scroll. Ref-counted so nested/overlapping locks are safe.
 * Returns an idempotent release function that restores the original overflow
 * once the last lock is released.
 */
export function lockScroll(target: ScrollLockTarget): () => void {
  if (lockCount === 0) {
    savedOverflow = target.style.overflow;
    target.style.overflow = "hidden";
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount -= 1;
    if (lockCount === 0) target.style.overflow = savedOverflow;
  };
}
