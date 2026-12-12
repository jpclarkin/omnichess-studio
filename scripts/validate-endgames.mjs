#!/usr/bin/env node
/**
 * Verifies every position in src/data/endgames.ts against the Lichess 7-piece Syzygy tablebase.
 *
 * Privacy: only positions (FENs of these study positions) are sent to tablebase.lichess.ovh, never any user data.
 *
 * For each position it checks:
 *  - the FEN is legal, has <= 7 pieces, and the user is on move (unless the entry sets engineMovesFirst)
 *  - the tablebase result for the user's colour matches the goal (win -> "win", draw -> "draw")
 *  - the stored `line` (both sides' moves from the FEN) replays legally, and every move keeps the result:
 *      * a draw is kept by any drawing move
 *      * a win is kept by any winning move; the user's moves must also be among the best 2 distinct win
 *        lengths (DTM when the tablebase gives it, else DTZ), so a listed key move is never a slow detour
 *      * the opponent's replies must be the best result available to them
 *  - `keyMoves` are exactly the user's moves of `line`
 *  - every symmetry variant (mirror / colour swap, see endgameVariants.ts) has the same result
 * The table at the end shows position, goal, tablebase category (user's view), DTM/DTZ, key moves and variants.
 *
 * Requests are throttled (~1 per 300 ms) and cached in scripts/.cache/tablebase.json (git-ignored), so reruns are fast.
 * If the tablebase cannot be reached the script falls back to the old Stockfish depth-22 check of each root position
 * and prints a clear "unverified by tablebase" warning; the exit code is non-zero only for real failures.
 * Usage: node scripts/validate-endgames.mjs [--no-variants] [--engine-only]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Chess } from "chess.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const { ENDGAMES } = await import(pathToFileURL(path.join(root, "src/data/endgames.ts")).href);
const { symmetryVariants } = await import(pathToFileURL(path.join(root, "src/services/endgameVariants.ts")).href);

// ---- Tablebase client with cache and throttle ----

const CACHE_DIR = path.join(root, "scripts/.cache");
const CACHE_FILE = path.join(CACHE_DIR, "tablebase.json");
const THROTTLE_MS = 300;
const API = "https://tablebase.lichess.ovh/standard?fen=";
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")); } catch { /* first run */ }
let lastRequest = 0;
let networkDown = false;

const norm = (fen) => fen.split(" ").slice(0, 4).join(" ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function saveCache() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
}

/** The tablebase answer for a FEN (cached). Throws on network failure. */
async function tb(fen) {
  const key = norm(fen);
  if (cache[key]) return cache[key];
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastRequest + THROTTLE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    const res = await fetch(API + encodeURIComponent(fen));
    if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`tablebase HTTP ${res.status} for ${fen}`);
    const d = await res.json();
    const slim = {
      category: d.category, dtz: d.dtz, dtm: d.dtm,
      moves: (d.moves ?? []).map((m) => ({ uci: m.uci, san: m.san, category: m.category, dtz: m.dtz, dtm: m.dtm })),
    };
    cache[key] = slim;
    return slim;
  }
  throw new Error("tablebase rate limit (HTTP 429) did not clear");
}

const INVERT = { win: "loss", loss: "win", draw: "draw", "cursed-win": "blessed-loss", "blessed-loss": "cursed-win", unknown: "unknown" };
const pieceCount = (fen) => [...fen.split(" ")[0]].filter((c) => /[a-zA-Z]/.test(c)).length;
const uciOf = (m) => m.from + m.to + (m.promotion ?? "");

/** Win length of a move for ranking: DTM when present, else DTZ (absolute plies). */
const winLen = (m) => Math.abs(m.dtm ?? m.dtz ?? 0);

