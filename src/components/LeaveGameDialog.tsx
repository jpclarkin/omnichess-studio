import React, { useEffect, useRef } from "react";
import { lockScroll } from "../services/scrollLock";

interface LeaveGameDialogProps {
  message: string;
  /** Heading; defaults to the leave-a-timed-game wording. */
  title?: string;
  /** Safe button (focused first, also Esc/backdrop); defaults to "Stay". */
  stayLabel?: string;
  /** Proceeding button; defaults to "Leave". */
  leaveLabel?: string;
  onStay: () => void;
  onLeave: () => void;
}

/** Confirmation shown before leaving a timed game whose clock keeps running. Esc = Stay. */
export const LeaveGameDialog: React.FC<LeaveGameDialogProps> = ({
  message,
  title = "Your game is still running",
  stayLabel = "Stay",
  leaveLabel = "Leave",
  onStay,
  onLeave,
}) => {
  const stayRef = useRef<HTMLButtonElement>(null);
  const leaveRef = useRef<HTMLButtonElement>(null);
  const onStayRef = useRef(onStay);
  useEffect(() => {
    onStayRef.current = onStay;
  });

  useEffect(() => {
    const release = lockScroll(document.body);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    stayRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onStayRef.current();
      } else if (e.key === "Tab") {
        // Keep focus inside the two-button dialog.
        const first = stayRef.current;
        const last = leaveRef.current;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      release();
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onStay();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-game-title"
        aria-describedby="leave-game-desc"
        className="bg-[#161821] rounded-xl border border-[#333a4d] shadow-2xl max-w-sm w-full p-5"
      >
        <h3 id="leave-game-title" className="text-white font-bold text-base mb-1">
          {title}
        </h3>
        <p id="leave-game-desc" className="text-sm text-slate-300 mb-4">
          {message}
        </p>
        <div className="flex justify-end gap-2">
          <button
            ref={stayRef}
            type="button"
            onClick={onStay}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
          >
            {stayLabel}
          </button>
          <button
            ref={leaveRef}
            type="button"
            onClick={onLeave}
            className="px-3 py-1.5 rounded-lg border border-[#373e52] text-slate-300 hover:text-white hover:bg-[#222736] text-xs font-medium cursor-pointer"
          >
            {leaveLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
