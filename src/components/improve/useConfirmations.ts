import { useEffect, useRef, useState } from "react";
import type { MistakeExample } from "../../services/insights";
import type { DrillProgress } from "../../services/coachPlan";
import { isDue } from "../../services/drillFilter";
import { confirmLog, type ConfirmResult } from "../../services/confirmSearch";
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
    const off = confirmLog.subscribe(() => setConfirmed(confirmLog.snapshot()));
    return () => {
      alive = false;
      off();
    };
  }, []);

  useEffect(() => {
    src.current = { mistakes, progress };
    worker.current?.poke();
  }, [mistakes, progress]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void confirmLog.ready().then(() => {
      if (!alive) return;
      const w = startConfirmWorker(
        () => {
          const now = Date.now();
          return candidatesFrom(src.current.mistakes, (id) => isDue(id, src.current.progress, now));
        },
        (s) => alive && setWorkerState(s),
      );
      worker.current = w;
      w.start();
    });
    return () => {
      alive = false;
      worker.current?.stop();
      worker.current = null;
    };
  }, [enabled]);

  return { confirmed, workerState: enabled ? workerState : null };
}