/** Checks one move from `fen` (SAN). Returns an issue string or null.. */
async function checkMove(fen, san) {
  const g = new Chess(fen);
  let mv;
  try { mv = g.move(san); } catch { return `${san} is illegal`; }
  const d = await tb(fen);
  if (!d.moves.length) return `no tablebase moves at ${fen}`;
  const entry = d.moves.find((m) => m.uci === uciOf(mv));
  if (!entry) return `${san} not in tablebase move list`;
  // A move's category is from the point of view of the side to move AFTER it, so the mover's result is the inverse.
  const mover = INVERT[entry.category];
  if (mover !== d.category) return `${san} changes the result ${d.category} -> ${mover}`;
  if (d.category === "win") {
    const wins = d.moves.filter((m) => INVERT[m.category] === "win");
    const lens = [...new Set(wins.map(winLen))].sort((a, b) => a - b);
    if (!lens.slice(0, 2).includes(winLen(entry))) return `${san} is a slow win (${winLen(entry)} plies vs best ${lens[0]})`;
  }
  return null;
}

async function checkLine(e) {
  const issues = [];
  let fen = e.fen;
  const g = new Chess(fen);
  const userTurn = e.userColor === "white" ? "w" : "b";
  const userMoves = [];
  for (let i = 0; i < e.line.length; i++) {
    const isUser = g.turn() === userTurn;
    const issue = await checkMove(g.fen(), e.line[i]);
    if (issue) { issues.push(`line[${i}] ${issue}`); break; }
    if (isUser) userMoves.push(e.line[i]);
    g.move(e.line[i]);
  }
  if (!issues.length && JSON.stringify(userMoves) !== JSON.stringify(e.keyMoves)) {
    issues.push(`keyMoves (${e.keyMoves.join(" ")}) are not the user's moves of the line (${userMoves.join(" ")})`);
  }
  return issues;
}

/** Category from the user's point of view at the start. */
function userView(category, fen, userColor) {
  const onMove = new Chess(fen).turn() === (userColor === "white" ? "w" : "b");
  return onMove ? category : INVERT[category];
}

async function tablebaseRun() {
  const rows = [];
  const ids = new Set();
  for (const e of ENDGAMES) {
    const issues = [];
    if (ids.has(e.id)) issues.push("duplicate id");
    ids.add(e.id);
    let view = "-", depthInfo = "-", keyOk = "-", varOk = "-";
    let g = null;
    try { g = new Chess(e.fen); } catch (err) { issues.push("illegal FEN: " + err.message); }
    if (g) {
      if (pieceCount(e.fen) > 7) issues.push("more than 7 pieces: not in the tablebase");
      const userMoves = g.turn() === (e.userColor === "white" ? "w" : "b");
      if (!userMoves && !e.engineMovesFirst) issues.push(`side to move is ${g.turn()} but userColor is ${e.userColor} (set engineMovesFirst)`);
      if (e.goal !== e.expectedResult) issues.push("goal and expectedResult differ");
      if (!e.line?.length) issues.push("no stored line");
      const d = await tb(e.fen);
      view = userView(d.category, e.fen, e.userColor);
      depthInfo = d.dtm != null && d.category === "win" ? `dtm ${Math.abs(d.dtm)}` : d.dtz != null && d.category !== "draw" ? `dtz ${Math.abs(d.dtz)}` : "-";
      if (e.goal === "win" && view !== "win") issues.push(`goal is a win but the tablebase says ${view} for the user`);
      if (e.goal === "draw" && view !== "draw") issues.push(`goal is a draw but the tablebase says ${view} for the user`);
      const lineIssues = e.line?.length ? await checkLine(e) : [];
      keyOk = lineIssues.length ? "NO" : "yes";
      issues.push(...lineIssues);
      if (!args.has("--no-variants")) {
        const bad = [];
        const vs = e.random ? [] : symmetryVariants(e);
        for (const v of vs) {
          if (v.fen === e.fen) continue;
          const vd = await tb(v.fen);
          const vv = userView(vd.category, v.fen, v.userColor);
          if (vv !== view) bad.push(`${v.kind} is ${vv}`);
        }
        varOk = e.random ? "random" : bad.length ? "NO" : "yes";
        issues.push(...bad.map((b) => "variant " + b));
      }
    }
    rows.push({ id: e.id, goal: e.goal, view, depthInfo, keyOk, varOk, keys: (e.keyMoves ?? []).join(" "), issues });
    saveCache();
  }
  return rows;
}

// ---- Fallback: the old engine check (only when the tablebase is unreachable) ----

