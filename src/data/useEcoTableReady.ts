import { useEffect, useState } from "react";
import { ecoTableReady, isEcoTableLoaded } from "./openings";

/** True once the lazily loaded ECO table is available; use it as a memo dependency. */
export function useEcoTableReady(): boolean {
  const [ready, setReady] = useState(isEcoTableLoaded());
  useEffect(() => {
    let live = true;
    void ecoTableReady.then(() => {
      if (live) setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return ready;
}
