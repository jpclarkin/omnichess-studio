import { describe, expect, it } from "vitest";
import { restoreFocus } from "../components/improve/focusReturn";
import { PREFERENCES_UI_ENABLED } from "../services/coachingPrefs";

function fakeEl(opts: { connected?: boolean; takesFocus?: boolean } = {}) {
  const state = { focused: 0, active: null as unknown };
  const el = {
    isConnected: opts.connected ?? true,
    focus() {
      state.focused++;
      if (opts.takesFocus !== false || state.focused > 1) state.active = el;
    },
  };
  return { el, state };
}

describe("restoreFocus", () => {
  it("focuses the opener and does not retry when it took focus", () => {
    const { el, state } = fakeEl();
    const queue: Array<() => void> = [];
    expect(restoreFocus(el, () => state.active, (fn) => queue.push(fn))).toBe(true);
    expect(state.focused).toBe(1);
    expect(queue).toHaveLength(0);
  });

  it("retries once after the current task when focus was dropped", () => {
    const { el, state } = fakeEl({ takesFocus: false });
    const queue: Array<() => void> = [];
    restoreFocus(el, () => state.active, (fn) => queue.push(fn));
    expect(queue).toHaveLength(1);
    queue[0]();
    expect(state.focused).toBe(2);
    expect(state.active).toBe(el);
  });

  it("does nothing without an opener or when it left the page", () => {
    expect(restoreFocus(null, () => null)).toBe(false);
    const { el, state } = fakeEl({ connected: false });
    expect(restoreFocus(el, () => state.active)).toBe(false);
    expect(state.focused).toBe(0);
  });
});

describe("preferences entry points", () => {
  it("are hidden for now", () => {
    expect(PREFERENCES_UI_ENABLED).toBe(false);
  });
});