async function engineRun(depth = 22) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "omnichess-sf-"));
  fs.copyFileSync(path.join(root, "public/stockfish/stockfish.js"), path.join(tmp, "stockfish.cjs"));
  fs.copyFileSync(path.join(root, "public/stockfish/stockfish.wasm"), path.join(tmp, "stockfish.wasm"));
  const sf = spawn("node", [path.join(tmp, "stockfish.cjs")], { cwd: tmp });
  let buf = "", waiters = [];
  sf.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      waiters.forEach((w) => w(line));
    }
  });
  const run = (cmd, until) => new Promise((res) => {
    const lines = [];
    const w = (l) => { lines.push(l); if (until(l)) { waiters = waiters.filter((x) => x !== w); res(lines); } };
    waiters.push(w);
    sf.stdin.write(cmd + "\n");
  });
  await run("uci", (l) => l === "uciok");
  await run("isready", (l) => l === "readyok");
  const rows = [];
  for (const e of ENDGAMES) {
    const issues = [];
    let ev = "-";
    try {
      const g = new Chess(e.fen);
      const lines = await run(`position fen ${e.fen}\ngo depth ${depth}`, (l) => l.startsWith("bestmove"));
      let last = null;
      for (const l of lines) {
        const m = l.match(/ depth (\d+) .*?score (cp|mate) (-?\d+)/);
        if (m && +m[1] === depth) last = { kind: m[2], v: +m[3] };
      }
      if (!last) issues.push("no engine result");
      else {
        const sign = g.turn() === (e.userColor === "white" ? "w" : "b") ? 1 : -1;
        const cp = sign * (last.kind === "mate" ? (last.v > 0 ? 10000 : -10000) : last.v);
        ev = last.kind === "mate" ? `#${sign * last.v}` : (cp / 100).toFixed(2);
        // Stockfish alone cannot score the long minor-piece mates (K+B+B, K+B+N) as won: accept any clear plus there.
        if (e.goal === "win" && cp < (e.random ? 100 : 300)) issues.push(`win goal but eval ${ev}`);
        if (e.goal === "draw" && Math.abs(cp) > 30) issues.push(`draw goal but eval ${ev}`);
      }
      let replay = new Chess(e.fen);
      for (const san of e.line ?? []) replay.move(san);
    } catch (err) { issues.push(String(err.message ?? err)); }
    rows.push({ id: e.id, goal: e.goal, view: `eval ${ev}`, depthInfo: "-", keyOk: "unverified", varOk: "unverified", keys: (e.keyMoves ?? []).join(" "), issues });
  }
  sf.stdin.write("quit\n");
  fs.rmSync(tmp, { recursive: true, force: true });
  return rows;
}

// ---- Main ----

let rows;
let mode = "tablebase";
if (args.has("--engine-only")) {
  networkDown = true;
} else {
  try { await tb("8/8/8/8/8/2k5/8/R3K3 w - - 0 1"); } catch (err) { networkDown = true; console.warn(`Tablebase unreachable (${err.message}).`); }
}
if (networkDown) {
  mode = "engine";
  console.warn("WARNING: UNVERIFIED BY TABLEBASE. Falling back to the Stockfish depth-22 check of each root position; key moves and variants are NOT verified.");
  rows = await engineRun(22);
} else {
  rows = await tablebaseRun();
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`\n${pad("position", 22)}${pad("goal", 6)}${pad("tablebase (user)", 18)}${pad("depth", 10)}${pad("line ok", 11)}${pad("variants", 12)}key moves`);
for (const r of rows) {
  console.log(`${pad(r.id, 22)}${pad(r.goal, 6)}${pad(r.view, 18)}${pad(r.depthInfo, 10)}${pad(r.keyOk, 11)}${pad(r.varOk, 12)}${r.keys}${r.issues.length ? "   <-- " + r.issues.join("; ") : ""}`);
}
const failures = rows.filter((r) => r.issues.length).length;
console.log(
  failures
    ? `\n${failures} endgame(s) failed`
    : mode === "tablebase"
      ? `\nAll ${rows.length} endgames verified against the Lichess tablebase (positions, lines, symmetry variants)`
      : `\n${rows.length} endgames pass the engine check, but are UNVERIFIED BY TABLEBASE`,
);
process.exit(failures ? 1 : 0);
