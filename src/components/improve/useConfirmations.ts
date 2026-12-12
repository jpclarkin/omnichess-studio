import { useEffect, useMemo, useRef, useState } from "react";
import type { MistakeExample } from "../../services/insights";
import type { DrillProgress } from "../../services/coachPlan";
import { isDue } from "../../services/drillFilter";
import { confirmLog, hiddenIds, type ConfirmResult } from "../../services/confirmSearch";
import { createThrottle, UI_UPDATE_MS } from "../../services/confirmSchedule";
import { candidatesFrom, startConfirmWorker, type ConfirmWorker, type WorkerState } from "../../services/confirmWorker";

/**
 * Stored deeper-search results (live) plus the background worker that produces them while `enabled`.
 * The worker never blocks the UI: unchecked drills behave exactly as before.
 */
export function useConfirmations(mistakes: MistakeExample[], progress: Record<string, DrillProgress>, enabled: boolean) {
  const [confirmed, setConfirmed] = useState<ReadonlyMap<string, ConfirmResult>>(() => confirmLog.snapshot());
  const [workerState, setWorkerState] = useState<WorkerState | null>(null);
  const src = useRef({ mistakes, progress });
  const worker = useRef<ConfirmWorker | null>(null);

  useEffect(() => {
    let alive = true;
    void confirmLog.ready().then(() => alive && setConfirmed(confirmLog.snapshot()));
    // Results arrive every few seconds; applying each one re-renders ImproveView and recomputes every
    // drill count, so batch them (latest snapshot wins, at most one React update per UI_UPDATE_MS).
    const t = createThrottle<ReadonlyMap<string, ConfirmResult>>(setConfirmed, UI_UPDATE_MS);
    const off = confirmLog.subscribe(() => t.push(confirmLog.snapshot()));
    return () => {
      alive = false;
      off();
      t.cancel();
    };
  }, []);

  useEffect(() => {
    src.current = { mistakes, progress };
    worker.current?.poke();
  }, [mistakes, progress]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let lastPaused: WorkerState["paused"] = null;
    const tState = createThrottle<WorkerState>((s) => {
          // Pause/resume changes show at once; the pending-count ticking is batched.
          if (!alive) return;
          if (s.paused !== lastPaused || s.pending === 0) {
            lastPaused = s.paused;
            tState.cancel();
            setWorkerState(s);
          } else tState.push(s);
        }, UI_UPDATE_MS);
    void confirmLog.ready().then(() => {
      if (!alive) return;
      const w = startConfirmWorker(
        () => {
          const now = Date.now();
          return candidatesFrom(src.current.mistakes, (id) => isDue(id, src.current.progress, now));
        },
        (s) => {
          // Pause/resume changes show at once; the pending-count ticking is batched.
          if (!alive) return;
          if (s.paused !== lastPaused || s.pending === 0) {
            lastPaused = s.paused;
            tState.cancel();
            setWorkerState(s);
          } else tState.push(s);
        },
      );
      worker.current = w;
      w.start();
    });
    return () => {
      alive = false;
      tState.cancel();
      worker.current?.stop();
      worker.current = null;
    };
  }, [enabled]);

  // Only "softened" / "reversed" results hide drills. A new "confirmed" result must not change this set's
  // identity, or every drill count would be recomputed for nothing.
  const hiddenKey = useMemo(() => [...hiddenIds(confirmed)].sort().join("|"), [confirmed]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hiddenAlways = useMemo<ReadonlySet<string>>(() => hiddenIds(confirmed), [hiddenKey]);

  return { confirmed, hiddenAlways, workerState: enabled ? workerState : null };
}
