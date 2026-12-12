/**
 * State machine for the "Review my mistakes" walkthrough (pure; the component only renders it and
 * performs the effects `effectsOf` asks for). Scoring mirrors DrillTrainer: only the FIRST result of an
 * item is scored (`recorded`), a later solve only marks it solved, a reveal before any try is a miss.
 */
import { winProbFor, type Score } from "../engine/grading";
import { DRILL_ALT_TOLERANCE } from "./drillFilter";
import type { MistakeExample, MistakeType } from "./insights";
import type { GamePhase } from "../types/chess";
import { MISTAKE_LABELS } from "./insights";
import { dropText } from "./reviewMistakes";

/** Wrong moves allowed per item; the answer is revealed after this many misses. */
export const MAX_TRIES = 2;

export type ItemStatus = "open" | "found" | "revealed" | "skipped";

export interface ItemState {
  status: ItemStatus;
  /** Moves tried on this item (checked ones only). */
  tries: number;
  /** Result of the first check (or reveal): null until the item has been answered once. */
  firstTry: boolean | null;
  /** The first result has been scored (recordDrillAttempt / practice log): never score an item twice. */
  recorded: boolean;
}

export interface FlowItem {
  id: string;
  type: MistakeType;
  phase: GamePhase;
  winDrop: number;
  moveNumber: number;
}

export interface FlowState {
  ids: string[];
  index: number;
  items: Record<string, ItemState>;
  /** Showing the end summary. */
  done: boolean;
}

export type FlowAction =
  | { type: "next" }
  | { type: "prev" }
  | { type: "skip" }
  | { type: "attempt"; correct: boolean }
  | { type: "reveal" };

const fresh = (): ItemState => ({ status: "open", tries: 0, firstTry: null, recorded: false });

export function initFlow(ids: readonly string[]): FlowState {
  return { ids: [...ids], index: 0, items: Object.fromEntries(ids.map((id) => [id, fresh()])), done: false };
}

export const currentId = (s: FlowState): string | null => s.ids[s.index] ?? null;
export const currentItem = (s: FlowState): ItemState | null => (currentId(s) ? s.items[currentId(s)!] : null);
/** The answer is out (found or revealed): the engine move may be shown. */
export const isAnswered = (it: ItemState | null): boolean => !!it && (it.status === "found" || it.status === "revealed");

function patch(s: FlowState, f: (it: ItemState) => ItemState): FlowState {
  const id = currentId(s);
  if (!id) return s;
  return { ...s, items: { ...s.items, [id]: f(s.items[id]) } };
}

export function flowReducer(s: FlowState, a: FlowAction): FlowState {
  switch (a.type) {
    case "next":
      if (s.done) return s;
      return s.index + 1 >= s.ids.length ? { ...s, done: true } : { ...s, index: s.index + 1 };
    case "prev":
      if (s.done) return { ...s, done: false, index: Math.max(0, s.ids.length - 1) };
      return { ...s, index: Math.max(0, s.index - 1) };
    case "skip": {
      if (s.done) return s;
      const marked = patch(s, (it) => (it.status === "open" ? { ...it, status: "skipped" } : it));
      return flowReducer(marked, { type: "next" });
    }
    case "attempt":
      if (s.done) return s;
      return patch(s, (it) => {
        if (it.status === "found" || it.status === "revealed") return it;
        const tries = it.tries + 1;
        const firstTry = it.firstTry ?? a.correct;
        const status: ItemStatus = a.correct ? "found" : tries >= MAX_TRIES ? "revealed" : it.status;
        return { status, tries, firstTry, recorded: true };
      });
    case "reveal":
      if (s.done) return s;
      return patch(s, (it) => (it.status === "found" || it.status === "revealed" ? it : { ...it, status: "revealed", firstTry: it.firstTry ?? false, recorded: true }));
  }
}

/** What to persist for a transition of one item: the shared drill recording. */
export function effectsOf(before: ItemState | null, after: ItemState | null): { attempt: { correct: boolean; firstTry: boolean; revealed: boolean } | null; solved: boolean } {
  if (!before || !after) return { attempt: null, solved: false };
  const attempt = !before.recorded && after.recorded ? { correct: after.firstTry === true, firstTry: after.firstTry === true && after.tries <= 1, revealed: after.status === "revealed" && after.tries === 0 } : null;
  return { attempt, solved: before.status !== "found" && after.status === "found" };
}

// ---------------------------------------------------------------- checking a move

export type VerdictKind = "best" | "alt" | "played" | "worse" | "unchecked";
export interface Verdict {
  kind: VerdictKind;
  ok: boolean;
  note: string;
}

export interface JudgeInput {
  item: Pick<MistakeExample, "playedSan" | "bestSan" | "scoreBefore" | "color">;
  /** Best move to compare against (the deeper confirm-search move when one is stored, else the stored one). */
  targetSan: string;
  candidateSan: string;
  /** The user's win chance (0..1) after the candidate, from an engine check; null when it could not run. */
  winChanceAfter: () => Promise<number | null>;
}

