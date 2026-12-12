import { useEffect, useRef, useState } from "react";

/**
 * Collapsible section that can be opened by a one-shot request made before it mounted.
 * The request is only PEEKED in the state initialiser (pure, so StrictMode / Suspense
 * re-runs agree). After the panel has opened it scrolls itself to the top of the view,
 * focuses its heading button, and only then clears the request (after a short delay,
 * so a second mount still sees it; the 60 s TTL covers the rest).
 */
export function useOpenRequest(peek: () => boolean, clear: () => void) {
  const [requested] = useState(peek);
  const [open, setOpen] = useState(requested);
  const sectionRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!requested) return;
    const reveal = () => {
      sectionRef.current?.scrollIntoView({ block: "start" });
      headingRef.current?.focus({ preventScroll: true });
    };
    const raf = requestAnimationFrame(reveal);
    // The explorer lays out asynchronously (games load); settle once more, then clear.
    const settle = setTimeout(() => {
      reveal();
      clear();
    }, 600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested]);
  return { open, setOpen, sectionRef, headingRef };
}