/** The drill rule: the best move, or any move within DRILL_ALT_TOLERANCE of it by a depth-14 check; the game move never. */
export async function judgeCandidate(i: JudgeInput): Promise<Verdict> {
  const { item, targetSan, candidateSan } = i;
  if (candidateSan === item.bestSan || candidateSan === targetSan) return { kind: "best", ok: true, note: `${candidateSan} is the engine's top move.` };
  if (candidateSan === item.playedSan) return { kind: "played", ok: false, note: `${candidateSan} is the move you played in the game, the mistake.` };
  const got = await i.winChanceAfter();
  if (got === null || !item.scoreBefore) return { kind: "unchecked", ok: false, note: `Not the expected move (${targetSan}). The engine couldn't check alternatives right now.` };
  const target = winProbFor(item.scoreBefore as Score, item.color);
  if (target - got <= DRILL_ALT_TOLERANCE) return { kind: "alt", ok: true, note: `${candidateSan} also works: the engine rates it about as well as ${item.bestSan}.` };
  return { kind: "worse", ok: false, note: `${candidateSan} is better than the game move, but not good enough.` };
}

// ---------------------------------------------------------------- summary

export interface FlowSummary {
  total: number;
  firstTry: number;
  solvedLater: number;
  revealed: number;
  skipped: number;
  /** Items not found on the first try, in order. */
  misses: FlowItem[];
  missTypes: { type: MistakeType; count: number }[];
  missPhases: { phase: GamePhase; count: number }[];
  biggest: FlowItem | null;
}

export function summarize(state: FlowState, items: readonly FlowItem[]): FlowSummary {
  const byId = new Map(items.map((i) => [i.id, i]));
  let firstTry = 0, solvedLater = 0, revealed = 0, skipped = 0;
  const misses: FlowItem[] = [];
  for (const id of state.ids) {
    const st = state.items[id];
    const it = byId.get(id);
    if (!st || !it) continue;
    if (st.status === "found" && st.firstTry) firstTry++;
    else {
      misses.push(it);
      if (st.status === "found") solvedLater++;
      else if (st.status === "revealed") revealed++;
      else skipped++;
    }
  }
  const count = <K extends string>(keys: K[]) => {
    const m = new Map<K, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  let biggest: FlowItem | null = null;
  for (const i of items) if (!biggest || i.winDrop > biggest.winDrop) biggest = i;
  return {
    total: state.ids.length,
    firstTry,
    solvedLater,
    revealed,
    skipped,
    misses,
    missTypes: count(misses.map((m) => m.type)).map(([type, n]) => ({ type, count: n })),
    missPhases: count(misses.map((m) => m.phase)).map(([phase, n]) => ({ phase, count: n })),
    biggest,
  };
}

export const summaryHeadline = (s: Pick<FlowSummary, "firstTry" | "total">): string => `You found ${s.firstTry} of ${s.total} on the first try`;

export const biggestSwingText = (b: FlowItem | null): string => (b ? `Biggest swing: move ${b.moveNumber} (${dropText(b.winDrop)})` : "");

/** "Missed: 2 Left material en prise, 1 Opening inaccuracy. By phase: 2 middlegame, 1 opening." Empty when nothing was missed. */
export function missesText(s: Pick<FlowSummary, "missTypes" | "missPhases">): string {
  if (!s.missTypes.length) return "";
  const t = s.missTypes.map((m) => `${m.count} ${MISTAKE_LABELS[m.type].toLowerCase()}`).join(", ");
  const p = s.missPhases.map((m) => `${m.count} ${m.phase}`).join(", ");
  return `Missed: ${t}. By phase: ${p}.`;
}

/** "Mistake 2 of 5 - move 17, middlegame - Blunder" (plain hyphen, no em dashes). */
export function stepHeader(index: number, total: number, it: Pick<MistakeExample, "moveNumber" | "phase">, gradeName: string): string {
  return `Mistake ${index + 1} of ${total} - move ${it.moveNumber}, ${it.phase} - ${gradeName}`;
}

// ---------------------------------------------------------------- keyboard

export type MistakeKey = "next" | "prev" | "reveal" | "exit";

/** Walkthrough shortcuts: N / P next / previous, Enter show answer, Esc exit. Left alone while typing or when a button has focus (Enter). */
export function mistakeKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: unknown }): MistakeKey | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const el = e.target as { tagName?: unknown; isContentEditable?: unknown } | null;
  const tag = el && typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable === true) return null;
  switch (e.key) {
    case "n":
    case "N":
      return "next";
    case "p":
    case "P":
      return "prev";
    case "Enter":
      return tag === "BUTTON" || tag === "A" ? null : "reveal";
    case "Escape":
      return "exit";
    default:
      return null;
  }
}
